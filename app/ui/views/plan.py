"""Экран «План обзвона» для руководителя: сколько дней займёт очередь при заданной нагрузке администратора,
сколько ожидаемой выручки в ней и как быстро она набирается, если звонить по порядку очереди.
Очередь — из API (кэш 10 минут), допущения по времени и ставке — как в docs/ECONOMICS.md, их можно поменять."""
import math

import altair as alt
import pandas as pd
import streamlit as st

from api_client import CHANNELS, TRIGGERS, clinic_settings, header, ink, post, queue_snapshot, rub

header("План обзвона", "Сколько дней займёт очередь, сколько она может принести и почему звонить стоит по порядку.")

q = pd.DataFrame(queue_snapshot())
if q.empty:
    st.info("Очередь пуста: поводов для контакта сейчас нет.")
    st.stop()
q = q[q["last_result"].isna() | (q["last_result"] == "call_back")]  # кого уже обзвонили, в плане не считаем
if q.empty:
    st.success("Вся очередь обзвонена.")
    st.stop()
q = q.reset_index(drop=True)



# Ключ поля на экране → настройка на сервере. Все четыре — общие для клиники: кто бы ни поменял, у всех так же
FIELDS = {"plan_per_day": "calls_per_day", "plan_minutes": "admin_minutes", "plan_rate": "admin_rate", "plan_margin": "margin"}


def save(key: str):
    """Поле поменяли — сразу сохраняем на сервере: у всех сотрудников и после перезахода будет это значение."""
    r = post("/settings", json={FIELDS[key]: int(st.session_state[key])})
    st.toast("Применено для всей клиники" if r.ok else f"Не сохранилось: {r.text}")


# Каждый раз берём сохранённые значения с сервера: если их поменял другой сотрудник, увидим новые
saved = clinic_settings()
for key, field in FIELDS.items():
    st.session_state[key] = saved[field]

with st.container(border=True):
    st.markdown("**Нагрузка и стоимость** — общие для всей клиники, сохраняются сразу")
    c = st.columns(4)
    per_day = c[0].slider("Контактов в день", 10, 150, step=5, key="plan_per_day", on_change=save, args=("plan_per_day",),
                          help="Сколько пациентов администратор успевает обработать за день. "
                               "Это же число задаёт размер очереди на экране «Кому позвонить сегодня»")
    minutes = c[1].number_input("Минут на пациента", 1, 30, key="plan_minutes", on_change=save, args=("plan_minutes",),
                                help="Звонок или сообщение и отметка результата")
    rate = c[2].number_input("Ставка администратора, ₽/ч", 100, 3000, step=50, key="plan_rate", on_change=save,
                             args=("plan_rate",))
    margin = c[3].slider("Маржа, %", 10, 80, step=5, key="plan_margin", on_change=save, args=("plan_margin",),
                         help="Какая доля выручки остаётся клинике после прямых расходов")

n = len(q)
days = math.ceil(n / per_day)
value = float(q["expected_value"].sum())
cost = n * minutes / 60 * rate
profit = value * margin / 100 - cost

m = st.columns(4)
m[0].metric("Ждут контакта", f"{n}", border=True)
m[1].metric("Дней на очередь", days, border=True, help=f"{n} пациентов ÷ {per_day} в день")
m[2].metric("Выручка", rub(value), border=True,
            help="Ожидаемая выручка всей очереди: средний чек по услуге повода × вероятность записи")
m[3].metric("Чистый эффект", rub(profit), border=True,
            help=f"Маржа минус время администратора: {margin}% от ожидаемой выручки минус {rub(cost)} оплаты времени ({minutes} мин × {rate} ₽/ч на пациента)")

# Кривая: сколько ожидаемой выручки набирается, если звонить строго по очереди
q["pos"] = q.index + 1
q["cum"] = q["expected_value"].cumsum()
q["day"] = (q.index // per_day) + 1
top = max(1, round(n * 0.2))
share = q["expected_value"].head(top).sum() / value if value else 0
today = min(per_day, n)

st.subheader("Как набирается выручка по порядку очереди")
st.caption(f"Первые 20% очереди ({top} пациентов) — {share:.0%} ожидаемой выручки. "
           f"За первый день ({today} контактов) — {q['expected_value'].head(today).sum() / value:.0%}.")
area = alt.Chart(q[["pos", "cum", "day"]]).mark_area(
    line={"color": ink(), "strokeWidth": 2},
    color=alt.Gradient(gradient="linear", x1=1, x2=1, y1=1, y2=0,
                       stops=[alt.GradientStop(color="rgba(220,234,245,0.2)", offset=0),
                              alt.GradientStop(color="#A8C7E8", offset=1)]),
).encode(
    x=alt.X("pos:Q", title="Пациент в очереди по порядку"),
    y=alt.Y("cum:Q", title="Ожидаемая выручка, ₽", axis=alt.Axis(labelExpr="replace(format(datum.value / 1e6, '.1f'), '.', ',') + ' млн'")),
    tooltip=[alt.Tooltip("pos:Q", title="Позиция"), alt.Tooltip("day:Q", title="День обзвона"),
             alt.Tooltip("cum:Q", title="Накоплено, ₽", format=",.0f")],
)
rule = alt.Chart(pd.DataFrame({"x": [today]})).mark_rule(color=ink(), strokeDash=[4, 4]).encode(x="x:Q")
label = alt.Chart(pd.DataFrame({"x": [today], "t": ["конец 1-го дня"]})).mark_text(
    align="left", dx=6, dy=-6, color=ink(), fontSize=12).encode(x="x:Q", y=alt.value(14), text="t:N")
st.altair_chart(area + rule + label, use_container_width=True)

st.subheader("По поводам")
g = q.groupby("trigger").agg(patients=("patient_id", "count"), value=("expected_value", "sum"),
                             channel=("channel", lambda s: s.mode().iat[0]),
                             first_day=("day", "min")).reset_index()
g["trigger"] = g["trigger"].map(TRIGGERS).fillna(g["trigger"])
g["channel"] = g["channel"].map(CHANNELS).fillna(g["channel"])
g["share"] = g["value"] / value * 100 if value else 0
g = g.sort_values("value", ascending=False)
st.dataframe(g, hide_index=True, use_container_width=True, column_config={
    "trigger": st.column_config.TextColumn("Повод", pinned=True),
    "patients": st.column_config.NumberColumn("Пациентов"),
    "value": st.column_config.NumberColumn("Ожидаемая выручка, ₽", format="localized"),
    "share": st.column_config.ProgressColumn("Доля выручки", format="%.0f%%", min_value=0, max_value=100),
    "channel": "Основной канал",
    "first_day": st.column_config.NumberColumn("Первый звонок — день", help="В какой день обзвона дойдём до первого пациента с этим поводом"),
})

st.caption("Это оценка до пилота: вероятности записи по поводам — экспертные допущения, а часть пациентов вернулась бы "
           "и без звонка. Реальный прирост покажет пилот с контрольной группой; фактические итоги — на экране «Итоги обзвона».")
