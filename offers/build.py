"""Точка входа движка офферов: заполняет таблицы offers и comment_tags.

Запуск из корня репозитория:
    python -m offers.build                      # дата отчёта = последняя дата визита
    python -m offers.build --as-of 2026-08-15   # посчитать «как будто сегодня» другая дата
    python -m offers.build --llm                # 50 текстов пишет GigaChat (по кругу между поводами)
    python -m offers.build --llm 200            # ... для топ-200
    python -m offers.build --patient <id>       # перегенерировать одного пациента (как кнопка в app)

Для приложения: regenerate(patient_id) пересчитывает офферы одного пациента.
База — переменная DATABASE_URL (по умолчанию sqlite:///data/ilfa.db), как у etl и analytics.
"""
from __future__ import annotations

import argparse
import os
from datetime import date

import pandas as pd

from offers.rules import build_context, find_triggers, is_child_patient, load_config, prepare_items, select_for_queue
from offers.tags import build_comment_tags, choose_tone
from offers.model import fit_and_score, return_multiplier
from offers.llm import LLMUnavailable, api_key, check_text, generate_text, gigachat_call
from offers.templates import render_template

OFFER_COLUMNS = ["offer_id", "patient_id", "trigger", "reason", "offer", "tone", "channel", "text",
                 "priority", "expected_value", "due_date", "generated_by"]


def get_engine():
    from sqlalchemy import create_engine
    return create_engine(os.environ.get("DATABASE_URL", "sqlite:///data/ilfa.db"))


def load_tables(con) -> dict[str, pd.DataFrame]:
    """Читает таблицы etl/analytics. con — SQLAlchemy engine или sqlite3-соединение."""
    return {name: pd.read_sql(f"SELECT * FROM {name}", con)
            for name in ("patients", "visits", "visit_items", "services")}


def return_probabilities(tables: dict[str, pd.DataFrame], as_of: date) -> pd.Series:
    """Вероятность возврата по модели (offers/model.py). Нет sklearn или мало данных — пусто."""
    try:
        return fit_and_score(tables["visits"], tables["visit_items"], as_of)
    except ImportError:
        print("scikit-learn не установлен — приоритет без модели возврата")
        return pd.Series(dtype=float)


def compute(tables: dict[str, pd.DataFrame], as_of: date | None = None,
            patient_ids: list[str] | None = None, llm_limit: int = 0, call=gigachat_call,
            cache: pd.DataFrame | None = None, use_model: bool = True) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Офферы (один на пациента, см. select_for_queue) и теги.
    Средние чеки и порог LTV считаются по всем пациентам,
    даже если пересчитываем одного (иначе приоритеты не сравнимы)."""
    config = load_config()
    items = prepare_items(tables["visits"], tables["visit_items"], tables["services"])
    ctx = build_context(tables["patients"], items, as_of=as_of, config=config)

    items_by_patient = dict(tuple(items.groupby("patient_id")))
    empty = items.iloc[:0]
    patients = tables["patients"]
    if patient_ids is not None:  # пересчёт одного пациента: остальных не трогаем
        patients = patients[patients["patient_id"].isin(patient_ids)]

    found_by_patient = {}
    for patient in patients.to_dict("records"):
        found = find_triggers(patient, items_by_patient.get(patient["patient_id"], empty), ctx)
        if found:
            found_by_patient[patient["patient_id"]] = (patient, found)

    # Поправка по модели возврата — только при полной сборке: ей нужна вся очередь.
    # Вероятность пациента сравниваем со средней ПО ОЧЕРЕДИ (0.5–1.5): в очередь попадают «пропавшие»,
    # у них вероятность ниже средней по клинике. При пересчёте одного пациента приоритет берёт regenerate.
    multipliers = {}
    if use_model and patient_ids is None:
        p_return = return_probabilities(tables, ctx.as_of)
        queue_p = p_return[p_return.index.isin(list(found_by_patient))]
        multipliers = return_multiplier(queue_p).to_dict() if len(queue_p) else {}

    visits = tables["visits"]
    if patient_ids is not None:
        visits = visits[visits["patient_id"].isin(patient_ids)]
    tags = build_comment_tags(visits)
    tags_by_patient = tags.groupby("patient_id")["tag"].apply(set).to_dict()

    rows = []
    for pid, (patient, found) in found_by_patient.items():
        patient_items = items_by_patient.get(pid, empty)
        # Модель влияет только на порядок в очереди. expected_value не трогаем: его могут суммировать
        # в экономике проекта, а поправка модели завышала бы сумму (поднимает тех, кто и так платит больше).
        k = multipliers.get(pid, 1.0)
        for tr in found:
            tr.priority = round(tr.priority * k, 2)
        t = select_for_queue(found, config)
        if t is not None:
            child = is_child_patient(patient_items)
            tone = choose_tone(t.tone, tags_by_patient.get(pid, set()), child)
            rows.append({
                "offer_id": f"{pid}-{t.code}",  # стабильный: контакты из app не теряют ссылку после пересчёта
                "patient_id": pid,
                "trigger": t.code,
                "reason": t.reason,
                "offer": t.offer,
                "tone": tone,
                "channel": config["triggers"][t.code]["channel"],
                "text": render_template(t.code, tone, t.reason, child, t.event_date),
                "priority": t.priority,
                "expected_value": t.expected_value,
                "due_date": t.due_date,
                "generated_by": "template",
                "_child": child,  # служебное, в базу не пишется
            })
    offers = pd.DataFrame(rows, columns=OFFER_COLUMNS + ["_child"])
    if llm_limit > 0 and len(offers):
        history = {p["patient_id"]: [c.strip() for c in (p.get("categories") or "").split(",") if c.strip()]
                   for p in tables["patients"].to_dict("records")}
        add_llm_texts(offers, history, llm_limit, call, cache, first=config["settings"]["queue_order"])
    return offers[OFFER_COLUMNS], tags


def llm_order(offers: pd.DataFrame, first: list[str] = ()) -> list:
    """Порядок генерации: по кругу между поводами — лучший оффер каждого повода, потом вторые и т. д.
    В каждом круге сначала поводы из first (демо-поводы из settings.queue_order), потом остальные
    по лучшему приоритету. Иначе топ забирают дорогие поводы (имплантация) и до демо-поводов очередь не доходит."""
    ranked = offers.sort_values("priority", ascending=False)
    ranked = ranked.assign(
        _rank=ranked.groupby("trigger").cumcount(),
        _demo=ranked["trigger"].map({code: i for i, code in enumerate(first)}).fillna(len(first)),
        _best=ranked.groupby("trigger")["priority"].transform("max"),
    )
    return list(ranked.sort_values(["_rank", "_demo", "_best"], ascending=[True, True, False]).index)


def add_llm_texts(offers: pd.DataFrame, history: dict[str, list[str]], limit: int, call,
                  cache: pd.DataFrame | None, first: list[str] = ()) -> None:
    """Тексты от LLM для limit офферов (на месте, в таблице offers), по кругу между поводами — см. llm_order.

    Кэш: если в прошлой таблице offers у того же оффера был LLM-текст с тем же поводом и тоном
    и он проходит ТЕКУЩУЮ проверку check_text — берём его и не ходим в нейросеть повторно.
    Ужесточили проверку — старые тексты, которые её не проходят, генерируются заново.
    """
    cached = {}
    if cache is not None and len(cache) and "generated_by" in cache:
        for r in cache[cache["generated_by"] == "llm"].to_dict("records"):
            cached[r["offer_id"]] = r
    done = from_cache = 0
    for i in llm_order(offers, first)[:limit]:
        row = offers.loc[i]
        old = cached.get(row["offer_id"])
        child = bool(row["_child"])
        patient_history = history.get(row["patient_id"], [])
        if (old and old["reason"] == row["reason"] and old["tone"] == row["tone"]
                and check_text(old["text"], patient_history, row["trigger"], child, row["tone"], row["reason"])):
            text = old["text"]
            from_cache += 1
        else:
            try:
                text = generate_text(row["trigger"], row["reason"], row["offer"], row["tone"], row["channel"],
                                     patient_history, call=call, child=child)
            except LLMUnavailable as exc:
                print(f"LLM недоступна ({exc}): остальные тексты — шаблоны")
                break
        if text:
            offers.loc[i, ["text", "generated_by"]] = [text, "llm"]
            done += 1
    print(f"LLM-текстов: {done} (из кэша {from_cache}), остальные — шаблоны")


def _old_offers(con) -> pd.DataFrame | None:
    try:
        return pd.read_sql("SELECT * FROM offers", con)
    except Exception:  # таблицы ещё нет — первый запуск
        return None


def build(con, as_of: date | None = None, llm_limit: int = 0, call=gigachat_call, use_model: bool = True) -> pd.DataFrame:
    """Полный пересчёт: перезаписывает таблицы offers и comment_tags."""
    cache = _old_offers(con) if llm_limit else None
    offers, tags = compute(load_tables(con), as_of=as_of, llm_limit=llm_limit, call=call, cache=cache,
                           use_model=use_model)
    if hasattr(con, "begin"):  # SQLAlchemy: замена в одной транзакции — app видит старые данные, пока не записаны новые
        with con.begin() as tx:
            offers.to_sql("offers", tx, if_exists="replace", index=False)
            tags.to_sql("comment_tags", tx, if_exists="replace", index=False)
    else:  # sqlite3-соединение (тесты)
        offers.to_sql("offers", con, if_exists="replace", index=False)
        tags.to_sql("comment_tags", con, if_exists="replace", index=False)
    return offers


def regenerate(patient_id: str, con=None, call=gigachat_call) -> list[dict]:
    """Пересчитать оффер одного пациента (кнопка «Перегенерировать» в app).
    Если задан LLM_API_KEY — свежий текст от нейросети, иначе шаблон.

    Быстро: повод ищется только у этого пациента, модель возврата не переобучается.
    Если повод тот же (тот же оффер и та же формулировка повода) — priority и expected_value берём
    из таблицы offers: там уже учтена модель возврата из полной сборки. Повод изменился (например,
    у пациента новый визит) — приоритет без поправки модели, до следующей полной сборки.
    В базе меняется только строка этого пациента, остальная таблица не перезаписывается."""
    con = con if con is not None else get_engine()
    use_llm = 1 if (call is not gigachat_call or api_key()) else 0
    tables = load_tables(con)
    if patient_id not in set(tables["patients"]["patient_id"]):
        return []  # неизвестный пациент: ничего не трогаем (app не ловит исключения — без ошибки 500)
    new, _ = compute(tables, patient_ids=[patient_id], llm_limit=use_llm, call=call, use_model=False)
    old = _patient_offers(con, patient_id)
    if old is not None:
        for i in new.index:
            same = old[(old["offer_id"] == new.at[i, "offer_id"]) & (old["reason"] == new.at[i, "reason"])]
            if len(same):
                new.loc[i, ["priority", "expected_value"]] = same.iloc[0][["priority", "expected_value"]].tolist()
    _replace_patient_rows(con, patient_id, new, table_exists=old is not None)
    return new.to_dict("records")


def _has_offers_table(con) -> bool:
    if hasattr(con, "begin"):  # SQLAlchemy engine
        from sqlalchemy import inspect
        return inspect(con).has_table("offers")
    return con.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'offers'").fetchone() is not None


def _patient_offers(con, patient_id: str) -> pd.DataFrame | None:
    """Текущие офферы пациента из базы или None, если таблицы offers ещё нет.
    Ошибки базы не глотаем: иначе строка вставилась бы без удаления старой и получился бы дубль."""
    if not _has_offers_table(con):
        return None
    if hasattr(con, "begin"):  # SQLAlchemy engine
        from sqlalchemy import text
        return pd.read_sql(text("SELECT * FROM offers WHERE patient_id = :pid"), con, params={"pid": patient_id})
    return pd.read_sql("SELECT * FROM offers WHERE patient_id = ?", con, params=(patient_id,))


def _replace_patient_rows(con, patient_id: str, rows: pd.DataFrame, table_exists: bool = True) -> None:
    """Удалить строки пациента и вставить новые — в одной транзакции, остальные строки не трогаем.
    Раньше перезаписывалась вся таблица: приложение, читающее её в этот момент, могло получить ошибку."""
    if hasattr(con, "begin"):  # SQLAlchemy engine
        from sqlalchemy import text
        with con.begin() as tx:
            if table_exists:
                tx.execute(text("DELETE FROM offers WHERE patient_id = :pid"), {"pid": patient_id})
            rows.to_sql("offers", tx, if_exists="append", index=False)
    else:  # sqlite3-соединение (тесты)
        if table_exists:
            con.execute("DELETE FROM offers WHERE patient_id = ?", (patient_id,))
        rows.to_sql("offers", con, if_exists="append", index=False)
        con.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description="Заполнить таблицу offers")
    parser.add_argument("--as-of", type=date.fromisoformat, default=None,
                        help="дата отчёта ГГГГ-ММ-ДД (по умолчанию — последняя дата визита)")
    parser.add_argument("--patient", metavar="PATIENT_ID",
                        help="перегенерировать оффер одного пациента (как кнопка в app) и показать время")
    parser.add_argument("--no-model", action="store_true",
                        help="не применять модель вероятности возврата к приоритету")
    parser.add_argument("--llm", type=int, nargs="?", const=50, default=0, metavar="N",
                        help="тексты для топ-N офферов пишет GigaChat (по умолчанию N=50), нужен LLM_API_KEY")
    args = parser.parse_args()
    if args.patient:
        import time
        con = get_engine()
        known = pd.read_sql("SELECT patient_id FROM patients", con)["patient_id"]
        if args.patient not in set(known):
            print(f"Пациент {args.patient} не найден. patient_id — код из 12 символов, "
                  f"например {known.iloc[0]} (его видно в карточке пациента в app)")
            return
        started = time.perf_counter()
        result = regenerate(args.patient, con)
        print(f"Пациент {args.patient}: офферов {len(result)}, {time.perf_counter() - started:.2f} с")
        for r in result:
            print(f"  {r['trigger']} | приоритет {r['priority']} | {r['generated_by']} | {r['reason']}")
        return
    if args.llm and not api_key():
        print("LLM_API_KEY не задан (.env) — все тексты будут шаблонами")
        args.llm = 0

    offers = build(get_engine(), as_of=args.as_of, llm_limit=args.llm, use_model=not args.no_model)
    top = offers.sort_values("priority", ascending=False).drop_duplicates("patient_id")
    print(f"Офферов: {len(offers)}, пациентов с поводом: {offers['patient_id'].nunique()}")
    for code, n in offers["trigger"].value_counts().items():
        print(f"  {code}: {n}")
    print("Тон (лучший оффер пациента):", ", ".join(f"{k} {v}" for k, v in top["tone"].value_counts().items()))


if __name__ == "__main__":
    main()
