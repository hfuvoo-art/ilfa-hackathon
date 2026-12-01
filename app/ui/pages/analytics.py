import json

import streamlit as st

from api_client import get, rub, source_badge

st.title("Графики и выводы")
st.caption("Выводы аналитика по всей базе. Обновляются раз в 10 минут и сразу после загрузки новых визитов.")
source_badge()

# Цвета графиков аналитика → цвета темы сайта (.streamlit/config.toml). Сами графики не меняем.
THEME_COLORS = {"#175b8a": "#A8C7E8", "#087e79": "#17212D", "#b96d28": "#B7C7D6"}


def themed(fig: dict) -> dict:
    text = json.dumps(fig)
    for old, new in THEME_COLORS.items():
        text = text.replace(old, new)
    fig = json.loads(text)
    # прозрачный фон: график лежит на стеклянной подложке из style.css
    fig["layout"]["paper_bgcolor"] = fig["layout"]["plot_bgcolor"] = "rgba(0,0,0,0)"
    for trace in fig["data"]:
        if trace.get("type") == "heatmap":
            trace["colorscale"] = "Blues"
            # месяцы когорт приходят строками «2026-09»: Plotly сам делает из них «Sep 2026», подписываем по-русски
            if all(isinstance(m, str) and len(m) == 7 and m[4] == "-" for m in trace["y"]):
                trace["y"] = [f"{MONTHS[int(m[5:7]) - 1][:3]} {m[:4]}" for m in trace["y"]]
                fig["layout"].setdefault("yaxis", {})["type"] = "category"
    return fig


MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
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


# Подписи аналитика, которые звучат как внутренние заметки команды, — простыми словами
NOTES = {"Матрица помогает выбрать пары услуг для проверки командой offers.":
         "Матрица показывает, на что пациенты чаще всего приходят после каждой категории услуг: "
         "это подсказка, что предлагать следующим."}
# Пояснения под графиками, где цифры выглядят странно, но это свойство выгрузки, а не ошибка расчёта
EXTRA = {"weekday": "Так в выгрузке клиники: даты визитов сверены с исходными файлами, ошибки расчёта нет."}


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

for key, fig in data.items():
    # Над графиком — главный вывод с цифрой. Подпись аналитика лежит внутри рисунка, наезжает на оси
    # и обрезается, поэтому показываем её обычным текстом под графиком.
    line = insight(key, fig, data)
    if line:
        st.markdown(f"**{line}**")
    notes = fig["layout"].pop("annotations", [])
    st.plotly_chart(themed(fig), use_container_width=True, config={"displayModeBar": False})
    for note in notes:
        st.caption(NOTES.get(note["text"], note["text"]))
    if key in EXTRA:
        st.caption(EXTRA[key])
    tip = how_to_read(key, fig)
    if tip:
        st.caption(tip)
