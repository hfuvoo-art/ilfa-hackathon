import { useMemo } from 'react'
import { CheckCircle2, Phone, Wallet } from 'lucide-react'
import { useApi } from './api'
import { number, percent, rub } from './format'
import { Metrics, Notice, Page, Panel, Pending } from './components'
import { Plot } from './Plot'

const DAYS = { Пн: 'понедельник', Вт: 'вторник', Ср: 'среду', Чт: 'четверг', Пт: 'пятницу', Сб: 'субботу', Вс: 'воскресенье' }
const CHARTS = ['segments', 'pareto', 'ltv', 'services', 'retention', 'transitions', 'monthly', 'weekday']
const monthName = (value, width = 'long') => /^\d{4}-\d{2}$/.test(value)
  ? new Intl.DateTimeFormat('ru-RU', { month: width, year: 'numeric', timeZone: 'UTC' }).format(new Date(value + '-01T00:00:00Z')).replace(/\sг\.$/, '')
  : value

function top(values, labels, min = false) {
  const ranked = values.map((value, index) => [value, labels[index]]).filter(([value]) => value != null)
  return ranked.sort((a, b) => min ? a[0] - b[0] : b[0] - a[0])[0] || []
}

function interpretation(key, figures, stats) {
  const data = figures[key].data
  const trace = data[0]
  if (!trace) return []
  if (key === 'segments') {
    const [count, label] = top(trace.x, trace.y)
    if (count == null) return []
    return ['Самый большой сегмент — «' + label + '», ' + number(count) + ' пациентов (' + percent(count, trace.x.reduce((a, b) => a + b, 0)) + ' базы).',
      'С этого сегмента можно начать кампанию с широким охватом.']
  }
  if (key === 'pareto') {
    const hit = data.find(({ name }) => name === 'Порог 80%')?.x[0]
    return hit == null ? [] : [percent(hit) + ' пациентов приносят 80% выручки клиники.',
      'Приоритет для этой группы — контрольные визиты и напоминания о следующих этапах лечения.']
  }
  if (key === 'ltv') {
    const sorted = data.find(({ name }) => name?.includes('Прогноз'))
    const segments = figures.segments?.data[0]
    const counts = new Map(segments?.y.map((label, index) => [label, segments.x[index]]))
    if (!sorted) return []
    const [value, label] = top(sorted.y.map((y, index) => (counts.get(sorted.x[index]) ?? 0) >= 30 ? y : null), sorted.x)
    return value == null ? ['Для сравнительного вывода нужен хотя бы один сегмент от 30 пациентов.'] :
      ['Самый высокий прогноз LTV среди крупных сегментов — «' + label + '», ' + rub(value) + ' на пациента за год.',
        'В очереди обзвона можно отдельно выбрать этот сегмент.']
  }
  if (key === 'services') {
    const [value, label] = top(trace.x, trace.y)
    return value == null ? [] : ['Больше всего выручки приносит «' + label.split(' · ')[0] + '», ' + rub(value) + '.',
      'Показанные услуги дают ' + percent(trace.x.reduce((a, b) => a + b, 0), stats.revenue) + ' выручки. Учитывайте их при планировании времени врачей и закупок.']
  }
  if (key === 'retention') {
    const index = trace.x.findIndex((label) => label.startsWith('90'))
    const values = index < 0 ? [] : trace.z.map((row) => row[index]).filter((value) => value != null)
    return [values.length ? 'За 90 дней возвращаются в среднем ' + percent(values.reduce((a, b) => a + b, 0), values.length) + ' новых пациентов.' : '',
      'Строка — месяц первого визита, столбец — дней после него, в клетке — доля вернувшихся. Пустые клетки обозначают незавершённое окно наблюдения.']
  }
  if (key === 'transitions') {
    const cells = trace.z.flatMap((row, from) => row.map((value, to) => ({ value, from: trace.y[from], to: trace.x[to] })))
    const best = cells.filter(({ value, from, to }) => value > 0 && from !== to).sort((a, b) => b.value - a.value)[0]
    return [best ? 'Самый частый переход — из «' + best.from + '» в «' + best.to + '», ' + percent(best.value) + ' случаев.' : '',
      'Строка показывает категорию предыдущего визита, столбец — следующего.']
  }
  if (key === 'monthly') {
    const revenue = data.find(({ name }) => name === 'Выручка')
    if (!revenue) return []
    const [high, highMonth] = top(revenue.y, revenue.x)
    const [low, lowMonth] = top(revenue.y, revenue.x, true)
    return high == null ? [] : ['Максимум выручки — ' + monthName(highMonth) + ' (' + rub(high) + '), минимум — ' + monthName(lowMonth) + ' (' + rub(low) + ').',
      'Чтобы заполнить расписание на слабый месяц, запланируйте контакты заранее.']
  }
  if (key === 'weekday') {
    const [high, highDay] = top(trace.y, trace.x)
    const [low, lowDay] = top(trace.y, trace.x, true)
    return high == null ? [] : ['Больше всего визитов в ' + DAYS[highDay] + ' (' + number(high) + '), меньше всего в ' + DAYS[lowDay] + ' (' + number(low) + ').',
      'Попробуйте предложить свободные слоты в день с меньшей нагрузкой.']
  }
  return []
}

function figureStyle(key, figure, dark) {
  const { data, layout } = structuredClone(figure)
  const colors = { '#175b8a': '#6395e5', '#087e79': dark ? '#a1c3f8' : '#2e5a9d', '#b96d28': '#62a9a4' }
  for (const trace of data) {
    for (const part of ['marker', 'line']) {
      if (colors[trace[part]?.color]) trace[part].color = colors[trace[part].color]
    }
    if (trace.type === 'heatmap') {
      trace.colorscale = 'Blues'
      if (key === 'retention') trace.y = trace.y.map((label) => monthName(label, 'short'))
    }
  }
  if (key === 'retention') layout.yaxis.type = 'category'
  if (key === 'services') {
    const trace = data[0]
    trace.customdata = trace.y
    const labels = trace.y.map((name) => name.split(' · ')[0])
    const short = labels.map((name) => name.length > 32 ? name.slice(0, 31).trimEnd() + '…' : name)
    trace.y = short.map((name, index) => short.indexOf(name) !== short.lastIndexOf(name) ? name.slice(0, 19) + '…' + labels[index].slice(-10) : name)
    trace.hovertemplate = '%{customdata}<br>Выручка: %{x:,.0f} ₽<extra></extra>'
  }
  layout.annotations = (layout.annotations || []).filter(({ y }) => y >= 0)
  layout.margin = { l: 56, r: 28, t: 32, b: 64 }
  layout.height = ['services', 'retention', 'transitions'].includes(key) ? 420 : 350
  layout.legend = { ...layout.legend, y: 1.12 }
  delete layout.template
  delete layout.title
  for (const [name, axis] of Object.entries(layout)) {
    if (/^[xy]axis/.test(name) && axis.title?.text?.includes('₽') && !axis.tickformat) axis.tickformat = ',.0f'
  }
  return { data, layout }
}

function ChartPanel({ chart, figures, stats, dark }) {
  const source = figures[chart]
  const figure = useMemo(() => figureStyle(chart, source, dark), [chart, source, dark])
  const [insight, tip] = interpretation(chart, figures, stats)
  const title = source.layout.title?.text
  return <Panel className="chart-panel" title={title}>
    {insight && <p className="chart-insight">{insight}</p>}
    <Plot traces={figure.data} layout={figure.layout} label={title} dark={dark} />
    {tip && <p className="muted">{tip}</p>}
  </Panel>
}

export function Analytics({ stats, dark }) {
  const charts = useApi('/charts', undefined, { staleTime: 10 * 60 * 1000 })
  const calls = useApi('/analytics/calls')
  return <Page title="Графики и выводы" description="Пациентская база, услуги, удержание и эффект обзвона.">
    <Pending queries={[calls]}>
      {calls.data?.called ? <Panel title="Эффект обзвона">
        <Metrics items={[
          { label: 'Обзвонено', value: number(calls.data.called), icon: Phone, primary: true },
          { label: 'Записались', value: number(calls.data.booked) + ' · ' + percent(calls.data.booked, calls.data.called), icon: CheckCircle2 },
          { label: 'Ожидаемая выручка записавшихся', value: rub(calls.data.expected_value), icon: Wallet },
        ]} />
        <p className="muted">По последней отметке пациента. «Перезвонить» не считается завершённым контактом. Выручка рассчитывается по предложениям тех, кто записался.</p>
      </Panel> : <Notice>Эффект обзвона появится после первых завершённых контактов.</Notice>}
    </Pending>
    <Pending queries={[stats, charts]} label="Строим графики…">
      {charts.data && Object.keys(charts.data).length && stats.data ? <div className="chart-grid">
        {CHARTS.filter((key) => charts.data[key]).map((key) => <ChartPanel key={key} chart={key} figures={charts.data} stats={stats.data} dark={dark} />)}
      </div> : <Notice>Графики появятся после подключения базы SQLite. Сейчас приложение показывает тестовые данные.</Notice>}
    </Pending>
  </Page>
}
