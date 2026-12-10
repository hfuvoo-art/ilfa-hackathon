export const RESULTS = {
  booked: 'Записался',
  no_answer: 'Не дозвонились',
  call_back: 'Перезвонить',
  refused: 'Отказ',
  sent: 'Сообщение отправлено',
}
export const TONES = { care: 'Забота', calm: 'Спокойствие', reliability: 'Надёжность', light: 'Легко и коротко' }
export const TRIGGERS = {
  implant_control: 'Контроль импланта',
  hygiene_due: 'Пора на гигиену',
  hygiene_only: 'Только гигиена',
  unfinished_implant: 'Незавершённая имплантация',
  unfinished_ortho: 'Незавершённая ортодонтия',
  lost_after_first: 'Пропал после 1 визита',
  sleeping_valuable: 'Спящий ценный',
  child_checkup: 'Осмотр ребёнка',
  seasonal: 'Сезонный повод',
}
export const CHANNELS = { call: 'Звонок', sms: 'SMS', messenger: 'Мессенджер' }
export const TAGS = {
  anxious: 'тревожный',
  complex_case: 'сложный случай',
  parent: 'родитель',
  pregnant_or_nursing: 'беременность или кормление',
  price_sensitive: 'важна цена',
  thinking: 'думает',
}
export const GENDERS = { unknown: 'не указан', F: 'женский', M: 'мужской' }
const integerFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const millionsFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export const number = (value) => value == null ? '—' : integerFormat.format(value)
export const rub = (value) => value == null ? '—' : Math.abs(value) >= 1e6
  ? millionsFormat.format(value / 1e6) + ' млн ₽'
  : number(value) + ' ₽'
export const money = (value) => value == null ? '—' : number(value) + ' ₽'
export const percent = (part, total = 1) => total ? number(100 * part / total) + '%' : '—'
export const date = (value) => value ? value.slice(0, 10).split('-').reverse().join('.') : '—'
export const dateTime = (value) => value ? date(value) + ' ' + value.slice(11, 16) : '—'
export const patientName = (patient) => patient ? [patient.last_name, patient.first_name].filter(Boolean).join(' ') : '—'
export const patientLink = (id) => '/patient?id=' + encodeURIComponent(id)
export const triggerFor = (offerId) => TRIGGERS[offerId?.split('-').at(-1)]
export const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0)
