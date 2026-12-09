"""Точка входа Streamlit. Запуск: streamlit run app/ui/Home.py"""
import base64
import hmac
import os
import re
import time
from pathlib import Path

import streamlit as st

st.set_page_config(page_title="Ильфа — маркетинг, который помнит пациента", page_icon="🦷", layout="wide")


@st.cache_resource(show_spinner=False)
def asset(name: str) -> str:
    """Стили и скрипты уходят в браузер при каждом нажатии, поэтому читаем файл один раз и убираем комментарии:
    так передаётся на треть меньше (комментарии на кириллице весят вдвое больше латиницы). Код не меняется."""
    text = (Path(__file__).parent / name).read_text(encoding="utf-8")
    if name.endswith(".css"):
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    else:
        lines = []
        for line in text.split("\n"):
            if line.strip().startswith("//"):
                continue  # строка-комментарий
            lines.append(re.sub(r"(?<=[;,{}()\]\w'\"`])\s+//\s.*$", "", line))  # комментарий в конце строки кода
        text = "\n".join(lines)
    return re.sub(r"\n\s*\n+", "\n", text)

# Тема (светлая или тёмная) ставится первой, до остальных стилей, чтобы не мигал светлый экран (theme.js)
st.html(f"<script>{asset('theme.js')}</script>", unsafe_allow_javascript=True)
# Liquid Glass: стекло, тени, анимации и тёмный текст на кнопках задаёт style.css (тема Streamlit этого не умеет)
st.html(f"<style>{asset('style.css')}</style>")
# Моушн, которому нужен JavaScript: прелоадер, появление при прокрутке, счётчики, курсор, магнитные кнопки (motion.js)
st.html(f"<script>{asset('motion.js')}</script>", unsafe_allow_javascript=True)
# Эффект глубины: фигуры на фоне плывут при прокрутке, наклон карточек (depth.css, depth.js). Убрать эти две строки — эффекта нет
st.html(f"<style>{asset('depth.css')}</style>")
st.html(f"<script>{asset('depth.js')}</script>", unsafe_allow_javascript=True)
# Переход между страницами «челюсть» (jaw.css, jaw.js). Убрать эти две строки — вернётся прежняя плашка из motion.js
st.html(f"<style>{asset('jaw.css')}</style>")
st.html(f"<script>{asset('jaw.js')}</script>", unsafe_allow_javascript=True)
# Тёмная тема и кнопка переключения: стили последними, чтобы перекрывать светлые (theme.css)
st.html(f"<style>{asset('theme.css')}</style>")

# Вход по логину и паролю, у каждой роли свои вкладки. Пароли — в .env: APP_PASSWORD_RUKOVODITEL, _MARKETOLOG, _VRACH.
# Старый общий APP_PASSWORD работает как пароль руководителя. Все пароли пустые (локальная разработка) — вход без пароля.
# Вкладки: calls, patient, results, segments, analytics, plan, visit, upload, about (url_path страниц ниже)
ROLES = {
    "rukovoditel": ("Руководитель", ["calls", "patient", "results", "visit", "segments", "analytics", "plan", "upload", "about"]),
    "marketolog": ("Маркетолог", ["calls", "patient", "results", "segments", "analytics", "plan", "about"]),
    "vrach": ("Врач", ["visit", "patient", "analytics", "about"]),
}
PASSWORDS = {login: os.getenv(f"APP_PASSWORD_{login.upper()}", "") for login in ROLES}
PASSWORDS["rukovoditel"] = PASSWORDS["rukovoditel"] or os.getenv("APP_PASSWORD", "")
PASSWORDS = {login: pw for login, pw in PASSWORDS.items() if pw}  # роль без пароля войти не может
PASSWORD = "|".join(PASSWORDS[k] for k in sorted(PASSWORDS))  # ключ подписи cookie: сменили любой пароль — все входят заново
# Вход держится 12 часов в cookie, чтобы F5 и прямые ссылки не спрашивали пароль снова
COOKIE = "ilfa_auth"
COOKIE_TTL = 12 * 3600


def make_token(role: str) -> str:
    """Токен «срок.роль.подпись»: подпись HMAC-SHA256 ключом из паролей. Сами пароли в cookie не попадают."""
    body = f"{int(time.time()) + COOKIE_TTL}.{role}"
    return f"{body}.{hmac.new(PASSWORD.encode(), body.encode(), 'sha256').hexdigest()}"


def token_role(token: str | None) -> str | None:
    """Роль из действующего токена, иначе None."""
    body, _, sig = (token or "").rpartition(".")
    exp, _, role = body.partition(".")
    good = hmac.new(PASSWORD.encode(), body.encode(), "sha256").hexdigest()
    if exp.isdecimal() and int(exp) > time.time() and role in PASSWORDS and hmac.compare_digest(sig.encode(), good.encode()):
        return role
    return None


def write_cookie(value: str, max_age: int):
    # Скрипт исполняется в самой странице, поэтому document.cookie — cookie сайта. Secure — только на https
    st.html(f"""<script>document.cookie = "{COOKIE}={value}; max-age={max_age}; path=/; SameSite=Lax"
        + (location.protocol === "https:" ? "; Secure" : "");</script>""", unsafe_allow_javascript=True)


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
        user = st.text_input("Логин", placeholder="rukovoditel, marketolog или vrach").strip().lower()
        entered = st.text_input("Пароль", type="password", placeholder="Введите пароль")
        st.caption("Внутренний сервис клиники «Ильфа». Логин и пароль выдаёт руководитель. Нет доступа? Напишите в Telegram: [@hfuvo](https://t.me/hfuvo).")
        sent = st.form_submit_button("Войти", type="primary")
    if sent and hmac.compare_digest(entered.encode(), PASSWORDS.get(user, "\0").encode()):
        st.session_state["authed"] = True
        st.session_state["role"] = user
        st.session_state.pop("logged_out", None)
        # Cookie пишем на следующем рендере: скрипт до st.rerun() не успел бы выполниться
        st.session_state["new_token"] = make_token(user)
        st.rerun()
    if sent:
        box.error("Неверный логин или пароль")


if PASSWORD and not st.session_state.get("logged_out") and not st.session_state.get("authed"):
    if role := token_role(st.context.cookies.get(COOKIE)):
        st.session_state["authed"] = True
        st.session_state["role"] = role
if PASSWORD and st.session_state.get("logged_out"):
    # st.context.cookies в этой сессии ещё помнит старую cookie, поэтому после выхода её не читаем, а стираем в браузере
    write_cookie("", 0)
if PASSWORD and st.session_state.get("authed"):
    if "new_token" in st.session_state:
        write_cookie(st.session_state.pop("new_token"), COOKIE_TTL)
    st.sidebar.caption(f"Вы вошли как: {ROLES[st.session_state['role']][0]}")
    if st.sidebar.button("Выйти", icon=":material/logout:"):
        st.session_state.clear()
        st.session_state["logged_out"] = True
        st.rerun()

if PASSWORD and not st.session_state.get("authed"):
    # Папка страниц называется views, а не pages: из pages Streamlit сам открывает страницы по прямой ссылке, минуя пароль
    # Те же адреса, что у страниц приложения, ведут на вход: прямая ссылка без входа показывает экран входа
    # (а не «Page not found»), а после входа открывается та страница, на которую вела ссылка
    pages = [st.Page(login, title="Вход", icon=":material/lock:", default=True)] + [
        st.Page(login, title="Вход", url_path=p) for p in ROLES["rukovoditel"][1]
    ]
    position = "hidden"
else:
    position = "sidebar"
    # Логотип в боковой панели — только после входа: на экране входа панели нет совсем
    logo = "logo-dark.svg" if st.context.theme.type == "dark" else "logo.svg"  # в тёмной теме — светлый логотип
    st.logo(str(Path(__file__).parent / logo), size="large")
    # Без паролей (локально) — все вкладки, как у руководителя
    role = st.session_state.get("role") if PASSWORD else "rukovoditel"
    st.session_state["role"], st.session_state["role_title"] = role, ROLES[role][0]
    allowed = ROLES[role][1]
    sections = {
        "Работа с пациентами": [
            ("calls", "views/calls.py", "Кому позвонить сегодня", ":material/call:"),
            ("visit", "views/visit.py", "Новый визит", ":material/edit_note:"),
            ("patient", "views/patient.py", "Карточка пациента", ":material/person:"),
            ("results", "views/results.py", "Итоги обзвона", ":material/task_alt:"),
        ],
        "Аналитика": [
            ("segments", "views/segments.py", "Сегменты", ":material/groups:"),
            ("analytics", "views/analytics.py", "Графики и выводы", ":material/monitoring:"),
            ("plan", "views/plan.py", "План обзвона", ":material/event_note:"),
        ],
        "Данные": [
            ("upload", "views/upload.py", "Перенос истории", ":material/upload_file:"),
        ],
        "Помощь": [
            ("about", "views/about.py", "Справка", ":material/help:"),
        ],
    }
    st.session_state["allowed"] = allowed  # страницы проверяют, есть ли у роли вкладка (например, кнопка «Показать в очереди»)
    own = {key: st.Page(path, title=title, icon=icon, url_path=key, default=key == allowed[0])
           for items in sections.values() for key, path, title, icon in items if key in allowed}
    pages = {section: [own[key] for key, *_ in items if key in own] for section, items in sections.items()}
    pages = {section: ps for section, ps in pages.items() if ps}
    start = own[allowed[0]]

    def not_allowed():
        st.switch_page(start)  # чужая вкладка по прямой ссылке — на первую вкладку своей роли

    # Чужие вкладки не в меню, но их адреса ведут на свою первую вкладку, а не на «Page not found»
    hidden = [st.Page(not_allowed, title="Нет доступа", url_path=key, visibility="hidden")
              for ps in sections.values() for key, *_ in ps if key not in allowed]
    if hidden:
        pages["Помощь"] = pages.get("Помощь", []) + hidden
st.navigation(pages, position=position).run()
