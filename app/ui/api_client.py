"""Тонкий клиент к API. Интерфейс ходит только в API, не в базу напрямую."""
from __future__ import annotations

import os

import requests
import streamlit as st

API_URL = os.getenv("API_URL", "http://localhost:8000")

RESULTS = {
    "booked": "Записался",
    "no_answer": "Не дозвонились",
    "call_back": "Перезвонить",
    "refused": "Отказ",
    "sent": "Сообщение отправлено",
}
TONES = {"care": "Забота", "calm": "Спокойствие", "reliability": "Надёжность", "light": "Легко и коротко"}
TRIGGERS = {
    "implant_control": "Контроль импланта",
    "hygiene_due": "Пора на гигиену",
    "hygiene_only": "Только гигиена",
    "unfinished_implant": "Незавершённая имплантация",
    "unfinished_ortho": "Незавершённая ортодонтия",
    "lost_after_first": "Пропал после 1 визита",
    "sleeping_valuable": "Спящий ценный",
    "child_checkup": "Осмотр ребёнка",
    "seasonal": "Сезонный повод",
}
CHANNELS = {"call": "Звонок", "sms": "SMS", "messenger": "Мессенджер"}
# Теги из комментариев (таблица comment_tags) — по-русски для экрана
TAGS = {
    "anxious": "тревожный",
    "complex_case": "сложный случай",
    "parent": "родитель",
    "pregnant_or_nursing": "беременность или кормление",
    "price_sensitive": "важна цена",
    "thinking": "думает",
}
GENDERS = {"F": "женский", "M": "мужской", "unknown": "не указан"}


# Одно соединение с API на все запросы (keep-alive): не тратим время на новое подключение при каждом запросе
_http = requests.Session()
# Ответы, которые меняются только после загрузки xls: экран «Загрузка визитов» сбрасывает этот кэш (st.cache_data.clear()).
# Очередь звонков, карточку пациента и контакты не кэшируем: они должны обновляться сразу после отметки звонка.
CACHED = {"/stats", "/meta", "/segments", "/patients"}


def _fetch(path: str, params: dict):
    try:
        r = _http.get(f"{API_URL}{path}", params=params, timeout=30)
    except requests.ConnectionError:
        st.error(f"API недоступен по адресу {API_URL}. Запустите: make api")
        st.stop()
    r.raise_for_status()
    return r.json()


@st.cache_data(ttl=600, show_spinner=False)
def _fetch_cached(path: str, params: tuple):
    return _fetch(path, dict(params))


@st.cache_data(ttl=600, show_spinner=False)
def queue_snapshot() -> list[dict]:
    """Вся очередь в её порядке (без фильтров) — для экранов прогноза и «Как это работает».
    Кэш на 10 минут, сбрасывается при загрузке xls; экран очереди звонков ходит в /calls напрямую."""
    return _fetch("/calls", {"limit": 1000})


def get(path: str, **params):
    params = {k: v for k, v in params.items() if v not in (None, "", "Все")}
    if path in CACHED:
        return _fetch_cached(path, tuple(sorted(params.items())))
    return _fetch(path, params)


# Настройки «Плана обзвона» — общие для всей клиники, хранятся на сервере. Границы — как у полей на экране
SETTING_LIMITS = {"calls_per_day": (10, 150), "admin_minutes": (1, 30), "admin_rate": (100, 3000), "margin": (10, 80)}


def clinic_settings() -> dict:
    """Не кэшируем: если кто-то поменял план, у всех сразу новые значения."""
    saved = _fetch("/settings", {})
    return {k: min(hi, max(lo, int(saved[k]))) for k, (lo, hi) in SETTING_LIMITS.items()}


def calls_per_day() -> int:
    """Контактов в день — одно число на весь сайт: задаётся в «Плане обзвона», очередь показывает столько же."""
    return clinic_settings()["calls_per_day"]


def post(path: str, json=None, files=None):
    r = _http.post(f"{API_URL}{path}", json=json, files=files, timeout=300)
    return r


def ink() -> str:
    """Тёмный цвет графиков в светлой теме, светлый — в тёмной (тема браузера, переключатель theme.js)."""
    return "#E6E9EE" if st.context.theme.type == "dark" else "#17212D"


def rub(x) -> str:
    """Деньги для людей: 129,2 млн ₽, 34 841 ₽."""
    if x is None:
        return "—"
    if abs(x) >= 1_000_000:
        return f"{x / 1_000_000:.1f} млн ₽".replace(".", ",")
    return f"{x:,.0f} ₽".replace(",", "\u00a0")


def ru_date(iso: str | None) -> str:
    """2026-09-17 → 17.09.2026"""
    return ".".join(reversed(iso[:10].split("-"))) if iso else "—"


def header(title: str, purpose: str):
    """Заголовок экрана и одна строка о том, зачем он нужен."""
    st.title(title)
    st.caption(purpose)
    source_badge()


def source_badge():
    """Откуда данные на экране: на защите это должно быть видно всегда."""
    s = get("/stats")
    if s["source"] == "fixtures":
        st.caption("⚠️ Сейчас показаны **фейковые данные**. Настоящая база подключится сама, когда etl/ её построит.")
    elif s["period"]:
        start, end = (ru_date(d) for d in s["period"])
        patients = f"{s['patients']:,}".replace(",", "\u00a0")
        st.caption(f"Данные: реальная обезличенная база клиники, {patients} пациентов, визиты с {start} по {end}.")
