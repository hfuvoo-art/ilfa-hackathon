"""Экран «Справка»: короткая инструкция для администратора и маркетолога клиники — как работать с очередью,
что означает каждый повод (с живым примером текста), как подбирается тон и почему пациент стоит выше в очереди.
Числа берём из API (/stats, /meta, очередь — кэшируются в api_client)."""
import pandas as pd
import streamlit as st

from api_client import CHANNELS, RESULTS, TONES, TRIGGERS, get, header, queue_snapshot, rub

header("Справка", "Как работать с очередью, что означает каждый повод и как написан текст для пациента.")

s = get("/stats")
queue = pd.DataFrame(get("/meta")["queue"], columns=["doctor", "segment", "trigger", "n"])
in_queue = int(queue["n"].sum()) if len(queue) else 0
by_trigger = queue.groupby("trigger")["n"].sum().to_dict() if len(queue) else {}


def num(x) -> str:
    return f"{int(x):,}".replace(",", "\u00a0")


# Лента с живыми числами базы
st.html(f"""<div class="ilfa-band">
  <div><span>Визитов в базе</span><b>{num(s['visits'])}</b></div>
  <div><span>Пациентов</span><b>{num(s['patients'])}</b></div>
  <div><span>Выручка за период</span><b>{rub(s['revenue'])}</b></div>
  <div><span>Ждут контакта</span><b>{num(in_queue)}</b></div>
</div>""")

st.subheader("Работа с очередью за 4 шага")
STEPS = [
    ("Откройте очередь", "«Кому позвонить сегодня»: сверху те, кому звонить в первую очередь. "
                         "Фильтры — по врачу, поводу и сегменту."),
    ("Прочитайте повод", "У каждого пациента повод с датой из истории визитов. «Карточка пациента» "
                         "покажет визиты, услуги и прошлые звонки."),
    ("Свяжитесь", "Текст для пациента уже готов: скопируйте его в SMS или мессенджер или используйте как опору для звонка. "
                  "Не подошёл — «Показать другой вариант» в карточке."),
    ("Отметьте результат", "Одна кнопка: " + ", ".join(f"«{v}»" for v in RESULTS.values())
                           + ". Отметка сразу видна в карточке и в «Итогах обзвона»."),
]
st.html('<div class="ilfa-steps">' + "".join(
    f'<div class="ilfa-step"><i>{i}</i><b>{title}</b><p>{text}</p></div>' for i, (title, text) in enumerate(STEPS, 1)
) + "</div>")

st.subheader("Поводы для контакта")
st.caption("Повод — событие из истории пациента с датой. Число — сколько пациентов с этим поводом сейчас в очереди "
           "(у пациента в очереди один, самый важный повод). Ниже — настоящий текст первого пациента с этим поводом.")
ABOUT = {
    "hygiene_due": "Последняя профессиональная гигиена была больше полугода назад.",
    "lost_after_first": "Пришёл один раз и больше не возвращался.",
    "hygiene_only": "Ходит только на гигиену: предлагаем бережную диагностику.",
    "unfinished_implant": "Имплантат установлен, а коронки пока нет, или была консультация без установки.",
    "unfinished_ortho": "Идёт лечение брекетами, а плановой коррекции давно не было.",
    "sleeping_valuable": "Один из самых ценных пациентов, но давно не приходил.",
    "child_checkup": "Ребёнок давно не был на осмотре: текст адресован родителю.",
    "implant_control": "Почти год после последнего этапа имплантации: пора на контрольный осмотр.",
    "seasonal": "Перед школой или летним отпуском: в сентябре не срабатывает.",
}
first = {}  # первый в очереди пациент с каждым поводом: его текст — живой пример
for r in queue_snapshot():
    first.setdefault(r["trigger"], r)


active = sorted((t for t in ABOUT if by_trigger.get(t)), key=lambda t: -by_trigger[t])
cols = st.columns(3)
for i, t in enumerate(active):
    with cols[i % 3].container(border=True):
        st.markdown(f"**{TRIGGERS.get(t, t)}** &nbsp; :blue-badge[{num(by_trigger[t])} пац.]")
        st.caption(ABOUT[t])
        ex = first.get(t)
        if ex:
            with st.expander(f"Пример: {CHANNELS.get(ex['channel'], ex['channel'])}, тон «{TONES.get(ex['tone'], ex['tone'])}»"):
                st.caption(ex["reason"])
                st.code(ex["text"], language=None, wrap_lines=True)
        if "calls" in st.session_state.get("allowed", ["calls"]) and st.button("Показать в очереди", key=f"open_{t}", use_container_width=True):
            st.session_state["calls_trigger"] = t  # фильтр «Повод» на экране очереди
            st.switch_page("views/calls.py")
idle = [TRIGGERS.get(t, t) for t in ABOUT if not by_trigger.get(t)]
if idle:
    st.caption("Сейчас без пациентов в очереди: " + ", ".join(idle) + ". Правила работают, повод появится, когда наступит его срок.")

st.subheader("Как пишется текст для пациента")
c1, c2 = st.columns(2)
with c1.container(border=True):
    st.markdown("**Тон подбирается по пометкам администратора**")
    st.markdown(
        f"- **{TONES['care']}** — по умолчанию, тёплое приглашение\n"
        f"- **{TONES['calm']}** — пациенту, который волнуется перед лечением\n"
        f"- **{TONES['reliability']}** — при сложном лечении: план и сроки\n"
        f"- **{TONES['light']}** — коротко, для простых поводов"
    )
with c2.container(border=True):
    st.markdown("**Правила, которые проверяются автоматически**")
    st.markdown(
        "- в нейросеть уходят только обезличенные данные, имя подставляется уже у нас\n"
        "- дату можно назвать, только если она есть в поводе\n"
        "- без давления и рекламы: никаких «акций», «скидок», «срочно» и гарантий\n"
        "- не упоминает лечение, которого у пациента не было\n"
        "- до 300 символов: короткое сообщение в мессенджер или SMS\n"
        "- не прошёл проверку — берётся проверенный шаблон"
    )

with st.container(border=True):
    st.markdown("**Почему пациент стоит выше в очереди**")
    st.markdown(
        "Ожидаемая выручка звонка = средний чек пациента по услуге повода (если он её у нас не оплачивал — "
        "средний по клинике) × вероятность, что он запишется. Выше те, у кого она больше и чей повод срочнее; "
        "модель возврата за 90 дней поправляет порядок, но не меняет сам повод и сумму. "
        "Одинаковых поводов подряд не больше трёх."
    )
