"""Точка входа Streamlit. Запуск: streamlit run app/ui/Home.py"""
import base64
import hmac
import os
from pathlib import Path

import streamlit as st

st.set_page_config(page_title="Ильфа — маркетинг, который помнит пациента", page_icon="🦷", layout="wide")
st.logo(str(Path(__file__).parent / "logo.svg"), size="large")
# Liquid Glass: стекло, тени, анимации и тёмный текст на кнопках задаёт style.css (тема Streamlit этого не умеет)
st.html(f"<style>{(Path(__file__).parent / 'style.css').read_text(encoding='utf-8')}</style>")
# Моушн, которому нужен JavaScript: прелоадер, появление при прокрутке, счётчики, курсор, магнитные кнопки (motion.js)
st.html(f"<script>{(Path(__file__).parent / 'motion.js').read_text(encoding='utf-8')}</script>", unsafe_allow_javascript=True)

# Вход по паролю из APP_PASSWORD. Если переменная пустая (локальная разработка) — без пароля.
PASSWORD = os.getenv("APP_PASSWORD", "")


# Экран входа: большой анимированный зуб (tooth.svg, анимации внутри файла) и подпись. Стили — в style.css, класс .ilfa-hero.
# Наклон зуба за мышью и прыжок с искрами по нажатию делает motion.js (класс .ilfa-tooth)
def words(text: str, start: int = 0) -> str:
    """Слова в масках для анимации появления заголовка по словам (стили .ilfa-w в style.css)."""
    return " ".join(f'<span class="ilfa-w"><span style="--i:{start + i}">{w}</span></span>' for i, w in enumerate(text.split()))


WORDS_TAGLINE = words("Маркетинг, который помнит каждого пациента")
WORDS_TITLE = words("Ильфа", start=5)
TOOTH = base64.b64encode((Path(__file__).parent / "tooth.svg").read_bytes()).decode()
LOGIN_HERO = f"""<div class="ilfa-hero">
<div class="ilfa-tooth"><div class="ilfa-tooth-body"><img src="data:image/svg+xml;base64,{TOOTH}" alt=""></div></div>
<div><b>{WORDS_TAGLINE}</b><h1>{WORDS_TITLE}</h1>
<p>Кому позвонить сегодня, что предложить и как сказать — по истории визитов клиники.</p></div>
</div>"""


def login():
    _, mid, _ = st.columns([1, 3, 1])
    box = mid.container(border=True)
    box.html(LOGIN_HERO)
    with box.form("login", border=False):
        entered = st.text_input("Пароль", type="password", placeholder="Введите пароль")
        st.caption("Внутренний сервис клиники «Ильфа». Пароль выдаёт администратор стенда. Нет доступа? Напишите в Telegram: [@hfuvo](https://t.me/hfuvo).")
        sent = st.form_submit_button("Войти", type="primary")
    if sent and hmac.compare_digest(entered, PASSWORD):
        st.session_state["authed"] = True
        st.rerun()
    if sent:
        box.error("Неверный пароль")


if PASSWORD and not st.session_state.get("authed"):
    # st.navigation вызываем всегда: иначе Streamlit сам откроет страницы из pages/ по прямой ссылке
    pages = [st.Page(login, title="Вход", icon=":material/lock:")]
else:
    pages = {
        "Работа с пациентами": [
            st.Page("pages/calls.py", title="Кому позвонить сегодня", icon=":material/call:", default=True),
            st.Page("pages/patient.py", title="Карточка пациента", icon=":material/person:"),
        ],
        "Аналитика": [
            st.Page("pages/segments.py", title="Сегменты", icon=":material/groups:"),
            st.Page("pages/analytics.py", title="Графики и выводы", icon=":material/monitoring:"),
        ],
        "Данные": [
            st.Page("pages/upload.py", title="Загрузка визитов", icon=":material/upload_file:"),
        ],
    }
st.navigation(pages).run()
