"""Признаки из комментариев администраторов и выбор тона сообщения.

Быстрый вариант на регулярных выражениях: работает без интернета и без LLM.
Словари подобраны по реальным комментариям из архива (см. offers/STATUS.md).
"""
from __future__ import annotations

import re

import pandas as pd

# Тег -> регулярное выражение. Ищем по комментарию в нижнем регистре.
# «скидк» сознательно НЕ считаем признаком price_sensitive: в данных это в основном
# скидки, которые даёт сама клиника («скидка 20% на ДР»), а не возражение пациента.
TAG_PATTERNS: dict[str, re.Pattern] = {
    "parent": re.compile(r"\bмам[аыуе]\b|ребен|ребён|\bдоч|\bсын|малыш|детск|\bдет(и|ей)\b"),
    "pregnant_or_nursing": re.compile(r"беремен|кормящ|корми\w*\s+грудью|\bгв\b|грудн\w*\s+вскармл"),
    "anxious": re.compile(r"тревож|боит|боят|боязн|страх|пережива|паник|фоби|седаци"),
    "price_sensitive": re.compile(r"дорог|рассроч|бюджет|подешевл|нет денег|финанс"),
    "thinking": re.compile(r"подума|думает|\bрешит\b|решает|сомнева|не определил|выбира|выбрать"),
    "complex_case": re.compile(
        r"презентац|план\w*\s+лечен|комплексн|имплант|синус|костн\w*\s+пласт|протезир"
    ),
}

# Теги, при которых говорим спокойно и делаем акцент на безболезненности.
CALM_TAGS = {"anxious", "parent", "pregnant_or_nursing"}


def extract_tags(comment: str | None) -> list[str]:
    """Список тегов для одного комментария (может быть пустым)."""
    if not isinstance(comment, str):  # None или NaN из pandas
        return []
    text = comment.casefold().replace("ё", "е")
    return [tag for tag, pattern in TAG_PATTERNS.items() if pattern.search(text)]


def build_comment_tags(visits: pd.DataFrame) -> pd.DataFrame:
    """Таблица comment_tags по контракту: visit_id, patient_id, tag."""
    rows = [
        {"visit_id": v, "patient_id": p, "tag": tag}
        for v, p, c in zip(visits["visit_id"], visits["patient_id"], visits["comment"])
        for tag in extract_tags(c)
    ]
    return pd.DataFrame(rows, columns=["visit_id", "patient_id", "tag"])


def choose_tone(default_tone: str, tags: set[str], is_child: bool = False) -> str:
    """Тон сообщения: персона пациента важнее тона триггера по умолчанию.

    1. Тревожный, родитель, беременная/кормящая, детский пациент -> calm
       (спокойствие и безболезненность).
    2. Сложное дорогое лечение -> reliability (надёжность и гарантии).
    3. Иначе — тон триггера из triggers.yaml (care / light / reliability / calm).
    """
    if tags & CALM_TAGS or is_child:
        return "calm"
    if "complex_case" in tags:
        return "reliability"
    return default_tone
