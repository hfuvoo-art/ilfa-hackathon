"""Поиск поводов (триггеров) для контакта с пациентом по правилам из triggers.yaml.

Порядок работы:
    items = prepare_items(visits, visit_items, services)   # одна таблица услуг с датами
    ctx = build_context(patients, items)                    # дата отчёта, средние чеки, порог LTV
    find_triggers(patient_row, items_of_patient, ctx)        # -> list[Trigger]

Модуль работает на pandas-таблицах по контракту и не ходит в базу сам.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta
from functools import partial
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

CONFIG_PATH = Path(__file__).with_name("triggers.yaml")

# Этапы лечения, по которым видно продолжение/завершение.
# Регулярки согласованы по смыслу с analytics/segments.py (_treatment_event).
_IMPLANT_INSTALL = re.compile(r"установк\w*\s+(?:дентальн\w*\s+)?имплант")
_IMPLANT_PLANNING = re.compile(r"\bкт\b|томограф|консультац")
_BRACES_START = re.compile(r"^\s*брекет[\s-]*систем|(?:установк|фиксаци)\w*\s+брекет")
# Снятие брекетов/аппарата и ретенция (ретейнер, ретенционная каппа) — активная коррекция закончилась.
_ORTHO_FINISH = re.compile(r"снятие\s+брекет|комплексное\s+снятие|снятие\s+(?:коронки\s+\()?аппарат|ретейнер|ретенцион")

# Ребёнок: детские услуги (кроме щёток/паст — их покупают и взрослые) или детская гигиена
# «прикус до 6 лет» / «с 6 до 12 лет», которая лежит в категории «Гигиена», а не «Детская».
_CHILD_PRODUCT = re.compile(r"щетк|щётк|паст|леденц|ополаск")
_CHILD_HYGIENE = re.compile(r"прикус\W*\s+до\s+6|с\s+6\s+до\s+12")

# ФИО врача в названии услуги («(Османова Ф.И. кмн)»): в повод и нейросеть не передаём.
_DOCTOR_NAME = re.compile(r"\(?\s*[А-ЯЁ][а-яё]+\s*[А-ЯЁ]\.\s*[А-ЯЁ]\.(\s*кмн)?\s*\)?\.?")

# Потолок персонального чека: не больше трёх средних чеков клиники по той же категории.
OWN_CHECK_CAP = 3

# Что ещё допускаем у пациента «только гигиена»: зубные щётки и пасты лежат в «Прочее».
_HYGIENE_ONLY_ALLOWED = {"Гигиена", "Прочее"}


@dataclass
class Trigger:
    code: str
    reason: str
    offer: str
    tone: str
    category: str | None      # категория предлагаемой услуги (для ожидаемой выручки)
    due_date: date            # когда лучше связаться
    expected_value: float     # чек пациента (или средний по клинике) × вероятность отклика, ₽
    priority: float           # expected_value × срочность
    event_date: date | None = None  # дата события повода: её показываем в тексте пациенту


@dataclass
class Context:
    as_of: date
    avg_check: dict[str, float]   # средний чек по категории за визит, ₽
    overall_avg_check: float
    ltv_threshold: float
    config: dict
    # Средний чек каждого пациента по категориям, посчитанный одним проходом для всех:
    # раньше считался в find_triggers для каждого пациента отдельно и замедлял сборку в 4 раза.
    own_checks: dict[str, dict[str, float]] | None = None


def load_config(path: Path = CONFIG_PATH) -> dict:
    with open(path, encoding="utf-8") as f:
        return yaml.safe_load(f)


def _event(service_name: str, category: str, is_chain_start: bool) -> str | None:
    """Распознаёт этап лечения по названию услуги."""
    name = (service_name or "").casefold()
    if "миниимплант" in name:
        return None
    if "коронк" in name and "имплант" in name and "временн" not in name and category in {"Имплантация", "Ортопедия"}:
        return "implant_crown"
    if category == "Имплантация" and _IMPLANT_INSTALL.search(name):
        return "implant_installation"
    if (is_chain_start and "имплант" in name and category in {"Имплантация", "Диагностика", "Консультация"}
            and _IMPLANT_PLANNING.search(name)):
        return "implant_planning"
    if category == "Ортодонтия":
        if _ORTHO_FINISH.search(name):
            return "braces_finish"
        if _BRACES_START.search(name):
            return "braces_start"
        if "коррекц" in name:
            return "braces_adjustment"
    return None


def prepare_items(visits: pd.DataFrame, items: pd.DataFrame, services: pd.DataFrame) -> pd.DataFrame:
    """Склеивает услуги с датой визита и пациентом, размечает этапы лечения."""
    df = items.merge(visits[["visit_id", "patient_id", "visit_date"]], on="visit_id", how="inner")
    df = df.merge(services[["service_name", "is_chain_start"]], on="service_name", how="left")
    df["visit_date"] = pd.to_datetime(df["visit_date"]).dt.date
    df["is_chain_start"] = df["is_chain_start"].fillna(False).astype(bool)
    df["category"] = df["category"].fillna("Прочее")
    df["event"] = [
        _event(n, c, s) for n, c, s in zip(df["service_name"], df["category"], df["is_chain_start"])
    ]
    df["child_item"] = _child_items(df)  # считаем один раз для всех, а не на каждого пациента
    return df


def build_context(patients: pd.DataFrame, items: pd.DataFrame, as_of: date | None = None,
                  config: dict | None = None) -> Context:
    config = config or load_config()
    if as_of is None:
        as_of = max(items["visit_date"])
    # Средний чек категории: сумма услуг категории в одном визите, только платные визиты.
    per_visit = items.groupby(["visit_id", "category"], as_index=False)["sum"].sum()
    per_visit = per_visit[per_visit["sum"] > 0]
    avg_check = per_visit.groupby("category")["sum"].mean().to_dict()
    paid = items.groupby("visit_id")["sum"].sum()
    overall = float(paid[paid > 0].mean())
    q = config["settings"]["ltv_quantile"]
    ltv_threshold = float(patients["revenue"].fillna(0).quantile(q))
    own_checks = {}
    if "patient_id" in items:
        per_patient = items.groupby(["patient_id", "visit_id", "category"], as_index=False)["sum"].sum()
        per_patient = per_patient[per_patient["sum"] > 0]
        for (pid, category), value in per_patient.groupby(["patient_id", "category"])["sum"].mean().items():
            own_checks.setdefault(pid, {})[category] = float(value)
    return Context(as_of, avg_check, overall, ltv_threshold, config, own_checks)


def _last(dates: np.ndarray, mask: np.ndarray) -> date | None:
    """Последняя дата среди услуг, отмеченных маской. На numpy: find_triggers зовётся для каждого
    из ~2000 пациентов, и выборки pandas по маленьким табличкам были главным тормозом сборки."""
    picked = dates[mask]
    return max(picked) if len(picked) else None


def days_word(n: int) -> str:
    """«1 день», «2 дня», «5 дней», «21 день», «111 дней»."""
    if n % 10 == 1 and n % 100 != 11:
        return f"{n} день"
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return f"{n} дня"
    return f"{n} дней"


def _own_checks(items: pd.DataFrame) -> dict[str, float]:
    """Средний чек самого пациента по категории: сумма услуг категории в визите, только платные визиты."""
    if items.empty:
        return {}
    per_visit = items.groupby(["visit_id", "category"], as_index=False)["sum"].sum()
    per_visit = per_visit[per_visit["sum"] > 0]
    return per_visit.groupby("category")["sum"].mean().to_dict()


def _make(code: str, ctx: Context, patient, event_date: date | None, reason: str | None = None,
          services: str = "", own_check: dict[str, float] | None = None) -> Trigger:
    """Собирает триггер: повод с датой события, срок, ожидаемая выручка и приоритет."""
    spec = ctx.config["triggers"][code]
    reason = reason or spec["reason"]
    if event_date is not None:
        reason = reason.format(date=event_date.strftime("%d.%m.%Y"),
                               days=days_word((ctx.as_of - event_date).days), services=services)
    period = spec.get("period_days")
    max_urgency = ctx.config["settings"]["max_urgency"]

    urgency, due = 1.0, ctx.as_of
    if period and event_date is not None:
        ready = event_date + timedelta(days=period)
        overdue = (ctx.as_of - ready).days
        urgency = min(max_urgency, 1.0 + max(overdue, 0) / period)
        due = max(ready, ctx.as_of)

    category = spec.get("category")
    if category:
        clinic = ctx.avg_check.get(category, ctx.overall_avg_check)
        own = (own_check or {}).get(category)
        # Чек самого пациента в этой категории, если он у нас платил за неё; иначе средний по клинике.
        # Не больше OWN_CHECK_CAP средних: один дорогой визит не должен выкидывать пациента в начало очереди.
        check = min(own, OWN_CHECK_CAP * clinic) if own else clinic
    else:
        check = patient.get("avg_check") or ctx.overall_avg_check
    expected = round(float(check) * spec["p_response"], 2)
    return Trigger(
        code=code,
        reason=reason,
        offer=spec["offer"],
        tone=spec["tone"],
        category=category,
        due_date=due,
        expected_value=expected,
        priority=round(expected * urgency, 2),
        event_date=event_date,
    )


def _visit_services(items: pd.DataFrame) -> str:
    """Категории услуг визита строчными буквами, от самой дорогой: «консультация», «гигиена, терапия»."""
    if items.empty:
        return "в карточке нет услуг"
    by_sum = items.groupby("category")["sum"].sum().sort_values(ascending=False)
    categories = [c for c in by_sum.index if c != "Прочее"] or list(by_sum.index)  # «прочее» админу ни о чём
    return ", ".join(c.lower() for c in categories)


def _child_items(items: pd.DataFrame) -> pd.Series:
    """Для каждой услуги: говорит ли она, что пациент — ребёнок."""
    names = items["service_name"].fillna("").str.casefold()
    child_service = (items["category"] == "Детская") & ~names.str.contains(_CHILD_PRODUCT)
    return child_service | names.str.contains(_CHILD_HYGIENE)


def is_child_patient(items: pd.DataFrame) -> bool:
    """Пациент — ребёнок (SMS читает родитель). Точнее, чем patients.is_child из etl:
    не считает детьми покупателей детской щётки и находит детей с детской гигиеной."""
    if items.empty:
        return False
    flags = items["child_item"] if "child_item" in items else _child_items(items)
    return bool(flags.any())


def _stage_service(items: pd.DataFrame, day: date, mask=None) -> str:
    """Понятное админу название услуги этапа за этот день: «Установка формирователя десны».
    Берём сам этап (установка/коронка), иначе самую дорогую услугу, кроме расходников."""
    day_items = items[(items["visit_date"] == day) & (True if mask is None else mask)]
    staged = day_items[day_items["event"].notna()]
    pool = staged if len(staged) else day_items[~day_items["service_name"].fillna("").str.startswith("Расходная часть")]
    if pool.empty:
        pool = day_items
    if pool.empty:
        return "услуга не указана"
    name = _DOCTOR_NAME.sub("", str(pool.sort_values("sum", ascending=False)["service_name"].iloc[0])).strip()
    name = re.sub(r"\s*\(.*$", "", name) if len(name) > 60 else name  # длинные хвосты в скобках убираем
    return name if len(name) <= 70 else name[:67].rstrip() + "…"


def select_for_queue(triggers: list[Trigger], config: dict) -> Trigger | None:
    """Один повод на пациента для очереди «Кому позвонить».

    1. Поводы из settings.queue_order — в порядке списка (демо-поводы, их не вытесняют другие).
    2. Остальные — по убыванию priority.
    3. При равенстве — по коду повода по алфавиту, чтобы выбор был однозначным.
    """
    if not triggers:
        return None
    order = config["settings"]["queue_order"]
    rank = {code: i for i, code in enumerate(order)}
    return min(triggers, key=lambda t: (rank.get(t.code, len(order)), -t.priority, t.code))


def _days(ctx: Context, d: date | None) -> int | None:
    return None if d is None else (ctx.as_of - d).days


def find_triggers(patient, items: pd.DataFrame, ctx: Context) -> list[Trigger]:
    """Все сработавшие поводы для одного пациента, по убыванию приоритета.

    patient — строка таблицы patients (dict или pandas.Series),
    items — услуги этого пациента из prepare_items.
    """
    t = ctx.config["triggers"]
    found: list[Trigger] = []
    # Колонки один раз превращаем в массивы numpy — дальше все выборки по ним (быстро).
    ev = items["event"].to_numpy(dtype=object)
    cat = items["category"].to_numpy(dtype=object)
    dates = items["visit_date"].to_numpy(dtype=object)
    # Ожидаемая выручка по чекам этого пациента (готовые из контекста; без них — посчитать на месте).
    own = ctx.own_checks.get(patient.get("patient_id"), {}) if ctx.own_checks is not None else _own_checks(items)
    make = partial(_make, own_check=own)
    days_since_last = _days(ctx, pd.to_datetime(patient["last_visit"]).date()) if patient.get("last_visit") else None

    # --- Имплантация ---
    install = _last(dates, ev == "implant_installation")
    crown = _last(dates, ev == "implant_crown")
    planning = _last(dates, ev == "implant_planning")
    last_implant_stage = _last(dates, cat == "Имплантация")

    if crown is not None:
        last_stage = max(d for d in (install, crown) if d is not None)
        if _days(ctx, last_stage) >= t["implant_control"]["period_days"]:
            found.append(make("implant_control", ctx, patient, last_stage,
                               services=_stage_service(items, last_stage, np.isin(ev, ["implant_crown", "implant_installation"]))))

    no_crown_after_install = install is not None and (crown is None or crown < install)
    planning_without_install = planning is not None and (install is None or install < planning)
    if no_crown_after_install and _days(ctx, last_implant_stage or install) >= t["unfinished_implant"]["period_days"]:
        stage_day = last_implant_stage or install
        found.append(make("unfinished_implant", ctx, patient, stage_day,
                           services=_stage_service(items, stage_day, cat == "Имплантация")))
    elif planning_without_install and _days(ctx, planning) >= 30:
        found.append(make("unfinished_implant", ctx, patient, planning,
                           reason=t["unfinished_implant"]["reason_planning"],
                           services=_stage_service(items, planning, ev == "implant_planning")))

    # --- Ортодонтия ---
    ortho_active = _last(dates, (ev == "braces_start") | (ev == "braces_adjustment"))
    ortho_finish = _last(dates, ev == "braces_finish")
    # Лечение считаем незавершённым, если после последней коррекции не было снятия/ретенции.
    ortho_open = ortho_active is not None and (ortho_finish is None or ortho_finish < ortho_active)
    last_ortho = _last(dates, cat == "Ортодонтия")
    if ortho_open and _days(ctx, last_ortho) > t["unfinished_ortho"]["period_days"]:
        found.append(make("unfinished_ortho", ctx, patient, last_ortho))

    # --- Гигиена ---
    last_hygiene = _last(dates, cat == "Гигиена")
    if last_hygiene is not None and _days(ctx, last_hygiene) >= t["hygiene_due"]["period_days"]:
        found.append(make("hygiene_due", ctx, patient, last_hygiene))

    paid_categories = set(cat[items["sum"].to_numpy(dtype=float) > 0])
    recently_here = days_since_last is not None and days_since_last < t["hygiene_only"]["min_days_since_visit"]
    if "Гигиена" in paid_categories and paid_categories <= _HYGIENE_ONLY_ALLOWED and not recently_here:
        found.append(make("hygiene_only", ctx, patient, last_hygiene))

    # --- Возврат пациентов ---
    if days_since_last is not None:
        last_visit = ctx.as_of - timedelta(days=days_since_last)
        if patient.get("n_visits") == 1 and days_since_last > t["lost_after_first"]["period_days"]:
            found.append(make("lost_after_first", ctx, patient, last_visit, services=_visit_services(items)))

        if ((patient.get("revenue") or 0) >= ctx.ltv_threshold and (patient.get("n_paid_visits") or 0) >= 2
                and days_since_last > t["sleeping_valuable"]["period_days"]):
            found.append(make("sleeping_valuable", ctx, patient, last_visit))

        is_child = is_child_patient(items)
        if is_child and days_since_last > t["child_checkup"]["period_days"]:
            found.append(make("child_checkup", ctx, patient, last_visit))

        # --- Сезонный повод ---
        s = t["seasonal"]
        month = ctx.as_of.month
        if days_since_last >= s["period_days"]:
            if month in s["months_school"] and is_child:
                found.append(make("seasonal", ctx, patient, None, reason=s["reason_school"]))
            elif month in s["months_vacation"]:
                found.append(make("seasonal", ctx, patient, None, reason=s["reason_vacation"]))

    return sorted(found, key=lambda x: (-x.priority, x.code))
