import pandas as pd
import streamlit as st

from api_client import CHANNELS, RESULTS, TONES, TRIGGERS, calls_per_day, get, header, post, rub

header("Кому позвонить сегодня", "Пациенты с поводом для контакта: сверху те, кому стоит позвонить в первую очередь.")

# Фильтры связаны: в каждом списке только то, что есть в очереди при уже выбранных фильтрах, с числом пациентов.
queue = queue_all = pd.DataFrame(get("/meta")["queue"], columns=["doctor", "segment", "trigger", "n"])


def pick(col, label, column, data, names=None, key=None):
    counts = data.groupby(column)["n"].sum().sort_values(ascending=False)
    options = ["Все"] + list(counts.index)
    # Повод может прийти с экрана «Как это работает» (кнопка «Показать в очереди»); если его нет в списке — сброс
    if key and st.session_state.get(key, "Все") not in options:
        st.session_state.pop(key)
    choice = col.selectbox(label, options, key=key,
                           format_func=lambda v: f"Все ({data['n'].sum()})" if v == "Все"
                           else f"{(names or {}).get(v, v)} ({counts[v]})")
    return choice, (data if choice == "Все" else data[data[column] == choice])


c1, c2, c3, c4 = st.columns([2, 2, 2, 1])
doctor, queue = pick(c1, "Врач", "doctor", queue)
trigger, queue = pick(c2, "Повод", "trigger", queue, TRIGGERS, key="calls_trigger")
segment, queue = pick(c3, "Сегмент", "segment", queue)
# Сколько показать — столько, сколько администратор успевает за день: число задаётся в «Плане обзвона»
limit = c4.number_input("Звонков в день", 10, 150, calls_per_day(), disabled=True,
                        help="Задаётся на экране «План обзвона» — одно число для всей клиники")
total = get("/stats")["patients"]
st.caption(f"С поводом для контакта {int(queue_all['n'].sum()):,} пациентов из {total:,} в базе. ".replace(",", "\u00a0")
           + "Первая метка у пациента — его сегмент, вторая — повод для звонка.")

rows = get("/calls", segment=segment, trigger=trigger, doctor=doctor, limit=limit)
if not rows:
    st.info("Нет пациентов с поводом для контакта по этим фильтрам.")
    st.stop()

# Итог по списку: сколько звонков, сколько это может принести и сколько уже обзвонено
# «Перезвонить» — звонок не завершён, в «обзвонено» не считаем
done = sum(1 for r in rows if r.get("last_result") and r["last_result"] != "call_back")
m = st.columns(3)
m[0].metric("Звонков", len(rows), border=True)
m[1].metric("Ожидаемая выручка", rub(sum(r["expected_value"] for r in rows)), border=True, help="Сумма ожидаемой выручки всех звонков в списке")
m[2].metric("Обзвонено", f"{done} из {len(rows)}", border=True,
            help="Считаются «Записался», «Не дозвонились», «Отказ», «Сообщение отправлено». «Перезвонить» не считается.")
st.caption("Ожидаемая выручка звонка = средний чек пациента по услуге повода (если он её у нас не оплачивал — средний по клинике) "
           "× вероятность, что пациент запишется. "
           "Порядок: выше те, у кого больше ожидаемая выручка и срочнее повод. Одинаковых поводов подряд не больше трёх.")

# Карточек много, поэтому показываем по 10 с кнопкой «Показать ещё». При смене фильтров снова 10.
filters = (segment, trigger, doctor, limit)
if st.session_state.get("calls_filters") != filters:
    st.session_state["calls_filters"], st.session_state["calls_shown"] = filters, 10
shown = st.session_state["calls_shown"]

for place, r in enumerate(rows[:shown], 1):
    with st.container(border=True):
        left, right = st.columns([3, 2])
        with left:
            st.markdown(f"#### {r['last_name']} {r['first_name']}")
            st.markdown(f":green-badge[{r.get('segment') or 'Без сегмента'}] "
                        f":red-badge[{TRIGGERS.get(r['trigger'], r['trigger'])}]")
            st.markdown(f"**Повод:** {r['reason']}  \n**Предложение:** {r['offer']}")
            st.caption(f"№ {place} в очереди · Почему здесь: ожидаемая выручка "
                       f"≈ {rub(round(r['expected_value'], -2))}, пациент уже принёс клинике {rub(r.get('revenue'))} · "
                       f"Тон: {TONES.get(r['tone'], r['tone'])} · Канал: {CHANNELS.get(r['channel'], r['channel'])} · "
                       f"Последний визит в клинику: {r.get('days_since_last', '—')} дн. назад")
            st.code(r["text"], language=None, wrap_lines=True)  # у st.code есть кнопка «скопировать»
        with right:
            if r.get("last_result"):
                st.success(f"Последний результат: {RESULTS.get(r['last_result'], r['last_result'])}")
            note = st.text_input("Комментарий к звонку", key=f"note_{r['offer_id']}", placeholder="Необязательно")
            st.caption("Результат звонка — одним нажатием:")
            # Кнопка сразу сохраняет результат в contacts; «Записался» — главная
            b = st.columns(2)
            for i, (code, label) in enumerate(RESULTS.items()):
                if b[i % 2].button(label, key=f"res_{code}_{r['offer_id']}", use_container_width=True,
                                   type="primary" if code == "booked" else "secondary"):
                    resp = post("/contacts", json={"patient_id": r["patient_id"], "offer_id": r["offer_id"],
                                                   "result": code, "note": note})
                    st.toast(f"Сохранено: {label}" if resp.ok else f"Ошибка: {resp.text}")
                    st.rerun()
            b2 = b[len(RESULTS) % 2]
            if b2.button("Карточка пациента", key=f"card_{r['offer_id']}", use_container_width=True):
                st.session_state["patient_id"] = r["patient_id"]
                st.switch_page("views/patient.py")

if len(rows) > shown:
    st.caption(f"Показано {shown} из {len(rows)}.")
    if st.button(f"Показать ещё {min(10, len(rows) - shown)}"):
        st.session_state["calls_shown"] = shown + 10
        st.rerun()
