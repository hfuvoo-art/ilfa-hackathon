import { useDeferredValue, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Clock, RefreshCw, Search, TrendingUp, Wallet } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { api, useApi } from './api'
import { CHANNELS, GENDERS, RESULTS, TAGS, TONES, TRIGGERS, date, dateTime, money, patientName, rub } from './format'
import { Badge, CopyText, Field, Metrics, Notice, Page, Panel, Pending, Table } from './components'

function Offer({ offer, path, llm }) {
  const [variant, setVariant] = useState(null)
  const client = useQueryClient()
  const generate = useMutation({
    mutationFn: () => llm
      ? api(path + '/regenerate', { body: {} })
      : api(path + '/' + encodeURIComponent(offer.offer_id) + '/variant', { params: { n: (variant?.variant || 0) + 1 } }),
    onSuccess: (data) => {
      if (llm) {
        client.setQueryData([path, undefined], data)
        client.invalidateQueries({ queryKey: ['/calls'] })
      } else setVariant(data)
    },
  })
  const text = variant?.variant ? variant.text : offer.text
  return <div className="offer">
    <div className="badges"><Badge>{TRIGGERS[offer.trigger] || offer.trigger}</Badge>
      <Badge tone="neutral">{offer.generated_by === 'llm' ? 'Нейросеть' : 'Шаблон'}</Badge></div>
    <p><strong>{offer.reason}</strong></p><p>{offer.offer}</p>
    <p className="muted">{TONES[offer.tone] || offer.tone} · {CHANNELS[offer.channel] || offer.channel} · Ожидаемая выручка {money(offer.expected_value)}</p>
    <CopyText text={text} />
    <div className="inline-actions">
      <button className="button small" disabled={generate.isPending} onClick={() => generate.mutate()}>
        <RefreshCw size={15} />{generate.isPending ? 'Готовим текст…' : 'Показать другой вариант'}
      </button>
      {!llm && <small>{variant ? 'Вариант ' + (variant.variant + 1) + ' из ' + variant.variants : 'Текст собран из шаблона по поводу, тону и дате визита.'}</small>}
    </div>
    {generate.isError && <Notice tone="error">{generate.error.message}</Notice>}
  </div>
}

function PatientCard({ card, path, offers, meta }) {
  const { patient, contacts, visits, tags } = card
  return <>
    <Panel className="patient-overview">
      <div className="section-heading"><h2>{patientName(patient)}</h2><Badge>{patient.segment || 'Без сегмента'}</Badge></div>
      <p className="muted">Пол {GENDERS[patient.gender] || patient.gender} · Первый визит {date(patient.first_visit)} · Последний {date(patient.last_visit)} · Врач {patient.main_doctor || '—'}</p>
      {patient.categories && <p className="muted">Категории услуг · {patient.categories.split(',').map((value) => value.trim()).join(', ')}</p>}
      {tags.length > 0 && <div className="badges">{tags.map((tag) => <Badge key={tag} tone="neutral">{TAGS[tag] || tag}</Badge>)}</div>}
    </Panel>
    <Metrics items={[
      { label: 'Визитов', value: patient.n_visits, icon: CalendarClock, primary: true },
      { label: 'Выручка', value: rub(patient.revenue), icon: Wallet },
      { label: 'LTV на год', value: rub(patient.ltv_pred), icon: TrendingUp },
      { label: 'Дней с визита', value: patient.days_since_last ?? '—', icon: Clock },
    ]} />
    <Panel title="Персональные предложения">
      <Pending queries={[offers, meta]}>
        {offers.data?.length ? offers.data.map((offer) => <Offer key={offer.offer_id} offer={offer} path={path + '/offers'} llm={meta.data?.llm} />)
          : <p className="muted">Повода для контакта нет.</p>}
      </Pending>
    </Panel>
    <Panel title="История визитов">
      {!visits.length && <p className="muted">Визитов пока нет.</p>}
      {visits.some((visit) => !visit.has_services) && <p className="muted">В выгрузке у визитов «без услуг» нет строк услуг, их сумма 0 ₽.</p>}
      {visits.map((visit) => <details className="record" key={visit.visit_id}>
        <summary>{date(visit.visit_date)} · {money(visit.total_sum)}{visit.has_services ? '' : ' · без услуг'}</summary>
        {visit.items?.length > 0 && <Table columns={['Услуга', 'Категория', 'Врач', 'Кол-во', 'Цена', 'Сумма', 'Скидка']}
          rows={visit.items.map((item) => [item.service_name, item.category, item.doctor, item.qty, money(item.price), money(item.sum), money(item.discount)])} />}
        {visit.tags?.length > 0 && <p className="muted">Пометки администратора · {visit.tags.map((tag) => TAGS[tag] || tag).join(', ')}</p>}
      </details>)}
    </Panel>
    <Panel title="Контакты с пациентом">
      {contacts.length ? <Table columns={['Когда', 'Результат', 'Комментарий']}
        rows={contacts.map((contact) => [dateTime(contact.created_at), RESULTS[contact.result] || contact.result, contact.note || '—'])} />
        : <p className="muted">Отметок о контактах пока нет.</p>}
    </Panel>
  </>
}

export function Patient() {
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const query = useDeferredValue(search.trim())
  const patients = useApi('/patients', { q: query, limit: 200 })
  const selected = params.get('id')
  const list = patients.data || []
  const id = selected || list[0]?.patient_id
  const path = '/patients/' + encodeURIComponent(id || '')
  const card = useApi(path, undefined, { enabled: Boolean(id) })
  const offers = useApi(path + '/offers', undefined, { enabled: Boolean(id) })
  const meta = useApi('/meta')
  const outside = id && !list.some((patient) => patient.patient_id === id)
  return <Page title="Карточка пациента" description="История визитов, персональные предложения и прошлые контакты.">
    <Panel className="fields fields-2">
      <Field label="Поиск по фамилии или имени" icon={Search}><input value={search}
        onChange={(event) => { setSearch(event.target.value); setParams({}, { replace: true }) }} placeholder="Например, Фамилия 12" /></Field>
      <Field label="Пациент"><select value={id || ''} onChange={(event) => setParams({ id: event.target.value }, { replace: true })}>
        {!id && <option value="">{patients.isLoading ? 'Загружаем…' : 'Пациенты не найдены'}</option>}
        {outside && <option value={id}>{card.data ? patientName(card.data.patient) : id}</option>}
        {list.map((patient) => <option key={patient.patient_id} value={patient.patient_id}>{patientName(patient)} · {patient.segment || 'без сегмента'}</option>)}
      </select></Field>
    </Panel>
    <Pending queries={[patients, card]}>
      {card.data ? <PatientCard key={id} card={card.data} {...{ path, offers, meta }} /> : <Notice>Никого не нашли.</Notice>}
    </Pending>
  </Page>
}
