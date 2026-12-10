import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, CheckCircle2, ListFilter, Phone, TrendingUp } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { api, useApi } from './api'
import { CHANNELS, RESULTS, TONES, TRIGGERS, number, patientLink, patientName, rub, sum } from './format'
import { ActionLink, Badge, CopyText, Field, Metrics, Notice, Page, Pending } from './components'

const filters = [['doctor', 'Врач'], ['trigger', 'Повод', TRIGGERS], ['segment', 'Сегмент']]

function QueueFilter({ queue, name, label, labels, selections, onChange }) {
  const matching = queue.filter((row) => filters.every(([key]) => key === name || !selections[key] || row[key] === selections[key]))
  const counts = new Map()
  for (const row of matching) {
    if (row[name]) counts.set(row[name], (counts.get(row[name]) || 0) + row.n)
  }
  const selected = selections[name] || ''
  if (selected && !counts.has(selected)) counts.set(selected, 0)
  const options = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))
  return <Field label={label}><select value={selected} onChange={(event) => onChange(name, event.target.value)}>
    <option value="">Все ({number(sum(matching, 'n'))})</option>
    {options.map(([value, count]) => <option key={value} value={value}>{labels?.[value] || value} ({number(count)})</option>)}
  </select></Field>
}

function CallCard({ row, position }) {
  const [note, setNote] = useState('')
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (result) => api('/contacts', { body: { patient_id: row.patient_id, offer_id: row.offer_id, result, note } }),
    onSuccess: async () => {
      setNote('')
      await client.invalidateQueries({ predicate: ({ queryKey: [path] }) =>
        ['/calls', '/contacts', '/analytics/calls', '/patients/' + row.patient_id].includes(path) })
    },
  })
  return <article className="panel call-card" aria-label={patientName(row)}>
    <div className="call-content">
      <div className="call-person">
        <div className="queue-number" title={'Позиция в очереди ' + position}>{String(position).padStart(2, '0')}</div>
        <div>
          <h3>{patientName(row)}</h3>
          <div className="badges"><Badge>{TRIGGERS[row.trigger] || row.trigger}</Badge><Badge tone="neutral">{row.segment || 'Без сегмента'}</Badge></div>
        </div>
      </div>
      <div className="call-reason">
        <p><strong>Повод</strong> {row.reason}</p>
        <p><strong>Предложение</strong> {row.offer}</p>
      </div>
      <CopyText text={row.text} />
      <details className="call-explanation">
        <summary>Почему пациент в очереди</summary>
        <p>Ожидаемая выручка ≈ {rub(Math.round(row.expected_value / 100) * 100)} · Выручка от пациента {rub(row.revenue)} ·
          Тон «{TONES[row.tone] || row.tone}» · {CHANNELS[row.channel] || row.channel} · Последний визит {row.days_since_last ?? '—'} дн. назад</p>
      </details>
    </div>
    <form className="call-actions" onSubmit={(event) => {
      event.preventDefault()
      const result = event.nativeEvent.submitter?.value
      if (result) mutation.mutate(result)
    }}>
      <h4>Результат звонка</h4>
      {(mutation.data?.result || row.last_result) && <Badge tone="success">
        <CheckCircle2 size={14} />{mutation.data ? 'Сохранено' : 'Последний результат'} · {RESULTS[mutation.data?.result || row.last_result]}
      </Badge>}
      <Field label="Комментарий к звонку"><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Необязательно" /></Field>
      <div className="result-actions">
        {Object.entries(RESULTS).map(([code, label]) => <button key={code} value={code} type="submit"
          className={'button small' + (code === 'booked' ? ' primary' : '')} disabled={mutation.isPending}>{label}</button>)}
      </div>
      {mutation.isError && <Notice tone="error">{mutation.error.message}</Notice>}
      <ActionLink to={patientLink(row.patient_id)}>Карточка пациента</ActionLink>
    </form>
  </article>
}

function Queue({ rows }) {
  const [shown, setShown] = useState(10)
  const done = rows.filter((row) => row.last_result && row.last_result !== 'call_back').length
  if (!rows.length) return <Notice>Нет пациентов с поводом для контакта по этим фильтрам.</Notice>
  return <>
    <Metrics items={[
      { label: 'Звонков', value: number(rows.length), icon: Phone, primary: true },
      { label: 'Ожидаемая выручка', value: rub(sum(rows, 'expected_value')), icon: TrendingUp },
      { label: 'Обзвонено', value: done + ' из ' + rows.length, icon: CheckCircle2, note: 'Без отметки «Перезвонить»' },
    ]} />
    <div className="section-heading"><h2>Очередь пациентов</h2><span className="muted">По приоритету <ArrowDown size={14} /></span></div>
    <details className="formula"><summary>Как считается ожидаемая выручка</summary><p>Средний чек пациента по услуге повода (или средний по клинике) умножается на вероятность записи. Выше в очереди те, у кого больше ожидаемая выручка и срочнее повод. При наличии других поводов одинаковые карточки идут сериями до трёх.</p></details>
    {rows.slice(0, shown).map((row, index) => <CallCard key={row.offer_id} row={row} position={index + 1} />)}
    {shown < rows.length && <div className="pagination">
      <span className="muted">Показано {shown} из {rows.length}</span>
      <button className="button" onClick={() => setShown(shown + 10)}>Показать ещё {Math.min(10, rows.length - shown)}</button>
    </div>}
  </>
}

export function Calls({ stats }) {
  const [params, setParams] = useSearchParams()
  const meta = useApi('/meta')
  const settings = useApi('/settings')
  const limit = settings.data?.calls_per_day
  const selections = Object.fromEntries(filters.map(([key]) => [key, params.get(key) || '']))
  const rows = useApi('/calls', { ...selections, limit }, { enabled: limit != null })
  const queue = meta.data?.queue || []
  function changeFilter(key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  return <Page title="Кому позвонить сегодня" description="Пациенты с поводом для контакта. В начале очереди те, кому стоит позвонить в первую очередь.">
    <Pending queries={[meta, settings]}>
      <section className="panel filter-panel" aria-label="Фильтры очереди">
        <div className="filter-title"><ListFilter size={17} /><h2>Фильтры</h2>
          {Object.values(selections).some(Boolean) && <button className="text-button" onClick={() => setParams({}, { replace: true })}>Сбросить</button>}
        </div>
        <div className="fields fields-4">
          {filters.map(([name, label, labels]) => <QueueFilter key={name} {...{ queue, name, label, labels, selections }} onChange={changeFilter} />)}
          <Field label="Звонков в день"><input value={limit ?? ''} disabled title="Лимит задаётся в разделе «План обзвона»" /></Field>
        </div>
        <p className="filter-note">С поводом для контакта {number(sum(queue, 'n'))} пациентов{stats.data && ' из ' + number(stats.data.patients) + ' в базе'}.</p>
      </section>
      <Pending queries={[rows]}>
        {rows.data && <Queue rows={rows.data} key={JSON.stringify([selections, limit])} />}
      </Pending>
    </Pending>
  </Page>
}
