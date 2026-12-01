"""Экран «Итоги обзвона»: сколько пациентов из очереди уже обзвонили, кто записался, какие поводы работают лучше.
Данные — отметки администратора (таблица contacts через GET /contacts), очередь — /meta."""
import altair as alt
import pandas as pd
import streamlit as st

from api_client import RESULTS, TRIGGERS, get, header

header("Итоги обзвона", "Сколько пациентов из очереди уже обзвонили, кто записался и какие поводы работают лучше.")

# Цвета результатов — из палитры сайта: «Записался» самый тёмный и заметный
COLORS = {"booked": "#17212D", "sent": "#A8C7E8", "call_back": "#7FA6CF", "no_answer": "#B7C7D6", "refused": "#DCEAF5"}
scale = alt.Scale(domain=list(RESULTS.values()), range=[COLORS[k] for k in RESULTS])

queue = pd.DataFrame(get("/meta")["queue"], columns=["doctor", "segment", "trigger", "n"])
in_queue = int(queue["n"].sum()) if len(queue) else 0
c = pd.DataFrame(get("/contacts"))

if c.empty:
    m = st.columns(2)
    m[0].metric("В очереди", in_queue, border=True)
    m[1].metric("Обзвонено", 0, border=True)
    st.info("Отметок пока нет. Отметьте результат звонка на экране «Кому позвонить сегодня», и здесь появятся итоги.")
    st.stop()

# Последний результат по каждому пациенту: «Перезвонить» — звонок не завершён (как на экране очереди)
c = c.sort_values("created_at")
last = c.drop_duplicates("patient_id", keep="last").copy()
last["trigger"] = last["offer_id"].fillna("").str.rsplit("-", n=1).str[-1].map(TRIGGERS).fillna("Без повода")
last["Результат"] = last["result"].map(RESULTS).fillna(last["result"])
done = last[last["result"] != "call_back"]
booked = int((last["result"] == "booked").sum())

m = st.columns(4)
m[0].metric("Обзвонено пациентов", f"{len(done)} из {in_queue}", border=True,
            help="«Перезвонить» не считается: звонок не завершён")
m[1].metric("Записались", booked, border=True)
m[2].metric("Доля записей", f"{booked / len(done):.0%}" if len(done) else "—", border=True,
            help="Записались / обзвонено")
m[3].metric("Отметок всего", len(c), border=True, help="Все отметки, включая повторные звонки одному пациенту")

c1, c2 = st.columns(2)
c1.subheader("Чем закончились звонки")
# Внутри графиков поля латиницей (label, n, trigger), подписи по-русски — в title
counts = last["Результат"].value_counts().rename_axis("label").reset_index(name="n")
c1.altair_chart(alt.Chart(counts).mark_bar(cornerRadiusEnd=6, stroke="#B7C7D6", strokeWidth=0.5).encode(
    x=alt.X("n:Q", title="Пациентов", axis=alt.Axis(tickMinStep=1)),
    y=alt.Y("label:N", sort="-x", title=None, axis=alt.Axis(labelLimit=0)),
    color=alt.Color("label:N", scale=scale, legend=None),
    tooltip=[alt.Tooltip("label:N", title="Результат"), alt.Tooltip("n:Q", title="Пациентов")],
), use_container_width=True)

c2.subheader("Результаты по поводам")
by_trigger = last.rename(columns={"Результат": "label"}).groupby(["trigger", "label"]).size().reset_index(name="n")
c2.altair_chart(alt.Chart(by_trigger).mark_bar(cornerRadiusEnd=6, stroke="#B7C7D6", strokeWidth=0.5).encode(
    x=alt.X("sum(n):Q", title="Пациентов", axis=alt.Axis(tickMinStep=1)),
    y=alt.Y("trigger:N", sort="-x", title=None, axis=alt.Axis(labelLimit=0)),
    color=alt.Color("label:N", scale=scale, legend=alt.Legend(orient="bottom", title=None, columns=3)),
    tooltip=[alt.Tooltip("trigger:N", title="Повод"), alt.Tooltip("label:N", title="Результат"),
             alt.Tooltip("n:Q", title="Пациентов")],
), use_container_width=True)

st.subheader("Последние отметки")
names = {p["patient_id"]: f"{p['last_name']} {p['first_name']}" for p in get("/patients", limit=5000)}
recent = c.sort_values("created_at", ascending=False).head(15).copy()
recent["Когда"] = pd.to_datetime(recent["created_at"]).dt.strftime("%d.%m.%Y %H:%M")
recent["Пациент"] = recent["patient_id"].map(names).fillna(recent["patient_id"])
recent["Повод"] = recent["offer_id"].fillna("").str.rsplit("-", n=1).str[-1].map(TRIGGERS).fillna("—")
recent["Результат"] = recent["result"].map(RESULTS).fillna(recent["result"])
st.dataframe(recent[["Когда", "Пациент", "Повод", "Результат", "note"]].rename(columns={"note": "Комментарий"}),
             hide_index=True, use_container_width=True)
