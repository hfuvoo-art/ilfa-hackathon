import json

import streamlit as st

from api_client import get, ink, rub, source_badge

st.title("Графики и выводы")
st.caption("Выводы аналитика по всей базе. Обновляются раз в сутки и сразу после загрузки новых визитов.")
source_badge()

# Цвета графиков аналитика → цвета темы сайта (.streamlit/config.toml). Сами графики не меняем.
THEME_COLORS = {"#175b8a": "#A8C7E8", "#087e79": "#17212D", "#b96d28": "#B7C7D6"}


def themed(fig: dict) -> dict:
    text = json.dumps(fig)
    for old, new in {**THEME_COLORS, "#087e79": ink()}.items():  # тёмная серия в тёмной теме становится светлой
        text = text.replace(old, new)
    fig = json.loads(text)
    # прозрачный фон: график лежит на стеклянной подложке из style.css
    fig["layout"]["paper_bgcolor"] = fig["layout"]["plot_bgcolor"] = "rgba(0,0,0,0)"
    # Деньги на осях по-русски: «4 000 000» вместо «4M», дробная часть через запятую
    fig["layout"]["separators"] = ", "
    for name, axis in fig["layout"].items():
        if name.startswith(("xaxis", "yaxis")) and "₽" in str(axis.get("title")) and "tickformat" not in axis:
            axis["tickformat"] = ",.0f"
    for trace in fig["data"]:
        if trace.get("type") == "heatmap":
            trace["colorscale"] = "Blues"
            # месяцы когорт приходят строками «2026-09»: Plotly сам делает из них «Sep 2026», подписываем по-русски
            if all(isinstance(m, str) and len(m) == 7 and m[4] == "-" for m in trace["y"]):
                trace["y"] = [f"{MONTHS[int(m[5:7]) - 1][:3]} {m[:4]}" for m in trace["y"]]
                fig["layout"].setdefault("yaxis", {})["type"] = "category"
    return fig


MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
MONTHS_IN = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"]
DAYS = {"Пн": "понедельник", "Вт": "вторник", "Ср": "среду", "Чт": "четверг", "Пт": "пятницу", "Сб": "субботу", "Вс": "воскресенье"}


def month(iso: str) -> str:
    return f"{MONTHS[int(iso[5:7]) - 1]} {iso[:4]}"


def insight(key: str, fig: dict, data: dict) -> str | None:
    """Главный вывод графика одной строкой с цифрой. Считается из данных самого графика."""
    d = fig["data"]
    if key == "segments":
        n, name = max(zip(d[0]["x"], d[0]["y"]))
        return f"Самый большой сегмент — «{name}»: {n} пациентов, {n / sum(d[0]['x']):.0%} базы."
    if key == "pareto":
        cut = next(t for t in d if t.get("name") == "Порог 80%")
        return f"{cut['x'][0]:.0%} пациентов приносят 80% выручки клиники."
    if key == "ltv":
        pred = next(t for t in d if "Прогноз" in (t.get("name") or ""))
        seg = data.get("segments", {}).get("data", [{}])[0]
        size = dict(zip(seg.get("y", []), seg.get("x", [])))
        # сегменты меньше 30 человек не берём: прогноз по нескольким пациентам ненадёжен
        v, name = max((v, n) for v, n in zip(pred["y"], pred["x"]) if size.get(n, 30) >= 30)
        return f"Самый высокий прогноз LTV на год среди крупных сегментов — «{name}»: {rub(v)} на пациента."
    if key == "services":
        v, name = max(zip(d[0]["x"], d[0]["y"]))
        return f"Больше всего выручки приносит услуга «{name.split(' · ')[0]}»: {rub(v)} за год."
    if key == "retention":
        z = [row[-1] for row in d[0]["z"] if row[-1] is not None]
        return f"Через 90 дней после первого визита возвращаются в среднем {sum(z) / len(z):.0%} новых пациентов."
    if key == "transitions":
        share, a, b = max((s, a, b) for a, row in zip(d[0]["y"], d[0]["z"]) for b, s in zip(d[0]["x"], row)
                          if s is not None and a != b)
        return f"Самый частый переход: после «{a}» в {share:.0%} случаев следующий визит — «{b}»."
    if key == "monthly":
        rev = next(t for t in d if t.get("name") == "Выручка")
        hi, lo = max(zip(rev["y"], rev["x"])), min(zip(rev["y"], rev["x"]))
        return f"Лучший месяц по выручке — {month(hi[1])} ({rub(hi[0])}), слабейший — {month(lo[1])} ({rub(lo[0])})."
    if key == "weekday":
        hi, lo = max(zip(d[0]["y"], d[0]["x"])), min(zip(d[0]["y"], d[0]["x"]))
        return f"Больше всего визитов в {DAYS[hi[1]]} ({hi[0]}), меньше всего в {DAYS[lo[1]]} ({lo[0]})."
    return None


# Подписи аналитика внутри рисунков («помогает выбрать…») заменяем строкой «что делать» из action().
# Оставляем только подписи, которые объясняют сам график.
KEEP_NOTES = {"retention"}


def action(key: str, fig: dict, data: dict) -> str | None:
    """Что делать с выводом графика. Цифры — только из данных графика и /stats."""
    d = fig["data"]
    if key == "segments":
        n, name = max(zip(d[0]["x"], d[0]["y"]))
        return f"Что делать: первой запускать кампанию для «{name}» — это сразу {n} пациентов."
    if key == "pareto":
        share = next(t for t in d if t.get("name") == "Порог 80%")["x"][0]
        return (f"Что делать: этих {share * STATS['patients']:,.0f} пациентов не терять — звонить им по поводам контроля "
                "и следующих этапов в первую очередь.").replace(",", "\u00a0")
    if key == "ltv":
        return "Что делать: в «Кому позвонить сегодня» выбрать этот сегмент в фильтре и обзвонить его первым."
    if key == "services":
        share = sum(d[0]["x"]) / STATS["revenue"]
        return (f"Что делать: {len(d[0]['x'])} услуг графика дают {share:.0%} выручки клиники — под них планировать "
                "время врачей и закупки, а пациентам с начатым лечением напоминать о следующем этапе.")
    if key == "retention":
        return "Что делать: новым пациентам, которые не вернулись, звонить по поводу «Пропал после 1 визита» из списка звонков."
    if key == "transitions":
        share, a, b = max((s, a, b) for a, row in zip(d[0]["y"], d[0]["z"]) for b, s in zip(d[0]["x"], row)
                          if s is not None and a != b)
        return f"Что делать: пациенту после «{a}» на этом же визите предложить записаться на «{b}»."
    if key == "monthly":
        rev = next(t for t in d if t.get("name") == "Выручка")
        i = int(min(zip(rev["y"], rev["x"]))[1][5:7]) - 1
        return f"Что делать: уже в {MONTHS_IN[i - 1]} обзвонить пациентов с поводом, чтобы заполнить расписание на {MONTHS[i]}."
    if key == "weekday":
        lo = min(zip(d[0]["y"], d[0]["x"]))
        return f"Что делать: пациентов из обзвона предлагать записать на {DAYS[lo[1]]} — в этот день визитов меньше всего ({lo[0]})."
    return None


# Пояснения под графиками, где цифры выглядят странно, но это свойство выгрузки, а не ошибка расчёта
EXTRA = {"weekday": "Так в выгрузке клиники: даты визитов сверены с исходными файлами, ошибки расчёта нет."}


def short_services(fig: dict) -> dict:
    """Длинные названия услуг не влезают слева от столбцов: режем до 35 знаков, полное название — во всплывающей подсказке.
    Если обрезанные названия совпали (услуги отличаются концом), показываем начало и конец."""
    trace = fig["data"][0]
    names = [label.split(" · ")[0] for label in trace["y"]]
    cut = [n if len(n) <= 35 else n[:34].rstrip() + "…" for n in names]
    cut = [c if cut.count(c) == 1 else n[:20].rstrip() + "…" + n[-14:].lstrip() for n, c in zip(names, cut)]
    trace["customdata"], trace["y"] = trace["y"], cut
    trace["hovertemplate"] = "%{customdata}<br>Выручка: %{x:,.0f} ₽<extra></extra>"
    return fig


def how_to_read(key: str, fig: dict) -> str | None:
    """Подсказка, как читать плотную тепловую карту, с примером из её же данных."""
    d = fig["data"][0]
    if key == "retention":
        y, z = d["y"][0], d["z"][0]
        if len(y) == 7 and y[4] == "-":  # «2025-10» → «окт 2025», как на оси
            y = f"{MONTHS[int(y[5:7]) - 1][:3]} {y[:4]}"
        value = next((v for v in reversed(z) if v is not None), None)
        if value is not None:
            return (f"Как читать: строка — месяц первого визита, столбец — сколько дней прошло, в клетке — доля "
                    f"вернувшихся. Например: из пациентов, впервые пришедших в {y}, за {d['x'][z.index(value)]} вернулись {value:.0%}.")
    if key == "transitions":
        share, a, b = max((s, a, b) for a, row in zip(d["y"], d["z"]) for b, s in zip(d["x"], row) if s is not None and a != b)
        return (f"Как читать: строка — услуга визита, столбец — услуга следующего визита. "
                f"Например: после «{a}» в {share:.0%} случаев следующий визит — «{b}».")
    return None


@st.cache_data(ttl=86400, show_spinner="Строим графики…")  # расчёт по всей базе — несколько секунд; после загрузки xls кэш сбрасывается
def charts():
    return get("/charts")


data = charts()
if not data:
    st.info("Графики строятся только по реальной базе. Сейчас приложение работает на фейковых данных.")
    st.stop()
STATS = get("/stats")

# Эффект обзвона: считается по отметкам администраторов в «Кому позвонить сегодня», без кэша — меняется после каждого звонка
st.subheader("Эффект обзвона")
FORMULA = ("Как считается: обзвонено — пациенты, у которых последняя отметка не «Перезвонить»; записались — последняя отметка "
           "«Записался»; выручка — сумма ожидаемой выручки их предложений (средний чек повода × вероятность записи), "
           "поэтому это оценка снизу.")
last = {}  # последняя отметка по каждому пациенту: идём от старых к новым, новая перезаписывает
for c in sorted(get("/contacts"), key=lambda c: c["created_at"]):
    last[c["patient_id"]] = c
called = [c for c in last.values() if c["result"] != "call_back"]
booked = [c for c in called if c["result"] == "booked"]
if not called:
    st.info("Пока нет отметок. Блок заполнится после первых звонков.")
else:
    value = 0.0
    for c in booked:
        offers = {o["offer_id"]: o for o in get(f"/patients/{c['patient_id']}/offers")}
        value += offers.get(c["offer_id"], {}).get("expected_value", 0)
    m = st.columns(3)
    m[0].metric("Обзвонено", len(called), border=True)
    m[1].metric("Записались", f"{len(booked)} · {len(booked) / len(called):.0%}", border=True)
    m[2].metric("Выручка записавшихся", rub(value), border=True, help="Ожидаемая, по предложениям, на которые пациенты записались")
st.caption(FORMULA)
st.subheader("Выводы по базе")

for key, fig in data.items():
    # Над графиком — главный вывод с цифрой. Подпись аналитика лежит внутри рисунка, наезжает на оси
    # и обрезается, поэтому показываем её обычным текстом под графиком.
    line = insight(key, fig, data)
    if line:
        st.markdown(f"**{line}**")
    notes = fig["layout"].pop("annotations", [])
    fig = themed(fig)
    if key == "services":
        fig = short_services(fig)
    st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})
    if key in KEEP_NOTES:
        for note in notes:
            st.caption(note["text"])
    todo = action(key, fig, data)
    if todo:
        st.caption(todo)
    if key in EXTRA:
        st.caption(EXTRA[key])
    tip = how_to_read(key, fig)
    if tip:
        st.caption(tip)
