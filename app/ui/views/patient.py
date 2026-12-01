import pandas as pd
import streamlit as st

from api_client import CHANNELS, GENDERS, RESULTS, TAGS, TONES, TRIGGERS, get, header, post, rub, ru_date

SOURCES = {"template": "шаблон", "llm": "нейросеть"}  # offers.generated_by по-русски

header("Карточка пациента", "Вся история пациента, его предложения и прошлые контакты на одном экране.")

q = st.text_input("Поиск по фамилии или имени", placeholder="Например: Фамилия 12")
found = get("/patients", q=q, limit=200)
current = st.session_state.get("patient_id")
# Пациент, открытый из очереди, может не попасть в первые 200 списка — добавляем его явно
if current and not q and current not in {p["patient_id"] for p in found}:
    found.insert(0, get(f"/patients/{current}")["patient"])
if not found:
    st.info("Никого не нашли.")
    st.stop()

ids = [p["patient_id"] for p in found]
labels = {p["patient_id"]: f"{p['last_name']} {p['first_name']} · {p.get('segment') or '—'}" for p in found}
idx = ids.index(current) if current in ids else 0
pid = st.selectbox("Пациент", ids, index=idx, format_func=labels.get)
st.session_state["patient_id"] = pid

card = get(f"/patients/{pid}")
p = card["patient"]

st.markdown(f":green-badge[{p.get('segment') or 'Без сегмента'}]")
m = st.columns(4)
m[0].metric("Визитов", p["n_visits"], border=True)
m[1].metric("Выручка", rub(p["revenue"]), border=True)
m[2].metric("LTV на год", rub(p.get("ltv_pred")), border=True, help="Прогноз выручки от пациента на 12 месяцев")
m[3].metric("Дней с визита", p["days_since_last"], border=True)
st.caption(f"Пол: {GENDERS.get(p['gender'], p['gender'])} · Первый визит: {ru_date(p['first_visit'])} · Последний: {ru_date(p['last_visit'])} · "
           f"Врач: {p.get('main_doctor') or '—'} · Категории: {(p.get('categories') or '—').replace(',', ', ')}")
if card["tags"]:
    # Теги из комментариев администратора — плашками: по ним подбирается тон сообщения
    st.markdown("Особенности: " + " ".join(f":blue-badge[{TAGS.get(t, t)}]" for t in card["tags"]))

st.subheader("Персональные предложения")
offers = get(f"/patients/{pid}/offers")
if not offers:
    st.caption("Повода для контакта нет.")
llm = get("/meta").get("llm")


def next_variant(offer_id: str):
    """Кнопка «Показать другой вариант»: следующий шаблон или новый текст нейросети (если подключена)."""
    key = f"variant_{offer_id}"
    if not llm:
        st.session_state[key] = st.session_state.get(key, 0) + 1
        return
    r = post(f"/patients/{pid}/offers/regenerate")
    if not r.ok:
        st.toast(r.json().get("detail", r.text))
        return
    st.session_state[key] = next((x["text"] for x in r.json() if x["offer_id"] == offer_id), "")
    st.toast("Готово")


for o in offers:
    with st.container(border=True):
        st.markdown(f"**{TRIGGERS.get(o['trigger'], o['trigger'])}** — {o['reason']}. Предложение: {o['offer']}")
        st.caption(f"Тон: {TONES.get(o['tone'], o['tone'])} · Канал: {CHANNELS.get(o['channel'], o['channel'])} · "
                   f"Ожидаемая выручка: {o['expected_value']:,.0f} ₽ · Текст: {SOURCES.get(o['generated_by'], o['generated_by'])}".replace(",", " "))
        # Без ключа нейросети кнопка перебирает шаблонные варианты; с ключом — просит новый текст у нейросети
        key = f"variant_{o['offer_id']}"
        n = st.session_state.get(key, 0)
        if llm and key in st.session_state:
            text, note = st.session_state[key], None
        elif n:
            v = get(f"/patients/{pid}/offers/{o['offer_id']}/variant", n=n)
            text = o["text"] if v["variant"] == 0 else v["text"]  # вариант 0 — исходный текст оффера
            note = f"Вариант {v['variant'] + 1} из {v['variants']}"
        else:
            text, note = o["text"], (None if llm else "Текст собран из шаблона: повод, тон и дата визита.")
        st.code(text, language=None, wrap_lines=True)
        if note:
            st.caption(note)
        st.button("Показать другой вариант", key=f"next_{o['offer_id']}", on_click=next_variant, args=(o["offer_id"],))

st.subheader("История визитов")
if any(not v["has_services"] for v in card["visits"]):
    st.caption("Визиты с пометкой «без услуг»: в выгрузке клиники у этих визитов нет услуг, поэтому сумма 0 ₽.")
for v in card["visits"]:
    title = f"{ru_date(v['visit_date'])} · {v['total_sum']:,.0f} ₽".replace(",", " ") + ("" if v["has_services"] else " · без услуг")
    with st.expander(title):
        if v["items"]:
            df = pd.DataFrame(v["items"])[["service_name", "category", "doctor", "qty", "price", "sum", "discount"]]
            df.columns = ["Услуга", "Категория", "Врач", "Кол-во", "Цена", "Сумма", "Скидка"]
            st.dataframe(df, hide_index=True, use_container_width=True)
        # Сырой комментарий не показываем: в нём бывают имена родственников. Только теги, выделенные из него
        if v.get("tags"):
            st.caption("Пометки администратора: " + ", ".join(TAGS.get(t, t) for t in v["tags"]))

if card["contacts"]:
    st.subheader("Контакты с пациентом")
    c = pd.DataFrame(card["contacts"])
    c["result"] = c["result"].map(RESULTS).fillna(c["result"])
    c["created_at"] = pd.to_datetime(c["created_at"]).dt.strftime("%d.%m.%Y %H:%M")
    st.dataframe(c[["created_at", "result", "note"]].rename(
        columns={"created_at": "Когда", "result": "Результат", "note": "Комментарий"}), hide_index=True)
