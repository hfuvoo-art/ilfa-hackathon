"""FastAPI: API для интерфейса администратора и маркетолога.

Запуск: uvicorn app.api.main:app --reload
Документация: http://localhost:8000/docs
"""
from __future__ import annotations

import importlib
import io
import json
import math
import os
import re
from contextlib import redirect_stdout
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Literal

import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from analytics.charts import build_charts
from analytics.segments import compute_segments
from app import config, repository as repo
from app.api.auth import require_access, router as auth_router
from etl.ids import make_patient_id
from etl.load import load, save_visits
from offers.build import build as build_offers
from offers.rules import is_child_patient
from offers.templates import render_template, variant_count

app = FastAPI(title="Ilfa — маркетинг, который помнит каждого пациента", version="0.1.0")
app.include_router(auth_router)

INBOX = config.ROOT / "data" / "inbox"


DOCTOR_COLUMNS = ("doctor", "main_doctor")


def doctor_ids() -> dict[str, str]:
    """ФИО врача → «Врач № N». Настоящие ФИО врачей не уходят из API: стенд публичный (персональные данные)."""
    def build():
        names = sorted(repo.table("visit_items")["doctor"].dropna().unique())
        return {name: f"Врач № {i}" for i, name in enumerate(names, 1)}
    return repo.memo("doctor_ids", build)  # считаем один раз до изменения базы, а не в каждом ответе


# ФИО вида «Османова Ф.И. кмн» в названиях услуг и комментариях: пациенты в выгрузке обезличены, а врачи и упомянутые люди — нет
# Вторая часть — одна фамилия в скобках: «(Османов)», «(Османова )»; страны вроде «(Корея)» под неё не попадают
DOCTOR_IN_TEXT = re.compile(r"\s*\(?\b[А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.(\s*кмн)?\)?"
                            r"|\s*\(\s*[А-ЯЁ][а-яё]+(ов|ова|ев|ева|ин|ина)\s*\)")


@lru_cache(maxsize=65536)  # названия услуг и тексты повторяются: одну строку проверяем один раз
def hide_doctor(text: str) -> str:
    """В скобках (название услуги) ФИО убираем целиком, в тексте комментария — заменяем на «[ФИО]»."""
    if "." not in text and "(" not in text:  # без точки и скобки ФИО (инициалы или фамилия в скобках) не бывает
        return text
    def repl(m: re.Match) -> str:
        found = m.group()
        if found.lstrip().startswith("("):
            return ""
        return " [ФИО]" + (")" if found.endswith(")") else "")
    return DOCTOR_IN_TEXT.sub(repl, text)


def records(df: pd.DataFrame) -> list[dict]:
    """DataFrame → JSON-совместимый список словарей (NaN → None, даты → ISO, ФИО врачей → «Врач № N»)."""
    out = []
    doctors = doctor_ids() if any(c in df.columns for c in DOCTOR_COLUMNS) else {}
    for row in df.to_dict(orient="records"):
        clean = {}
        for k, v in row.items():
            if k in DOCTOR_COLUMNS and isinstance(v, str):
                v = doctors.get(v, v)
            elif isinstance(v, str):
                v = hide_doctor(v)
            if isinstance(v, float) and math.isnan(v):
                v = None
            elif isinstance(v, pd.Timestamp) and v == v.normalize():
                v = v.date().isoformat()  # SQLite отдаёт DATE как дату со временем 00:00
            elif isinstance(v, (pd.Timestamp, datetime, date)):
                v = v.isoformat()
            elif hasattr(v, "item"):  # numpy-типы
                v = v.item()
            clean[k] = v
        out.append(clean)
    return out


def personalize(offers: pd.DataFrame, patients: pd.DataFrame) -> pd.DataFrame:
    """Подставить имя в текст оффера. Имя добавляется только здесь, после генерации (правило про LLM)."""
    if offers.empty:
        return offers
    names = patients.set_index("patient_id")["first_name"]
    offers = offers.copy()
    offers["text"] = [
        str(t).replace("{name}", str(names.get(pid, ""))) for t, pid in zip(offers["text"], offers["patient_id"])
    ]
    return offers


@app.get("/health")
def health():
    return {"status": "ok", "source": repo.source()}


@app.get("/stats", dependencies=[Depends(require_access())])
def stats():
    v, p, it = repo.table("visits"), repo.table("patients"), repo.table("visit_items")
    source = repo.source()
    return {
        "source": source,
        "demo": source == "fixtures" or os.getenv("APP_DEMO_DATA") == "1",
        "visits": len(v),
        "patients": len(p),
        "service_lines": len(it),
        "revenue": float(it["sum"].sum()) if len(it) else 0.0,
        "visits_without_services": int((~v["has_services"].astype(bool)).sum()) if len(v) else 0,
        "period": [str(pd.Timestamp(v.visit_date.min()).date()), str(pd.Timestamp(v.visit_date.max()).date())] if len(v) else None,
    }


@app.get("/segments", dependencies=[Depends(require_access("segments"))])
def segments():
    p = repo.table("patients")
    if p.empty or "segment" not in p or p["segment"].isna().all():
        return []
    g = p.groupby("segment").agg(patients=("patient_id", "count"), revenue=("revenue", "sum"),
                                 avg_check=("avg_check", "mean"), ltv_pred=("ltv_pred", "mean"))
    g = g.reset_index().sort_values("revenue", ascending=False)
    return records(g.round(2))


@app.get("/patients", dependencies=[Depends(require_access("patient"))])
def patients(segment: str | None = None, trigger: str | None = None, q: str | None = None,
             limit: int = Query(100, le=5000)):
    p = repo.table("patients")
    if segment:
        p = p[p["segment"] == segment]
    if trigger:
        o = repo.table("offers")
        p = p[p["patient_id"].isin(o.loc[o["trigger"] == trigger, "patient_id"])]
    if q:
        ql = q.lower()
        p = p[(p["last_name"] + " " + p["first_name"]).str.lower().str.contains(ql, regex=False)]
    return records(p.sort_values("revenue", ascending=False).head(limit))


@app.get("/patients/{patient_id}", dependencies=[Depends(require_access("patient"))])
def patient_card(patient_id: str):
    p = repo.table("patients")
    row = p[p["patient_id"] == patient_id]
    if row.empty:
        raise HTTPException(404, "Пациент не найден")
    v = repo.table("visits")
    v = v[v["patient_id"] == patient_id].sort_values("visit_date", ascending=False)
    it = repo.table("visit_items")
    it = it[it["visit_id"].isin(v["visit_id"])]
    tg = repo.table("comment_tags")
    tg = tg[tg["patient_id"] == patient_id] if len(tg) else tg
    tags = sorted(tg["tag"].unique()) if len(tg) else []
    visits = []
    for rec in records(v):
        rec["items"] = records(it[it["visit_id"] == rec["visit_id"]])
        # Теги визита из комментария администратора: интерфейс показывает их вместо сырого текста
        # (в комментариях бывают имена родственников и другие лишние персональные данные)
        rec["tags"] = sorted(tg.loc[tg["visit_id"] == rec["visit_id"], "tag"].unique()) if len(tg) else []
        visits.append(rec)
    return {"patient": records(row)[0], "visits": visits, "tags": tags,
            "contacts": records(repo.contacts(patient_id))}


@app.get("/patients/{patient_id}/offers", dependencies=[Depends(require_access("patient"))])
def patient_offers(patient_id: str):
    o = repo.table("offers")
    if o.empty:
        return []
    o = o[o["patient_id"] == patient_id].sort_values("priority", ascending=False)
    return records(personalize(o, repo.table("patients")))


@app.get("/patients/{patient_id}/offers/{offer_id}/variant", dependencies=[Depends(require_access("patient"))])
def offer_variant(patient_id: str, offer_id: str, n: int = 0):
    """Другой шаблонный вариант текста оффера (без нейросети). Вариант 0 — исходный шаблон.
    Дату события берём из reason (offers.build пишет её туда же), признак ребёнка — так же, как offers.build."""
    o = repo.table("offers")
    row = o[(o["patient_id"] == patient_id) & (o["offer_id"] == offer_id)] if len(o) else o
    if row.empty:
        raise HTTPException(404, "Предложение не найдено")
    offer = row.iloc[0]
    found = re.search(r"\d{2}\.\d{2}\.\d{4}", str(offer["reason"]))  # у сезонного повода даты нет
    event_date = datetime.strptime(found.group(), "%d.%m.%Y").date() if found else None
    v, it = repo.table("visits"), repo.table("visit_items")
    child = is_child_patient(it[it["visit_id"].isin(v.loc[v["patient_id"] == patient_id, "visit_id"])])
    count = variant_count(offer["trigger"], offer["tone"])
    text = render_template(offer["trigger"], offer["tone"], offer["reason"], child, event_date, variant=n % count)
    texts = personalize(pd.DataFrame([{"patient_id": patient_id, "text": text}]), repo.table("patients"))
    return {"text": texts["text"].iloc[0], "variant": n % count, "variants": count}


@app.post("/patients/{patient_id}/offers/regenerate", dependencies=[Depends(require_access("patient"))])
def regenerate(patient_id: str):
    """Перегенерация текста. Заработает, когда offers/ предоставит функцию regenerate(patient_id)."""
    try:
        mod = importlib.import_module("offers.build")
        fn = getattr(mod, "regenerate")
    except (ImportError, AttributeError):
        raise HTTPException(501, "Перегенерация появится, когда будет готов модуль offers/")
    fn(patient_id)
    repo.invalidate()
    return patient_offers(patient_id)


@app.get("/calls", dependencies=[Depends(require_access("calls"))])
def calls(segment: str | None = None, trigger: str | None = None, doctor: str | None = None,
          limit: int = Query(50, le=1000)):
    """Список «Кому позвонить сегодня»: лучший оффер на пациента, по убыванию приоритета."""
    o, p = repo.table("offers"), repo.table("patients")
    if o.empty:
        return []
    o = o.sort_values("priority", ascending=False).drop_duplicates("patient_id")
    cols = ["patient_id", "last_name", "first_name", "segment", "main_doctor", "days_since_last", "revenue"]
    o = o.merge(p[[c for c in cols if c in p]], on="patient_id", how="left")
    if segment:
        o = o[o["segment"] == segment]
    if trigger:
        o = o[o["trigger"] == trigger]
    if doctor:
        real = {label: name for name, label in doctor_ids().items()}.get(doctor, doctor)  # «Врач № N» → ФИО
        o = o[o["main_doctor"] == real]
    done = repo.contacts()
    if len(done):
        o["last_result"] = o["patient_id"].map(done.drop_duplicates("patient_id").set_index("patient_id")["result"])
    else:
        o["last_result"] = None
    return records(personalize(no_long_runs(o.head(limit)), p))


def no_long_runs(o: pd.DataFrame, run: int = 3) -> pd.DataFrame:
    """Не больше `run` карточек с одним поводом подряд: следующую такую карточку пропускаем вперёд другим поводом.
    Состав очереди не меняется, порядок внутри одного повода сохраняется."""
    rows, left = [], list(o.index)
    while left:
        streak = [o.at[i, "trigger"] for i in rows[-run:]]
        blocked = streak[0] if len(streak) == run and len(set(streak)) == 1 else None
        nxt = next((i for i in left if o.at[i, "trigger"] != blocked), left[0])
        rows.append(nxt)
        left.remove(nxt)
    return o.loc[rows]


class ContactIn(BaseModel):
    patient_id: str
    result: Literal["no_answer", "booked", "refused", "call_back", "sent"]
    offer_id: str | None = None
    note: str | None = None


@app.post("/contacts", dependencies=[Depends(require_access("calls"))])
def add_contact(c: ContactIn):
    return records(pd.DataFrame([repo.add_contact(c.patient_id, c.result, c.offer_id, c.note)]))[0]


@app.get("/contacts", dependencies=[Depends(require_access("results"))])
def list_contacts(patient_id: str | None = None):
    return records(repo.contacts(patient_id))


@app.get("/analytics/calls", dependencies=[Depends(require_access("analytics"))])
def call_metrics():
    """Сводка для графиков без журнала контактов и карточек пациентов."""
    latest = repo.contacts().drop_duplicates("patient_id")
    called = latest.loc[latest["result"] != "call_back"]
    booked = called.loc[called["result"] == "booked", ["patient_id", "offer_id"]]
    offers = repo.table("offers")
    value = 0.0
    if len(offers) and len(booked):
        value = float(booked.merge(offers, on=["patient_id", "offer_id"])["expected_value"].sum())
    return {"called": len(called), "booked": len(booked), "expected_value": value}


@app.get("/about/examples", dependencies=[Depends(require_access("about"))])
def trigger_examples():
    """Один пример текста на повод для справки."""
    examples = {}
    for offer in calls(limit=1000):
        examples.setdefault(offer["trigger"], {key: offer[key] for key in ("channel", "tone", "reason", "text")})
    return examples


class SettingsIn(BaseModel):
    """Можно прислать одно поле или несколько; границы — как у полей на экране «План обзвона»."""
    calls_per_day: int | None = Field(None, ge=10, le=150)
    admin_minutes: int | None = Field(None, ge=1, le=30)
    admin_rate: int | None = Field(None, ge=100, le=3000)
    margin: int | None = Field(None, ge=10, le=80)


@app.get("/settings", dependencies=[Depends(require_access("calls", "plan"))])
def get_settings():
    """Настройки клиники, общие для всех: контактов в день, минут на пациента, ставка администратора, маржа."""
    return repo.settings()


@app.post("/settings", dependencies=[Depends(require_access("plan"))])
def set_settings(s: SettingsIn):
    return repo.save_settings(**s.model_dump(exclude_none=True))


@app.post("/upload", dependencies=[Depends(require_access("upload"))])
async def upload(files: list[UploadFile] = File(...)):
    """Принять новые .xls в data/inbox/ и загрузить их в базу загрузчиком etl."""
    # Каждая загрузка — в свою папку, чтобы битый файл не мешал следующим загрузкам
    batch = INBOX / datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    batch.mkdir(parents=True)
    saved = []
    for f in files:
        name = Path(f.filename or "").name
        if not name.lower().endswith(".xls"):
            raise HTTPException(400, f"Не .xls файл: {name}")
        (batch / name).write_bytes(await f.read())
        saved.append(name)
    log = io.StringIO()
    try:
        with redirect_stdout(log):  # load() пишет итоги загрузки в stdout
            load(batch)
            compute_segments(repo.engine())  # новые визиты меняют сегменты и LTV
            build_offers(repo.engine())  # и поводы: новый визит может закрыть старый повод
    except ValueError as error:
        raise HTTPException(400, str(error))
    repo.invalidate()
    return {"saved": saved, "message": log.getvalue().strip()}


def service_catalog() -> dict[str, tuple[str, float]]:
    """Справочник для формы визита: название без ФИО врача → (название в базе, последняя цена по прайсу)."""
    def build():
        it, v = repo.table("visit_items"), repo.table("visits")
        if it.empty:
            return {}
        last = (it.merge(v[["visit_id", "visit_date"]], on="visit_id")
                  .sort_values(["visit_date", "visit_id"]).drop_duplicates("service_name", keep="last"))
        out = {}
        for name, price in zip(last["service_name"], last["price"]):
            if hide_doctor(name).strip():  # в выгрузке есть строки услуг без названия
                out.setdefault(hide_doctor(name).strip(), (name, float(price)))
        return dict(sorted(out.items()))
    return repo.memo("service_catalog", build)


@app.get("/visit-form", dependencies=[Depends(require_access("visit"))])
def visit_form():
    """Списки для формы «Новый визит»: услуги с ценой и врачи (под номерами, как везде в API)."""
    return {
        "services": [{"name": k, "price": price} for k, (_, price) in service_catalog().items()],
        "doctors": sorted(doctor_ids().values(), key=lambda d: int(d.split()[-1])),
    }


class VisitItemIn(BaseModel):
    service: str
    qty: float = Field(1, gt=0, le=100)
    sum: float | None = Field(None, ge=0)  # пусто — цена × количество, без скидки


class VisitIn(BaseModel):
    patient_id: str | None = None  # пациент уже есть в базе: имя и пол берём оттуда
    last_name: str = ""
    first_name: str = ""
    gender: Literal["F", "M", "unknown"] = "unknown"
    visit_date: date
    doctor: str
    comment: str = Field("", max_length=2000)
    author: str = Field("Сайт", max_length=60)
    items: list[VisitItemIn] = Field(default_factory=list, max_length=50)


@app.post("/visits", dependencies=[Depends(require_access("visit"))])
def add_visit(v: VisitIn):
    """Визит, который врач ввёл на сайте: та же запись в базу, что у загрузки .xls, и тот же пересчёт."""
    if repo.source() != "db":
        raise HTTPException(400, "Нет базы: визиты сохраняются только в data/ilfa.db")
    if v.visit_date > date.today():
        raise HTTPException(400, "Дата визита ещё не наступила")
    if v.patient_id:
        p = repo.table("patients").set_index("patient_id")
        if v.patient_id not in p.index:
            raise HTTPException(404, "Пациент не найден")
        last_name, first_name, gender = p.loc[v.patient_id, ["last_name", "first_name", "gender"]]
    else:
        last_name, first_name, gender = " ".join(v.last_name.split()), " ".join(v.first_name.split()), v.gender
        if not last_name or not first_name:
            raise HTTPException(400, "Укажите фамилию и имя пациента")
    doctor = {num: name for name, num in doctor_ids().items()}.get(v.doctor)
    if not doctor:
        raise HTTPException(400, f"Нет такого врача: {v.doctor}")
    catalog = service_catalog()
    items = []
    for i in v.items:
        if i.service not in catalog:
            raise HTTPException(400, f"Нет такой услуги в справочнике: {i.service}")
        name, price = catalog[i.service]
        amount = price * i.qty if i.sum is None else i.sum
        items.append({"visit_id": None, "service_name": name, "category": None, "doctor": doctor,
                      "qty": i.qty, "price": price, "sum": amount, "discount": max(price * i.qty - amount, 0.0)})
    visit = {"visit_id": None, "visit_date": v.visit_date, "patient_id": make_patient_id(last_name, first_name),
             "last_name": last_name, "first_name": first_name, "gender": gender, "author": v.author,
             "comment": " ".join(v.comment.split()), "total_sum": sum(i["sum"] for i in items),
             "has_services": bool(items), "source_file": "сайт"}
    save_visits([(visit, items)])
    compute_segments(repo.engine())  # как после загрузки .xls: новый визит меняет сегмент, LTV и поводы
    build_offers(repo.engine())
    repo.invalidate()
    return {"visit_id": visit["visit_id"], "patient_id": visit["patient_id"], "total_sum": visit["total_sum"]}


_charts_lock = Lock()


@app.get("/charts", dependencies=[Depends(require_access("analytics"))])
def charts():
    """Восемь графиков аналитики (Plotly JSON). Только на реальной базе."""
    if repo.source() != "db":
        return {}
    with _charts_lock:
        return repo.memo("charts", _chart_payload)


def _chart_payload():
    # to_json экранирует кириллицу (\uXXXX), поэтому ФИО ищем в тексте с обычными буквами
    return {name: json.loads(hide_doctor(json.dumps(json.loads(fig.to_json()), ensure_ascii=False)))
            for name, fig in build_charts(repo.engine()).items()}


@app.get("/meta", dependencies=[Depends(require_access())])
def meta():
    """Значения для фильтров интерфейса."""
    p, o = repo.table("patients"), repo.table("offers")
    return {
        "segments": sorted(p["segment"].dropna().unique()) if "segment" in p else [],
        "triggers": sorted(o["trigger"].dropna().unique()) if len(o) else [],
        "doctors": [doctor_ids().get(d, d) for d in sorted(p["main_doctor"].dropna().unique())] if "main_doctor" in p else [],
        "queue": queue_counts(o, p),
        "llm": bool(os.getenv("LLM_API_KEY")),  # подключена ли нейросеть: от этого зависит кнопка в карточке
    }


def queue_counts(o, p) -> list[dict]:
    """Сколько пациентов в очереди на каждое сочетание врач × сегмент × повод — для связанных фильтров."""
    if o.empty:
        return []
    o = o.sort_values("priority", ascending=False).drop_duplicates("patient_id")  # как в /calls
    cols = [c for c in ("patient_id", "main_doctor", "segment") if c in p]
    q = o[["patient_id", "trigger"]].merge(p[cols], on="patient_id", how="left")
    q = q.rename(columns={"main_doctor": "doctor"}).reindex(columns=["doctor", "segment", "trigger"])
    return records(q.groupby(["doctor", "segment", "trigger"], dropna=False).size().reset_index(name="n"))
