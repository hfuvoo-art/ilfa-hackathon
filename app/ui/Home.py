"""Точка входа Streamlit. Запуск: streamlit run app/ui/Home.py"""
import base64
import hmac
import os
from pathlib import Path

import streamlit as st

st.set_page_config(page_title="Ильфа — пациенты", page_icon="🦷", layout="wide")
st.logo(str(Path(__file__).parent / "logo.svg"), size="large")
# Liquid Glass: стекло, тени, анимации и тёмный текст на кнопках задаёт style.css (тема Streamlit этого не умеет)
st.html(f"<style>{(Path(__file__).parent / 'style.css').read_text(encoding='utf-8')}</style>")

# Вход по паролю из APP_PASSWORD. Если переменная пустая (локальная разработка) — без пароля.
PASSWORD = os.getenv("APP_PASSWORD", "")


# Экран входа: парящий стеклянный зуб (tooth.svg) и подпись. Стили и анимация — в style.css, класс .ilfa-hero
TOOTH = base64.b64encode((Path(__file__).parent / "tooth.svg").read_bytes()).decode()
LOGIN_HERO = f"""<div class="ilfa-hero">
<img src="data:image/svg+xml;base64,{TOOTH}" alt="">
<div><b>Маркетинг, который помнит каждого пациента</b><h1>Ильфа</h1>
<p>Кому позвонить сегодня, что предложить и как сказать — по истории визитов клиники.</p></div>
</div>"""


def login():
    _, mid, _ = st.columns([1, 2.4, 1])
    box = mid.container(border=True)
    box.html(LOGIN_HERO)
    entered = box.text_input("Пароль", type="password", placeholder="Пароль выдаёт администратор стенда")
    if entered and hmac.compare_digest(entered, PASSWORD):
        st.session_state["authed"] = True
        st.rerun()
    if entered:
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
