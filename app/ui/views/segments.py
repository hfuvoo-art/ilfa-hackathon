import altair as alt
import pandas as pd
import streamlit as st

from api_client import get, header, rub

header("Сегменты пациентов", "Из кого состоит база клиники и сколько приносит каждая группа.")

s = get("/stats")
m = st.columns(4)
m[0].metric("Пациентов", f"{s['patients']:,}".replace(",", "\u00a0"), border=True)
m[1].metric("Визитов", f"{s['visits']:,}".replace(",", "\u00a0"), border=True)
m[2].metric("Выручка", rub(s["revenue"]), border=True)
m[3].metric("Визитов без услуг", f"{s['visits_without_services']:,}".replace(",", "\u00a0"), border=True)

seg = get("/segments")
if not seg:
    st.info("Сегменты появятся, когда аналитик заполнит patients.segment.")
    st.stop()

df = pd.DataFrame(seg)
df["revenue_mln"] = (df["revenue"] / 1_000_000).round(1)


def bars(column: str, title: str):
    """Горизонтальные столбцы с подписями сегментов целиком (st.bar_chart обрезает длинные названия)."""
    return alt.Chart(df).mark_bar(color="#A8C7E8", cornerRadiusEnd=4).encode(
        x=alt.X(column, title=title),
        y=alt.Y("segment", sort="-x", title=None, axis=alt.Axis(labelLimit=0)),
        tooltip=[alt.Tooltip("segment", title="Сегмент"), alt.Tooltip(column, title=title)],
    )


c1, c2 = st.columns(2)
c1.subheader("Пациентов в сегменте")
c1.altair_chart(bars("patients", "Пациентов"), use_container_width=True)
c2.subheader("Выручка сегмента, млн ₽")
c2.altair_chart(bars("revenue_mln", "Млн ₽"), use_container_width=True)

st.html('<div class="ilfa-mobile-only" style="font-size:.85rem;opacity:.7">Таблицу можно листать вбок, название сегмента остаётся на месте.</div>')
money = {"format": "localized"}  # разделители тысяч по языку браузера
st.dataframe(df.drop(columns="revenue_mln").round(0), hide_index=True, use_container_width=True, column_config={
    "segment": st.column_config.TextColumn("Сегмент", pinned=True),
    "patients": "Пациентов",
    "revenue": st.column_config.NumberColumn("Выручка, ₽", **money),
    "avg_check": st.column_config.NumberColumn("Средний чек, ₽", **money),
    "ltv_pred": st.column_config.NumberColumn("Прогноз LTV, ₽", **money),
})

st.subheader("Выгрузка сегмента для рассылки")
choice = st.selectbox("Сегмент", df["segment"].tolist())
patients = pd.DataFrame(get("/patients", segment=choice, limit=5000))
st.caption(f"{len(patients)} пациентов")
done = f"Файл готов: {len(patients)} пациентов сегмента «{choice}»."
st.download_button("Скачать CSV", patients.to_csv(index=False).encode("utf-8-sig"),
                   file_name=f"segment_{choice}.csv", mime="text/csv", on_click=lambda: st.toast(done, icon=":material/download:"))
st.caption("CSV в кодировке UTF-8, открывается в Excel без искажения букв. Фамилии и имена в базе обезличены "
           "(«Фамилия 12»), телефонов в выгрузке клиники нет.")
