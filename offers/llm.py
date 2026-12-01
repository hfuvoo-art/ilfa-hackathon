"""Генерация текстов офферов через GigaChat.

Персональные данные в нейросеть НЕ уходят (152-ФЗ): только повод, категории прошлого лечения,
тон и канал. Имя — плейсхолдер {name}, его подставляет приложение уже после генерации.
Любой сбой (нет ключа, нет интернета, текст не прошёл проверку) -> None, и build.py берёт шаблон.

Ключ — переменная LLM_API_KEY (Authorization key из кабинета developers.sber.ru), в файле .env.
"""
from __future__ import annotations

import os
import re

from offers.templates import MAX_LEN

SYSTEM_PROMPT = (
    "Ты заботливый администратор стоматологической клиники «Ильфа». "
    "Пишешь короткое сообщение пациенту, которое звучит как забота, а не как реклама.\n"
    "Правила:\n"
    "1. Не больше 250 символов. Начни так: «{name}, здравствуйте!» — именно {name} в фигурных скобках, "
    "имя подставится потом. Во втором предложении назови клинику «Ильфа».\n"
    "2. Пиши только то, что есть в поводе. НЕ утверждай ничего о здоровье и результате лечения: "
    "не пиши, что имплант прижился, зуб здоров, «прошло достаточно времени», «следующий шаг уже близко», "
    "всё готово к следующему этапу, — этого мы не знаем.\n"
    "3. Без давления и рекламы: не пиши «не откладывайте», «успейте», «акция», «скидка», «срочно», "
    "«гарантированный результат», про красоту улыбки; без капслока и восклицательных знаков, кроме приветствия.\n"
    "4. Гарантию не упоминай: её условия клиника не подтвердила. "
    "Никаких условий, цен и сроков, которых нет в поводе.\n"
    "5. Упоминай только лечение из истории пациента. Закончи мягким вопросом про удобное время.\n"
    "6. Не называй сроки («полгода», «почти год», «месяц»): говори «давно». Дату можно назвать только ту, что есть в поводе.\n"
    "7. Не придумывай того, чего нет в поводе: никаких «персональных приглашений», акций, рекомендаций врача. "
    "Не пиши «рекомендуем». Возраст ребёнка неизвестен — не называй его малышом. "
    "Не приписывай врачу чувств и действий («врач помнит», «ждёт вас»). "
    "Не обещай «всё пройдёт спокойно/комфортно» и «в любое время» — у клиники расписание.\n"
    "8. Последняя фраза — полный вежливый вопрос: «Подберём удобное время?» или «Записать вас?».\n"
    "9. Стиль — вежливый и официальный, но тёплый. Без разговорного: «это недолго», «не больно», «заглянете», «запишем?».\n"
    "Пример хорошего текста: «{name}, здравствуйте! Это клиника «Ильфа». Давно не были на "
    "профессиональной гигиене — самое время прийти снова. Подберём удобное время?»\n"
    "Ответь только текстом сообщения, без кавычек и пояснений."
)

TONE_HINT = {
    "care": "тёплый и заботливый",
    "calm": "спокойный и бережный: подчеркни, что всё пройдёт комфортно и врач всё объяснит",
    "reliability": "уверенный: сделай акцент на плане лечения, следующем этапе и сроках",
    "light": "лёгкий и короткий, 1–2 предложения",
}

CHANNEL_HINT = {"sms": "SMS", "messenger": "сообщение в мессенджере", "call": "текст-подсказка для звонка администратора"}

# Упоминание лечения -> категория, которая должна быть в истории (проверка на «галлюцинации»).
SERVICE_WORDS = {
    "Имплантация": r"имплант",
    "Ортодонтия": r"брекет|элайнер|ортодонт|коррекц",
    "Ортопедия": r"протез|винир|коронк",
    "Хирургия": r"удален|удалить",
    "Детская": r"ребен|ребён|детск",
}


class LLMUnavailable(Exception):
    """Нейросеть недоступна (сеть, ключ, лимиты): дальше в этом запуске используем шаблоны."""


# Давление, реклама и выдуманные медицинские факты (взято из реальных плохих ответов модели).
FORBIDDEN = re.compile(
    r"!!|акци|скидк|срочно|не откладыва|успейте|гарантирова|гарантия качества|улыбк|красот"
    r"|прижил|интегрир|успешно|готов к|по прежним условиям|приближается"
    r"|прош(ло|ёл|ел)\s+(уже\s+)?(почти\s+)?(полгода|год|\d+\s+месяц)"  # сроки модель не придумывает
    r"|достаточно времени|уже близко|уже скоро|обеспеч|гарантию на результат|гарантия на результат"
    r"|сохран\w*\s+результат|надёжност\w*\s+результат|надежност\w*\s+результат"
    r"|полгода|\bгода?\b|месяц|недел|\bдн(я|ей)\b|\bдень\b"  # сроки не называем (даты — см. DATE ниже)
    r"|рекоменд|персональн\w*\s+приглашени|малыш"
    r"|вс[её] пройд[её]т|любое удобное|в любое время|помнит|ждёт вас|ждет вас|ждёт на|ждет на|видели нас"
    r"|недолг|не больно|небольно|заглян|запишем\?|будет рад",  # разговорное и чувства врача
    re.IGNORECASE,
)
DATE = re.compile(r"\b\d{2}\.\d{2}\.\d{4}\b")  # дата в тексте — только если она есть в поводе (факт)
CAPS = re.compile(r"\b[А-ЯЁ]{4,}\b")  # слово капсом


def build_messages(trigger: str, reason: str, offer: str, tone: str, channel: str,
                   history: list[str], child: bool = False) -> list[dict]:
    """Сообщения для модели. Только обезличенные признаки — никаких имён и фамилий."""
    user = (
        f"Повод: {reason}.\n"
        f"Что предлагаем: {offer}.\n"
        f"Лечение в истории (категории): {', '.join(history) or 'нет данных'}.\n"
        f"Тон: {TONE_HINT[tone]}.\n"
        f"Канал: {CHANNEL_HINT.get(channel, channel)}."
    )
    if child or trigger == "child_checkup":
        user += ("\nПациент — ребёнок, сообщение читает родитель. Начни так: «Здравствуйте! Это клиника «Ильфа», "
                 "пациент — {name}.» и дальше обращайся к родителю.")
    return [{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": user}]


def check_text(text: str, history: list[str], trigger: str, child: bool = False, tone: str | None = None,
               reason: str | None = None) -> bool:
    """Автопроверка ответа модели: длина, плейсхолдер, без давления, без чужого лечения."""
    if not text or len(text) > MAX_LEN or text.count("{name}") != 1 \
            or FORBIDDEN.search(text) or CAPS.search(text) or "Ильф" not in text:
        return False
    if text.count("!") > 1:  # восклицательный знак — только в приветствии
        return False
    # Дата допустима, только если она есть в поводе: это событие из истории пациента, а не выдумка.
    if any(d not in (reason or "") for d in DATE.findall(text)):
        return False
    if re.search(r"(^|[.!?]\s*)Удобное время( для визита)?\?\s*$", text):  # обрубок вместо вопроса
        return False
    if re.search(r"гарант", text, re.IGNORECASE):
        return False  # гарантию не упоминаем ни в каком тоне: клиника её условия не подтвердила
    low = text.casefold()
    # Статус лечения модель не додумывает: «после лечения» — когда оно не закончено,
    # «продолжение лечения» — когда никакого лечения не идёт.
    if trigger.startswith("unfinished") and re.search(r"после\s+\w*\s*лечени|заверш[её]нн", low):
        return False
    if not trigger.startswith("unfinished") and re.search(r"продолж\w*\s+(вашего\s+)?лечени", low):
        return False
    for category, pattern in SERVICE_WORDS.items():
        allowed = category in history or (category == "Детская" and (child or trigger == "child_checkup"))
        if not allowed and re.search(pattern, low):
            return False
    return True


def gigachat_call(messages: list[dict]) -> str:
    """Один запрос к GigaChat. Бросает исключение при любой ошибке сети/доступа."""
    from gigachat import GigaChat
    from gigachat.models import Chat, Messages, MessagesRole

    roles = {"system": MessagesRole.SYSTEM, "user": MessagesRole.USER}
    model = os.environ.get("LLM_MODEL", "GigaChat-2")  # свежие версии библиотеки требуют модель явно
    chat = Chat(model=model, messages=[Messages(role=roles[m["role"]], content=m["content"]) for m in messages],
                temperature=0.4, max_tokens=200)
    # verify_ssl_certs=False — упрощение для хакатона: у GigaChat сертификат Минцифры, которого нет
    # в стандартном наборе. Для внедрения: скачать сертификат и передать ca_bundle_file.
    with GigaChat(credentials=api_key(), scope=os.environ.get("LLM_SCOPE", "GIGACHAT_API_PERS"),
                  model=model, verify_ssl_certs=False, timeout=float(os.environ.get("LLM_TIMEOUT", 15))) as giga:
        return giga.chat(chat).choices[0].message.content.strip()


def api_key() -> str | None:
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except ImportError:
        pass
    return os.environ.get("LLM_API_KEY") or None


def generate_text(trigger: str, reason: str, offer: str, tone: str, channel: str, history: list[str],
                  call=gigachat_call, child: bool = False) -> str | None:
    """Текст от LLM или None, если ответ не прошёл проверку (тогда берётся шаблон).
    Если нейросеть недоступна — LLMUnavailable. call подменяется в тестах."""
    messages = build_messages(trigger, reason, offer, tone, channel, history, child)
    for _ in range(2):  # одна повторная попытка, если текст не прошёл проверку
        try:
            text = call(messages).strip().strip('"«»')
        except Exception as exc:  # нет сети, неверный ключ, лимиты — демо не должно падать
            raise LLMUnavailable(type(exc).__name__) from exc
        if check_text(text, history, trigger, child, tone, reason):
            return text
    return None


def diagnose() -> None:
    """Проверка подключения: python -m offers.llm. Ключ не печатается."""
    import gigachat
    from gigachat import GigaChat

    key = api_key()
    print("Версия библиотеки gigachat:", getattr(gigachat, "__version__", "неизвестна"))
    print("Ключ LLM_API_KEY:", f"есть, {len(key)} символов" if key else "НЕТ (проверьте .env)")
    print("Scope:", os.environ.get("LLM_SCOPE", "GIGACHAT_API_PERS"), "| Модель:", os.environ.get("LLM_MODEL", "GigaChat-2"))
    if not key:
        return
    try:
        with GigaChat(credentials=key, scope=os.environ.get("LLM_SCOPE", "GIGACHAT_API_PERS"),
                      verify_ssl_certs=False, timeout=30) as giga:
            print("Доступные модели:", [m.id_ for m in giga.get_models().data])
    except Exception as exc:
        print("Ошибка при получении моделей:", type(exc).__name__, str(exc)[:500])
    try:
        print("Пробный ответ:", gigachat_call([{"role": "user", "content": "Ответь одним словом: привет"}]))
    except Exception as exc:
        print("Ошибка при пробном запросе:", type(exc).__name__, str(exc)[:500])


if __name__ == "__main__":
    diagnose()
