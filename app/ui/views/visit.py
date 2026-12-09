"""«Новый визит»: врач вводит приём, визит сразу попадает в базу (POST /visits), сегменты и поводы пересчитываются."""
from datetime import date

import pandas as pd
import streamlit as st

from api_client import get, header, post, rub

header("Новый визит", "Врач вводит приём на сайте: визит сразу попадает в историю пациента и в очередь звонков.")

# После сохранения форма очищается (rerun без значений полей), а итог и ссылка на карточку показываются сверху
if saved := st.session_state.pop("visit_saved", None):
    st.success(f"Визит № {saved['visit_id']} сохранён, сумма {rub(saved['total_sum'])}. Можно вводить следующий.")
    st.page_link("views/patient.py", label="Открыть карточку пациента", icon=":material/person:")

n = st.session_state.get("visit_n", 0)  # номер формы: после сохранения поля с новыми ключами создаются пустыми

form = get("/visit-form")
prices = {s["name"]: s["price"] for s in form["services"]}

# Пациент: найти в базе или завести нового (поиск — как в карточке пациента)
q = st.text_input("Пациент: фамилия или имя", key=f"visit_q_{n}", placeholder="Начните вводить, например: Фамилия 12")
found = get("/patients", q=q, limit=50) if q.strip() else []
NEW = "new"
labels = {NEW: "➕ Новый пациент"} | {p["patient_id"]: f"{p['last_name']} {p['first_name']} · визитов: {p['n_visits']}" for p in found}
pid = st.selectbox("Кто пришёл", list(labels), index=1 if found else 0, format_func=labels.get)
if pid == NEW:
    c = st.columns([2, 2, 1])
    last_name = c[0].text_input("Фамилия", value=q.strip() if not found else "")
    first_name = c[1].text_input("Имя", key=f"visit_first_name_{n}")
    gender = c[2].selectbox("Пол", ["unknown", "F", "M"], format_func={"unknown": "не указан", "F": "женский", "M": "мужской"}.get)

c = st.columns(2)
visit_date = c[0].date_input("Дата визита", value=date.today(), max_value=date.today(), format="DD.MM.YYYY")
doctor = c[1].selectbox("Врач", form["doctors"])
comment = st.text_area("Жалобы и комментарий", key=f"visit_comment_{n}", placeholder="Что беспокоит, особенности пациента: «болит зуб справа», «тревожная», «кормящая мама»",
                       help="По комментарию система подбирает тон предложения: например, с тревожным пациентом — спокойнее")

# Услуги: из справочника, цена — последняя по прайсу (скидки оформляет касса, а не врач)
st.markdown("**Услуги**")
rows = st.data_editor(
    pd.DataFrame({"Услуга": pd.Series([], dtype="object"), "Кол-во": pd.Series([], dtype="int")}),  # пусто: строка добавляется кликом
    num_rows="dynamic", use_container_width=True, hide_index=True, key=f"visit_items_{n}",
    column_config={
        "Услуга": st.column_config.SelectboxColumn(options=list(prices), required=True, width="large"),
        "Кол-во": st.column_config.NumberColumn(min_value=1, max_value=100, step=1, default=1),
    },
)
# Пустое количество приходит как NaN: считаем за 1
items = [{"service": r["Услуга"], "qty": float(r["Кол-во"]) if pd.notna(r["Кол-во"]) else 1.0}
         for r in rows.to_dict("records") if isinstance(r["Услуга"], str) and r["Услуга"]]
if items:
    lines = [f"{i['service']}: {i['qty']:g} × {rub(prices[i['service']])}" for i in items]
    total = sum(prices[i["service"]] * i["qty"] for i in items)
    st.caption(" · ".join(lines) + f" — итого **{rub(total)}**")
else:
    st.caption("Можно сохранить и без услуг: например, консультация без оплаты.")

if st.button("Сохранить визит", type="primary"):
    body = {"visit_date": visit_date.isoformat(), "doctor": doctor, "comment": comment,
            "author": st.session_state.get("role_title", "Сайт"),
            "items": items}
    if pid == NEW:
        body |= {"last_name": last_name, "first_name": first_name, "gender": gender}
    else:
        body["patient_id"] = pid
    with st.spinner("Сохраняем и пересчитываем сегменты и поводы…"):
        r = post("/visits", json=body)
    if r.ok:
        st.cache_data.clear()  # списки пациентов, сегменты и графики — по новой базе
        saved = r.json()
        st.session_state["patient_id"] = saved["patient_id"]  # карточка откроется на этом пациенте
        st.session_state["visit_saved"] = saved
        st.session_state["visit_n"] = n + 1
        st.rerun()
    else:
        st.error(r.json().get("detail", r.text) if r.headers.get("content-type", "").startswith("application/json") else r.text)
