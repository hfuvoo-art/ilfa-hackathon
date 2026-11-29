"""Точка входа движка офферов: заполняет таблицы offers и comment_tags.

Запуск из корня репозитория:
    python -m offers.build                      # дата отчёта = последняя дата визита
    python -m offers.build --as-of 2026-08-15   # посчитать «как будто сегодня» другая дата

Для приложения: regenerate(patient_id) пересчитывает офферы одного пациента.
База — переменная DATABASE_URL (по умолчанию sqlite:///data/ilfa.db), как у etl и analytics.
"""
from __future__ import annotations

import argparse
import os
from datetime import date

import pandas as pd

from offers.rules import build_context, find_triggers, load_config, prepare_items, select_for_queue
from offers.tags import build_comment_tags, choose_tone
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


def compute(tables: dict[str, pd.DataFrame], as_of: date | None = None,
            patient_ids: list[str] | None = None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Офферы (один на пациента, см. select_for_queue) и теги.
    Средние чеки и порог LTV считаются по всем пациентам,
    даже если пересчитываем одного (иначе приоритеты не сравнимы)."""
    config = load_config()
    items = prepare_items(tables["visits"], tables["visit_items"], tables["services"])
    ctx = build_context(tables["patients"], items, as_of=as_of, config=config)

    visits = tables["visits"]
    patients = tables["patients"]
    if patient_ids is not None:
        visits = visits[visits["patient_id"].isin(patient_ids)]
        patients = patients[patients["patient_id"].isin(patient_ids)]

    tags = build_comment_tags(visits)
    tags_by_patient = tags.groupby("patient_id")["tag"].apply(set).to_dict()
    items_by_patient = dict(tuple(items.groupby("patient_id")))
    empty = items.iloc[:0]

    rows = []
    for patient in patients.to_dict("records"):
        pid = patient["patient_id"]
        t = select_for_queue(find_triggers(patient, items_by_patient.get(pid, empty), ctx), config)
        if t is not None:
            tone = choose_tone(t.tone, tags_by_patient.get(pid, set()), bool(patient.get("is_child")))
            rows.append({
                "offer_id": f"{pid}-{t.code}",  # стабильный: контакты из app не теряют ссылку после пересчёта
                "patient_id": pid,
                "trigger": t.code,
                "reason": t.reason,
                "offer": t.offer,
                "tone": tone,
                "channel": config["triggers"][t.code]["channel"],
                "text": render_template(t.code, tone, t.reason),
                "priority": t.priority,
                "expected_value": t.expected_value,
                "due_date": t.due_date,
                "generated_by": "template",
            })
    return pd.DataFrame(rows, columns=OFFER_COLUMNS), tags


def build(con, as_of: date | None = None) -> pd.DataFrame:
    """Полный пересчёт: перезаписывает таблицы offers и comment_tags."""
    offers, tags = compute(load_tables(con), as_of=as_of)
    offers.to_sql("offers", con, if_exists="replace", index=False)
    tags.to_sql("comment_tags", con, if_exists="replace", index=False)
    return offers


def regenerate(patient_id: str, con=None) -> list[dict]:
    """Пересчитать офферы одного пациента (кнопка «Перегенерировать» в app)."""
    con = con if con is not None else get_engine()
    new, _ = compute(load_tables(con), patient_ids=[patient_id])
    old = pd.read_sql("SELECT * FROM offers", con)
    merged = pd.concat([old[old["patient_id"] != patient_id], new], ignore_index=True)
    merged.to_sql("offers", con, if_exists="replace", index=False)
    return new.to_dict("records")


def main() -> None:
    parser = argparse.ArgumentParser(description="Заполнить таблицу offers")
    parser.add_argument("--as-of", type=date.fromisoformat, default=None,
                        help="дата отчёта ГГГГ-ММ-ДД (по умолчанию — последняя дата визита)")
    args = parser.parse_args()

    offers = build(get_engine(), as_of=args.as_of)
    top = offers.sort_values("priority", ascending=False).drop_duplicates("patient_id")
    print(f"Офферов: {len(offers)}, пациентов с поводом: {offers['patient_id'].nunique()}")
    for code, n in offers["trigger"].value_counts().items():
        print(f"  {code}: {n}")
    print("Тон (лучший оффер пациента):", ", ".join(f"{k} {v}" for k, v in top["tone"].value_counts().items()))


if __name__ == "__main__":
    main()
