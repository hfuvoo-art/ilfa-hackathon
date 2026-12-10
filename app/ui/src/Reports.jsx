import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CheckCircle2, Download, Phone, TrendingUp, UsersRound, Wallet } from 'lucide-react'
import { api, latestContacts, useApi } from './api'
import { CHANNELS, RESULTS, TRIGGERS, dateTime, money, number, patientLink, patientName, percent, rub, sum, triggerFor } from './format'
import { Badge, Field, Metrics, Notice, Page, Panel, Pending, Table } from './components'
import { Link } from 'react-router-dom'
import { Plot } from './Plot'

const colors = { booked: '#305fba', no_answer: '#a6b8d1', call_back: '#6f93d3', refused: '#c4c9e3', sent: '#63a7a1' }

function Bars({ entries, render = number }) {
  const max = Math.max(1, ...entries.map(({ value }) => value))
  return <div className="bars">{entries.map(({ label, value, color, parts }) => <div className="bar-item" key={label}>
    <div><span>{label}</span><strong>{render(value)}</strong></div>
    <div className="bar-track" aria-hidden="true">{(parts || [{ value, color }]).map((part, index) =>
      <span key={index} style={{ width: 100 * part.value / max + '%', backgroundColor: part.color }} />)}</div>
  </div>)}</div>
}

function csvCell(value) {
  if (value == null) return ''
  const text = typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : String(value)
  return '"' + text.replaceAll('"', '""') + '"'
}

function exportSegment(rows, segment) {
  const keys = Object.keys(rows[0] || {})
  const csv = [keys, ...rows.map((row) => keys.map((key) => row[key]))].map((row) => row.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'segment_' + segment.replace(/[\\/:*?"<>|]/g, '_') + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function SegmentExport({ segments }) {
  const [selected, setSelected] = useState('')
  const current = segments.find(row => row.segment === selected) || segments[0]
  const segment = current.segment
  const count = Math.min(5000, current.patients)
  const download = useMutation({
    mutationFn: async selectedSegment => {
      const rows = await api('/patients', { params: { segment: selectedSegment, limit: 5000 } })
      exportSegment(rows, selectedSegment)
    },
  })
  return <Panel title="Выгрузка сегмента для рассылки">
    <div className="export-row">
      <Field label="Сегмент"><select value={segment} disabled={download.isPending} onChange={(event) => { setSelected(event.target.value); download.reset() }}>
        {segments.map(({ segment }) => <option key={segment}>{segment}</option>)}
      </select></Field>
      <button className="button primary" onClick={() => download.mutate(segment)} disabled={!count || download.isPending}>
        <Download size={17} />{download.isPending ? 'Готовим CSV…' : 'Скачать CSV'}
      </button>
      <span className="muted">Пациентов в файле · {number(count)}</span>
      {download.isError && <Notice tone="error">{download.error.message}</Notice>}
    </div>
    <p className="muted">Файл в UTF-8 открывается в Excel. В исходной выгрузке клиники телефонов нет.</p>
  </Panel>
}

export function Segments({ stats }) {
  const data = useApi('/segments')
  return <Page title="Сегменты пациентов" description="Из кого состоит база клиники и сколько приносит каждая группа.">
    <Pending queries={[stats, data]}>
      {stats.data && <Metrics items={[
        { label: 'Пациентов', value: number(stats.data.patients), icon: UsersRound, primary: true },
        { label: 'Визитов', value: number(stats.data.visits), icon: CalendarDays },
        { label: 'Выручка', value: rub(stats.data.revenue), icon: Wallet },
        { label: 'Визитов без услуг', value: number(stats.data.visits_without_services) },
      ]} />}
      {data.data?.length ? <>
        <div className="fields fields-2">
          <Panel title="Пациентов в сегменте"><Bars entries={[...data.data].sort((a, b) => b.patients - a.patients)
            .map(({ segment, patients }) => ({ label: segment, value: patients }))} /></Panel>
          <Panel title="Выручка сегмента"><Bars entries={data.data.map(({ segment, revenue }) => ({ label: segment, value: revenue }))} render={rub} /></Panel>
        </div>
        <Panel title="Сравнение сегментов">
          <Table className="pinned" columns={['Сегмент', 'Пациентов', 'Выручка', 'Средний чек', 'Прогноз LTV']}
            rows={data.data.map((row) => [row.segment, number(row.patients), money(row.revenue), money(row.avg_check), money(row.ltv_pred)])} />
        </Panel>
        <SegmentExport segments={data.data} />
      </> : <Notice>Сегменты появятся после пересчёта пациентской базы.</Notice>}
    </Pending>
  </Page>
}

function ResultSummary({ contacts, names, inQueue }) {
  const latest = latestContacts(contacts)
  const done = latest.filter(({ result }) => result !== 'call_back')
  const booked = done.filter(({ result }) => result === 'booked').length
  const counts = new Map()
  const groups = new Map()
  for (const row of latest) {
    counts.set(row.result, (counts.get(row.result) || 0) + 1)
    const trigger = triggerFor(row.offer_id) || 'Без повода'
    const group = groups.get(trigger) || {}
    group[row.result] = (group[row.result] || 0) + 1
    groups.set(trigger, group)
  }
  const general = [...counts].sort((a, b) => b[1] - a[1]).map(([key, value]) => ({ label: RESULTS[key], value, color: colors[key] }))
  const byTrigger = [...groups].map(([label, group]) => ({
    label, value: sum(Object.entries(group).map(([, value]) => ({ value })), 'value'),
    parts: Object.keys(RESULTS).filter((key) => group[key]).map((key) => ({ value: group[key], color: colors[key] })),
  })).sort((a, b) => b.value - a.value)
  return <>
    <Metrics items={[
      { label: 'Обзвонено', value: done.length + ' из ' + inQueue, icon: Phone, primary: true, note: 'Без отметки «Перезвонить»' },
      { label: 'Записались', value: booked, icon: CheckCircle2 },
      { label: 'Доля записей', value: percent(booked, done.length), icon: TrendingUp },
      { label: 'Отметок всего', value: contacts.length },
    ]} />
    <div className="fields fields-2">
      <Panel title="Чем закончились звонки"><Bars entries={general} /></Panel>
      <Panel title="Результаты по поводам"><Bars entries={byTrigger} />
        <div className="chart-legend">{Object.entries(RESULTS).map(([code, title]) => <span key={code}><i style={{ background: colors[code] }} />{title}</span>)}</div>
      </Panel>
    </div>
    <Panel title="Последние отметки">
      <Table columns={['Когда', 'Пациент', 'Повод', 'Результат', 'Комментарий']}
        rows={[...contacts].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.contact_id - a.contact_id).slice(0, 15).map((row) => [
          dateTime(row.created_at),
          <Link to={patientLink(row.patient_id)}>{names.get(row.patient_id) || row.patient_id}</Link>,
          triggerFor(row.offer_id), <Badge tone={row.result === 'booked' ? 'success' : 'neutral'}>{RESULTS[row.result]}</Badge>, row.note || '—',
        ])} />
    </Panel>
  </>
}

export function Results() {
  const meta = useApi('/meta')
  const contacts = useApi('/contacts')
  const patients = useApi('/patients', { limit: 5000 }, { enabled: Boolean(contacts.data?.length) })
  const inQueue = sum(meta.data?.queue || [], 'n')
  const names = new Map((patients.data || []).map((patient) => [patient.patient_id, patientName(patient)]))
  return <Page title="Итоги обзвона" description="Кого уже обзвонили, кто записался и какие поводы привели к записи.">
    <Pending queries={[meta, contacts, patients]}>
      {contacts.data?.length ? <ResultSummary contacts={contacts.data} {...{ names, inQueue }} /> : <>
        <Metrics items={[{ label: 'В очереди', value: number(inQueue), icon: Phone, primary: true }, { label: 'Обзвонено', value: 0, icon: CheckCircle2 }]} />
        <Notice>Отметок пока нет. Сохраните результат звонка в очереди, чтобы увидеть итоги здесь.</Notice>
      </>}
    </Pending>
  </Page>
}

const settingsFields = [
  ['calls_per_day', 'Контактов в день', 10, 150, 1],
  ['admin_minutes', 'Минут на пациента', 1, 30, 1],
  ['admin_rate', 'Ставка администратора, ₽/ч', 100, 3000, 1],
  ['margin', 'Маржа, %', 10, 80, 1],
]

function PlanChart({ queue, perDay, dark }) {
  const { traces, layout } = useMemo(() => {
    let cum = 0
    const today = Math.min(perDay, queue.length)
    const x = [0, ...queue.map((_, index) => index + 1)]
    return {
      traces: [{ x, y: [0, ...queue.map(({ expected_value }) => (cum += expected_value || 0))],
        customdata: x.map((position) => Math.ceil(position / perDay)), type: 'scatter',
        mode: 'lines', line: { color: '#477bcc', width: 2 }, fill: 'tozeroy', fillcolor: 'rgba(104, 155, 231, .25)',
        hovertemplate: 'Позиция %{x} · День %{customdata}<br>Накоплено %{y:,.0f} ₽<extra></extra>' }],
      layout: { height: 330, xaxis: { title: { text: 'Позиция пациента в очереди' } }, yaxis: { title: { text: 'Ожидаемая выручка, ₽' }, tickformat: ',.0f' },
        margin: { l: 72, r: 22, t: 28, b: 58 },
        shapes: [{ type: 'line', x0: today, x1: today, y0: 0, y1: 1, yref: 'paper', line: { color: '#6b88b0', dash: 'dash' } }],
        annotations: [{ text: 'Конец первого дня', x: today, y: 1, yref: 'paper', showarrow: false, xanchor: 'auto', yanchor: 'bottom' }] },
    }
  }, [queue, perDay])
  return <Plot traces={traces} layout={layout} label="Накопленная ожидаемая выручка по порядку очереди" dark={dark} />
}

function PlanContent({ queue, settings, dark }) {
  const client = useQueryClient()
  const [edits, setEdits] = useState({})
  const data = { ...settings, ...edits }
  const { calls_per_day: perDay, admin_minutes: minutes, admin_rate: rate, margin } = data
  const ready = settingsFields.every(([key, , min, max]) => Number.isInteger(data[key]) && data[key] >= min && data[key] <= max)
  const save = useMutation({
    mutationFn: () => api('/settings', { body: edits }),
    onSuccess: (saved) => { client.setQueryData(['/settings', undefined], saved); setEdits({}) },
  })
  const per = ready ? perDay : settings.calls_per_day
  const value = sum(queue, 'expected_value')
  const cost = queue.length * minutes / 60 * rate
  const effects = value * margin / 100 - cost
  const top = Math.max(1, Math.round(queue.length * 0.2))
  const groups = new Map()
  for (const [index, row] of queue.entries()) {
    const group = groups.get(row.trigger) || { count: 0, value: 0, channels: {}, first: Math.floor(index / per) + 1 }
    group.count++
    group.value += row.expected_value || 0
    group.channels[row.channel] = (group.channels[row.channel] || 0) + 1
    groups.set(row.trigger, group)
  }
  return <>
    <Panel title="Нагрузка и стоимость" description="Настройки общие для всей клиники. Количество контактов в день задаёт размер ежедневной очереди.">
      <form onSubmit={(event) => { event.preventDefault(); save.mutate() }}>
        <div className="fields fields-4">
          {settingsFields.map(([key, label, min, max, step]) => <Field key={key} label={label}>
            <input type="number" required min={min} max={max} step={step} value={data[key] ?? ''} disabled={save.isPending}
              onChange={(event) => { save.reset(); setEdits({ ...edits, [key]: event.target.value === '' ? '' : Number(event.target.value) }) }} />
          </Field>)}
        </div>
        <div className="inline-actions">
          <button className="button primary" disabled={!ready || !Object.keys(edits).length || save.isPending}>{save.isPending ? 'Сохраняем…' : 'Сохранить настройки'}</button>
          {save.isSuccess && <span className="muted" role="status">Применено для всей клиники</span>}
        </div>
        {save.isError && <Notice tone="error">{save.error.message}</Notice>}
      </form>
    </Panel>
    {queue.length ? <>
      <Metrics items={[
        { label: 'Ждут контакта', value: number(queue.length), icon: UsersRound, primary: true },
        { label: 'Дней на очередь', value: Math.ceil(queue.length / per), icon: CalendarDays },
        { label: 'Ожидаемая выручка', value: rub(value), icon: TrendingUp },
        { label: 'Чистый эффект', value: ready ? rub(effects) : '—', icon: Wallet, note: ready ? 'Расходы на обзвон ' + rub(cost) : undefined },
      ]} />
      <Panel title="Как набирается выручка" description={'Первые ' + top + ' пациентов (' + percent(top, queue.length) + ') дают ' + percent(sum(queue.slice(0, top), 'expected_value'), value)
        + ' ожидаемой выручки. За первый день — ' + percent(sum(queue.slice(0, per), 'expected_value'), value) + '.'}>
        <PlanChart queue={queue} perDay={per} dark={dark} />
      </Panel>
      <Panel title="По поводам">
        <Table className="pinned" columns={['Повод', 'Пациентов', 'Ожидаемая выручка', 'Доля выручки', 'Основной канал', 'Первый день обзвона']}
          rows={[...groups].sort((a, b) => b[1].value - a[1].value).map(([trigger, group]) => [
            TRIGGERS[trigger] || trigger, number(group.count), money(group.value), percent(group.value, value),
            CHANNELS[Object.entries(group.channels).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]], group.first,
          ])} />
      </Panel>
      <p className="muted">Прогноз использует экспертные оценки вероятности записи. Прирост измеряется в пилоте с контрольной группой.</p>
    </> : <Notice>В очереди нет пациентов, которые ещё ждут контакта.</Notice>}
  </>
}

export function Plan({ dark }) {
  const rows = useApi('/calls', { limit: 1000 })
  const settings = useApi('/settings')
  const queue = useMemo(() => (rows.data || []).filter((row) => !row.last_result || row.last_result === 'call_back'), [rows.data])
  return <Page title="План обзвона" description="Сколько дней займёт очередь и сколько она может принести при текущей нагрузке.">
    <Pending queries={[rows, settings]}>
      {settings.data && <PlanContent queue={queue} settings={settings.data} dark={dark} />}
    </Pending>
  </Page>
}
