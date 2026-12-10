import { useDeferredValue, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, FileSpreadsheet, Phone, Plus, Trash2, UploadCloud, UsersRound, Wallet } from 'lucide-react'
import { api, useApi } from './api'
import { CHANNELS, GENDERS, RESULTS, TONES, TRIGGERS, money, number, patientLink, patientName, rub, sum } from './format'
import { ActionLink, Badge, CopyText, Field, Metrics, Notice, Page, Panel, Pending } from './components'

function today() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date())
}

function VisitForm({ catalog, session, onSaved }) {
  const [q, setQ] = useState('')
  const query = useDeferredValue(q.trim())
  const patients = useApi('/patients', { q: query, limit: 50 }, { enabled: Boolean(query) })
  const [choice, setChoice] = useState(null)
  const [name, setName] = useState({ first_name: '', last_name: '', gender: 'unknown' })
  const [items, setItems] = useState([])
  const [notes, setNotes] = useState('')
  const [visitDate, setVisitDate] = useState(today)
  const [doctor, setDoctor] = useState(catalog.doctors[0] || '')
  const prices = new Map(catalog.services.map(({ name, price }) => [name, price]))
  const found = query ? patients.data || [] : []
  const selected = choice ?? found[0]?.patient_id ?? ''
  const mutation = useMutation({
    mutationFn: () => api('/visits', { body: {
      ...(selected ? { patient_id: selected } : { ...name, last_name: name.last_name.trim(), first_name: name.first_name.trim() }),
      visit_date: visitDate, doctor, comment: notes, author: session.title,
      items: items.map(({ service, qty }) => ({ service, qty: Number(qty) })),
    } }),
    onSuccess: onSaved,
  })
  function setItem(id, patch) {
    setItems(items.map((item) => item.id === id ? { ...item, ...patch } : item))
  }
  const total = items.reduce((value, item) => value + (prices.get(item.service) || 0) * Number(item.qty), 0)
  return <form className="page-form" onSubmit={(event) => { event.preventDefault(); mutation.mutate() }}>
    <Panel title="Пациент">
      <div className="fields fields-2">
        <Field label="Поиск пациента"><input placeholder="Фамилия или имя" value={q}
          onChange={(event) => {
            setQ(event.target.value)
            setName({ ...name, last_name: event.target.value })
            setChoice(null)
          }} /></Field>
        <Field label="Кто пришёл"><select value={selected} onChange={(event) => setChoice(event.target.value)}>
          <option value="">Новый пациент</option>
          {found.map((patient) => <option key={patient.patient_id} value={patient.patient_id}>{patientName(patient)} · визитов {patient.n_visits}</option>)}
        </select></Field>
      </div>
      {query && <Pending queries={[patients]} />}
      {!selected && <div className="fields fields-3">
        <Field label="Фамилия"><input required value={name.last_name} onChange={(event) => setName({ ...name, last_name: event.target.value })} /></Field>
        <Field label="Имя"><input required value={name.first_name} onChange={(event) => setName({ ...name, first_name: event.target.value })} /></Field>
        <Field label="Пол"><select value={name.gender} onChange={(event) => setName({ ...name, gender: event.target.value })}>
          {Object.entries(GENDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></Field>
      </div>}
    </Panel>
    <Panel title="Приём">
      <div className="fields fields-2">
        <Field label="Дата визита"><input type="date" required value={visitDate} max={today()} onChange={(event) => setVisitDate(event.target.value)} /></Field>
        <Field label="Врач"><select required value={doctor} onChange={(event) => setDoctor(event.target.value)}>
          {!catalog.doctors.length && <option value="">Нет врачей в справочнике</option>}
          {catalog.doctors.map((name) => <option key={name}>{name}</option>)}
        </select></Field>
      </div>
      <Field label="Жалобы и комментарий" hint="По пометкам система выбирает тон предложения.">
        <textarea rows="3" maxLength={2000} placeholder="Что беспокоит пациента?" value={notes} onChange={(event) => setNotes(event.target.value)} />
      </Field>
    </Panel>
    <Panel title="Услуги">
      {items.map(({ id, service, qty }, index) => <div className="visit-item" key={id}>
        <Field label={'Услуга ' + (index + 1)}><select required value={service} onChange={(event) => setItem(id, { service: event.target.value })}>
          <option value="">Выберите услугу</option>
          {catalog.services.map(({ name, price }) => <option key={name} value={name}>{name} · {money(price)}</option>)}
        </select></Field>
        <Field label="Количество"><input type="number" required min="1" max="100" value={qty} onChange={(event) => setItem(id, { qty: event.target.value })} /></Field>
        <button className="icon-button" aria-label={'Удалить услугу ' + (index + 1)} type="button" onClick={() => setItems(items.filter((item) => item.id !== id))}><Trash2 size={18} /></button>
      </div>)}
      <div className="section-heading">
        <button className="button" type="button" disabled={!catalog.services.length || items.length >= 50}
          onClick={() => setItems([...items, { id: (items.at(-1)?.id ?? 0) + 1, service: '', qty: 1 }])}><Plus size={17} />Добавить услугу</button>
        <strong>Итого {money(total)}</strong>
      </div>
      {!items.length && <p className="muted">Консультацию без оплаты можно сохранить без услуг.</p>}
    </Panel>
    {mutation.isError && <Notice tone="error">{mutation.error.message}</Notice>}
    <button className="button primary form-submit" disabled={mutation.isPending || !catalog.doctors.length || patients.isLoading}>
      {mutation.isPending ? 'Сохраняем и пересчитываем…' : 'Сохранить визит'}
    </button>
  </form>
}

export function Visit({ stats, session }) {
  const catalog = useApi('/visit-form')
  const client = useQueryClient()
  const [saved, setSaved] = useState(null)
  function onSaved(visit) {
    setSaved(visit)
    client.invalidateQueries({ predicate: ({ queryKey: [path] }) => !path.startsWith('/auth/') })
    window.scrollTo(0, 0)
  }
  return <Page title="Новый визит" description="Добавьте приём в историю пациента. Сегменты и поводы обновятся после сохранения.">
    {saved && <Notice tone="success">
      <div className="inline-actions">Визит № {saved.visit_id} сохранён · {money(saved.total_sum)} <ActionLink to={patientLink(saved.patient_id)}>Открыть карточку пациента</ActionLink></div>
    </Notice>}
    <Pending queries={[catalog, stats]}>
      {stats.data?.source === 'fixtures' && <Notice>Сейчас подключены тестовые данные. Сохранение визитов доступно после подключения SQLite.</Notice>}
      {catalog.data && <VisitForm key={saved?.visit_id ?? 'initial'} {...{ session, onSaved }} catalog={catalog.data} />}
    </Pending>
  </Page>
}

export function Upload() {
  const [files, setFiles] = useState([])
  const [input, setInput] = useState(0)
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: () => {
      if (files.some((file) => !file.name.toLowerCase().endsWith('.xls'))) throw new Error('Выберите файлы в формате .xls.')
      const body = new FormData()
      files.forEach((file) => body.append('files', file))
      return api('/upload', { body })
    },
    onSuccess: () => {
      setFiles([])
      setInput(input + 1)
      client.invalidateQueries({ predicate: ({ queryKey: [path] }) => !path.startsWith('/auth/') })
    },
  })
  return <Page title="Перенос истории" description="Загрузите архив визитов из медицинской системы клиники.">
    <Panel title="Файлы визитов" description="Выберите одну или несколько выгрузок в формате .xls. В базу добавятся только новые визиты.">
      <form onSubmit={(event) => { event.preventDefault(); mutation.mutate() }}>
        <label className="dropzone">
          <UploadCloud size={28} /><strong>Выберите файлы «Визит № ….xls»</strong>
          <input key={input} aria-label="Файлы посещений в формате XLS" type="file" accept=".xls,application/vnd.ms-excel" multiple
            disabled={mutation.isPending} onChange={(event) => { mutation.reset(); setFiles(Array.from(event.target.files)) }} />
        </label>
        {files.length > 0 && <ul className="file-list">{files.map((file, index) => <li key={index}><FileSpreadsheet size={16} />{file.name}</li>)}</ul>}
        <button className="button primary" disabled={!files.length || mutation.isPending}>
          {mutation.isPending ? 'Загружаем и пересчитываем…' : 'Загрузить'}
        </button>
      </form>
    </Panel>
    {mutation.isSuccess && <Notice tone="success">Сохранено файлов · {mutation.data.saved.length}
      {mutation.data.message && <pre className="upload-log">{mutation.data.message}</pre>}
    </Notice>}
    {mutation.isError && <Notice tone="error">{mutation.error.message}</Notice>}
  </Page>
}

const EXPLANATIONS = {
  hygiene_due: 'Последняя профессиональная гигиена была больше полугода назад.',
  lost_after_first: 'Пациент пришёл один раз и больше не возвращался.',
  hygiene_only: 'Пациент ходит только на гигиену. Можно предложить диагностику.',
  unfinished_implant: 'Имплантат установлен, а коронки пока нет, или была консультация без установки.',
  unfinished_ortho: 'Идёт лечение брекетами, а плановой коррекции давно не было.',
  sleeping_valuable: 'Один из самых ценных пациентов давно не приходил.',
  child_checkup: 'Ребёнок давно не был на осмотре. Текст адресован родителю.',
  implant_control: 'Прошёл почти год после последнего этапа имплантации. Пора на контрольный осмотр.',
  seasonal: 'Напоминание перед школой или летним отпуском.',
}
const STEPS = [
  ['Откройте очередь', 'Выберите врача, повод или сегмент. Сначала позвоните тем, кто выше в списке.'],
  ['Сверьте повод', 'Откройте карточку пациента, чтобы увидеть визиты, услуги и прошлые звонки.'],
  ['Свяжитесь', 'Скопируйте готовый текст или используйте его для звонка. В карточке можно выбрать другой вариант.'],
  ['Отметьте результат', 'Выберите результат: ' + Object.values(RESULTS).join(', ') + '. Отметка появится в карточке и итогах обзвона.'],
]

export function About({ stats, session }) {
  const meta = useApi('/meta')
  const examples = useApi('/about/examples')
  const queue = meta.data?.queue || []
  const totals = new Map()
  for (const row of queue) totals.set(row.trigger, (totals.get(row.trigger) || 0) + row.n)
  const ordered = [...totals].sort((a, b) => b[1] - a[1])
  const inactive = Object.keys(EXPLANATIONS).filter((code) => !totals.has(code))
  return <Page title="Справка" description="Как работать с очередью, что означает каждый повод и как подготовлен текст для пациента.">
    <Pending queries={[stats, meta, examples]}>
      {stats.data && <Metrics items={[
        { label: 'Визитов в базе', value: number(stats.data.visits), icon: CalendarDays },
        { label: 'Пациентов', value: number(stats.data.patients), icon: UsersRound },
        { label: 'Выручка за период', value: rub(stats.data.revenue), icon: Wallet },
        { label: 'Пациентов с поводом', value: number(sum(queue, 'n')), icon: Phone },
      ]} />}
      <Panel title="Работа с очередью">
        <ol className="steps">{STEPS.map(([title, text]) => <li key={title}><strong>{title}</strong><p>{text}</p></li>)}</ol>
      </Panel>
      <section className="page-section">
        <h2>Поводы для контакта</h2>
        <p className="muted">В очереди у каждого пациента один повод с наибольшим приоритетом.</p>
        <div className="fields fields-3">
          {ordered.map(([trigger, count]) => {
            const example = examples.data?.[trigger]
            return <Panel key={trigger}>
              <div className="section-heading"><h3>{TRIGGERS[trigger] || trigger}</h3><Badge>{number(count)} чел.</Badge></div>
              <p>{EXPLANATIONS[trigger]}</p>
              {example && <details className="record"><summary>Пример · {CHANNELS[example.channel]}, тон «{TONES[example.tone]}»</summary>
                <p>{example.reason}</p><CopyText text={example.text} />
              </details>}
              {session.pages.includes('calls') && <ActionLink to={'/calls?trigger=' + encodeURIComponent(trigger)}>Показать в очереди</ActionLink>}
            </Panel>
          })}
        </div>
        {inactive.length > 0 && <p className="muted">Сейчас в очереди нет пациентов по поводам {inactive.map((code) => '«' + TRIGGERS[code] + '»').join(', ')}.</p>}
      </section>
      <div className="fields fields-2">
        <Panel title="Как подбирается тон"><ul className="plain-list">
          <li><strong>Забота.</strong> Тёплое приглашение по умолчанию.</li><li><strong>Спокойствие.</strong> Для пациента, который волнуется перед лечением.</li>
          <li><strong>Надёжность.</strong> План и сроки при сложном лечении.</li><li><strong>Легко и коротко.</strong> Для простых поводов.</li>
        </ul></Panel>
        <Panel title="Как проверяется текст"><ul className="plain-list">
          <li>В модель передаются обезличенные признаки. Имя подставляется после генерации.</li><li>Дата и лечение берутся из истории визитов.</li>
          <li>Текст до 300 символов, без рекламных обещаний и давления. Если текст не прошёл проверку, используется шаблон.</li>
        </ul></Panel>
      </div>
      <Panel title="Почему пациент выше в очереди">
        <p>Ожидаемая выручка равна среднему чеку по услуге повода, умноженному на вероятность записи. На порядок также влияют срочность повода и модель возврата за 90 дней.</p>
      </Panel>
    </Pending>
  </Page>
}
