"""Точка входа Streamlit. Запуск: streamlit run app/ui/Home.py"""
import hmac
import os
from pathlib import Path

import streamlit as st

st.set_page_config(page_title="Ильфа — пациенты", page_icon="🦷", layout="wide")
st.logo(str(Path(__file__).parent / "logo.svg"), size="large")
# Тема не умеет задать цвет текста на кнопках, плашках и подсказках: на золоте и шалфее белый/цветной текст
# плохо читается (2–2.5:1), поэтому делаем его тёмным (5.8:1 на золоте).
st.html("""<style>
[data-testid="stBaseButton-primary"]{color:#2B3329}
[data-testid="stBaseButton-primary"]:hover{background:#B8995B;border-color:#B8995B;color:#2B3329}
.stMarkdownBadge{color:#2B3329 !important}
[data-testid="stAlert"] *{color:#2B3329}
</style>""")

# Вход по паролю из APP_PASSWORD. Если переменная пустая (локальная разработка) — без пароля.
PASSWORD = os.getenv("APP_PASSWORD", "")


def login():
    st.title("Ильфа")
    st.caption("Маркетинг, который помнит каждого пациента. Введите пароль, который выдал администратор стенда.")
    entered = st.text_input("Пароль", type="password")
    if entered and hmac.compare_digest(entered, PASSWORD):
        st.session_state["authed"] = True
        st.rerun()
    if entered:
        st.error("Неверный пароль")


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
