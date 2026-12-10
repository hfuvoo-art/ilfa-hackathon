"""Слой доступа к данным.

Все экраны и API берут данные только отсюда. Источник выбирается автоматически:
- если в базе (DATABASE_URL) есть таблицы контракта — читаем базу;
- иначе — фейковые данные из fixtures.py.
Так можно работать до того, как etl/, analytics/ и offers/ отдадут свои таблицы.
"""
from __future__ import annotations

import json
import os
import threading
from datetime import datetime
from zoneinfo import ZoneInfo
from functools import lru_cache

import pandas as pd
from sqlalchemy import create_engine, inspect, text

from app import config, fixtures

REQUIRED_TABLES = ["visits", "visit_items", "patients"]  # без них база бесполезна


@lru_cache
def engine():
    return create_engine(config.DATABASE_URL, future=True)


# Кэш таблиц в памяти API. Раньше каждый запрос заново читал таблицы из базы (visit_items — 12 тыс. строк),
# и каждый экран ждал этого чтения. Теперь таблица читается один раз и живёт в памяти, пока файл базы не изменился:
# загрузка xls, пересчёт сегментов и поводов, перегенерация текста, отметка звонка меняют файл, и кэш сбрасывается сам.
# Кэшируем только SQLite-файл: у другой базы нет файла, по которому видно изменения, она читается как раньше.
_cache: dict = {"version": None, "tables": None, "frames": {}, "memo": {}}


def _version() -> tuple | None:
    """Отметка изменения файла базы (и журнала -wal). None — кэшировать нельзя."""
    url = engine().url
    if url.get_backend_name() != "sqlite" or not url.database or url.database == ":memory:":
        return None
    stamps = []
    for suffix in ("", "-wal"):
        try:
            st = os.stat(url.database + suffix)
            stamps.append((st.st_mtime_ns, st.st_size))
        except OSError:
            stamps.append(None)
    return tuple(stamps)


def _fresh() -> bool:
    """Сбросить кэш, если база изменилась. True — кэшем можно пользоваться."""
    v = _version()
    if v is None or v != _cache["version"]:
        _cache.update(version=v, tables=None, frames={}, memo={})
    return v is not None


def invalidate():
    """Сбросить кэш сразу после записи в базу (отметка звонка, загрузка, перегенерация): не ждём отметки времени файла."""
    _cache.update(version=None, tables=None, frames={}, memo={})


def memo(key: str, fn):
    """Значение, посчитанное по таблицам (например, номера врачей), живёт до изменения базы — как кэш таблиц."""
    cached = _fresh()
    # Сохраняем в кэш этой версии, даже если во время расчёта база успела измениться.
    values = _cache["memo"]
    if cached and key in values:
        return values[key]
    value = fn()
    if cached:
        values[key] = value
    return value


def _db_tables() -> set[str]:
    cached = _fresh()
    if cached and _cache["tables"] is not None:
        return _cache["tables"]
    try:
        names = set(inspect(engine()).get_table_names())
    except Exception:
        return set()
    if cached:
        _cache["tables"] = names
    return names


def source() -> str:
    """'db', если в базе есть таблицы контракта, иначе 'fixtures'."""
    return "db" if set(REQUIRED_TABLES) <= _db_tables() else "fixtures"


@lru_cache
def _fixtures() -> dict[str, pd.DataFrame]:
    return fixtures.build()


def table(name: str) -> pd.DataFrame:
    """Таблица контракта целиком. Пустой DataFrame, если таблицы ещё нет."""
    if source() == "fixtures":
        return _fixtures().get(name, pd.DataFrame()).copy()
    if name not in _db_tables():
        return pd.DataFrame()
    cached = _fresh()
    df = _cache["frames"].get(name) if cached else None
    if df is None:
        df = pd.read_sql_table(name, engine())
        if cached:
            _cache["frames"][name] = df
    return df.copy()  # копия: вызывающий код может менять таблицу, кэш от этого не портится


# ---------- contacts: единственная таблица, которую пишет app ----------

_memory_contacts: list[dict] = []


def _contacts_ddl() -> str:
    pk = "INTEGER PRIMARY KEY AUTOINCREMENT" if engine().dialect.name == "sqlite" else "SERIAL PRIMARY KEY"
    return (f"CREATE TABLE IF NOT EXISTS contacts (contact_id {pk}, patient_id TEXT NOT NULL, "
            "offer_id TEXT, result TEXT NOT NULL, note TEXT, created_at TIMESTAMP NOT NULL)")


def add_contact(patient_id: str, result: str, offer_id: str | None = None, note: str | None = None) -> dict:
    row = {"patient_id": patient_id, "offer_id": offer_id, "result": result,
           "note": note or "", "created_at": datetime.now(ZoneInfo(config.TIMEZONE)).replace(tzinfo=None)}
    if source() == "fixtures":
        row["contact_id"] = len(_memory_contacts) + 1
        _memory_contacts.append(row)
        return row
    with engine().begin() as con:
        con.execute(text(_contacts_ddl()))
        con.execute(text("INSERT INTO contacts (patient_id, offer_id, result, note, created_at) "
                         "VALUES (:patient_id, :offer_id, :result, :note, :created_at)"), row)
    invalidate()  # отметка должна быть видна сразу
    return row


def contacts(patient_id: str | None = None) -> pd.DataFrame:
    if source() == "fixtures":
        df = pd.DataFrame(_memory_contacts, columns=["contact_id", "patient_id", "offer_id", "result", "note", "created_at"])
    elif "contacts" in _db_tables():
        df = table("contacts")  # из кэша: очередь спрашивает отметки при каждом показе
    else:
        return pd.DataFrame(columns=["contact_id", "patient_id", "offer_id", "result", "note", "created_at"])
    if patient_id:
        df = df[df.patient_id == patient_id]
    return df.sort_values("created_at", ascending=False)


# ---------- настройки клиники: одно значение на весь сайт ----------
# Хранятся в settings.json рядом с базой (в data/, которая не попадает в git и переживает перезапуск Docker).
# Отдельный файл, а не таблица: контракт данных не меняется, а кэш таблиц API от записи настроек не сбрасывается.

# «План обзвона»: контактов в день (и размер очереди), минут на пациента, ставка администратора ₽/ч, маржа %
SETTINGS_DEFAULTS = {"calls_per_day": 40, "admin_minutes": 5, "admin_rate": 450, "margin": 40}
_settings_lock = threading.Lock()


def _settings_path() -> str:
    url = engine().url
    if url.get_backend_name() == "sqlite" and url.database and url.database != ":memory:":
        return os.path.join(os.path.dirname(os.path.abspath(url.database)), "settings.json")
    return os.path.join("data", "settings.json")


def settings() -> dict:
    try:
        with open(_settings_path(), encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        saved = {}
    return {k: saved.get(k, v) for k, v in SETTINGS_DEFAULTS.items()}


def save_settings(**changes) -> dict:
    with _settings_lock:
        current = settings()
        current.update({k: v for k, v in changes.items() if k in SETTINGS_DEFAULTS})
        path = _settings_path()
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(current, f, ensure_ascii=False)
        os.replace(tmp, path)  # атомарно: при сбое старый файл остаётся целым
    return current
