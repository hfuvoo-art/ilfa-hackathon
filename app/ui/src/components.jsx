import { cloneElement, useEffect, useId, useRef, useState } from 'react'
import { AlertCircle, ArrowUpRight, Check, CircleHelp, Clipboard, LoaderCircle } from 'lucide-react'
import { Link } from 'react-router-dom'

export function Page({ title, description, children }) {
  useEffect(() => { document.title = title + ' — Ильфа' }, [title])
  return <section className="page">
    <header className="page-heading"><h1>{title}</h1><p>{description}</p></header>
    {children}
  </section>
}

export function Notice({ children, tone = 'info' }) {
  const Icon = tone === 'success' ? Check : tone === 'error' ? AlertCircle : CircleHelp
  return <div className={'notice ' + tone} role={tone === 'error' ? 'alert' : 'status'}>
    <Icon size={18} /><div>{children}</div>
  </div>
}

export function Loading({ children = 'Загружаем…' }) {
  return <div className="loading" role="status"><LoaderCircle size={21} /> {children}</div>
}

export function Pending({ queries, label, children }) {
  const error = queries.find((query) => query.isError && !query.data)
  if (error) return <Notice tone="error">{error.error.message} <button className="text-button" onClick={() => error.refetch()}>Повторить</button></Notice>
  if (queries.some((query) => query.isLoading)) return <Loading>{label}</Loading>
  return children
}

export function Panel({ title, description, className = '', children }) {
  return <section className={'panel ' + className}>
    {title && <h2>{title}</h2>}
    {description && <p className="muted">{description}</p>}
    {children}
  </section>
}

export function Metrics({ items }) {
  return <div className={'metrics metrics-' + items.length}>{items.map(({ label, value, icon: Icon, note, primary }) =>
    <div key={label} className={'metric' + (primary ? ' metric-primary' : '')}>
      <div className="metric-label">{Icon && <Icon size={17} />}{label}</div>
      <strong>{value}</strong>{note && <small>{note}</small>}
    </div>)}</div>
}

export function Field({ label, children, hint, icon: Icon }) {
  const id = useId()
  const control = cloneElement(children, { id, 'aria-describedby': hint ? id + '-hint' : undefined })
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {Icon ? <div className="input-icon"><Icon size={17} />{control}</div> : control}
    {hint && <small id={id + '-hint'}>{hint}</small>}
  </div>
}

export function Badge({ children, tone = 'blue' }) {
  return <span className={'badge ' + tone}>{children}</span>
}

export function CopyText({ text }) {
  const [state, setState] = useState('')
  const paragraph = useRef(null)
  useEffect(() => {
    if (!state) return
    const timer = setTimeout(() => setState(''), 2200)
    return () => clearTimeout(timer)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      const range = document.createRange()
      range.selectNodeContents(paragraph.current)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      setState('selected')
    }
  }
  const Icon = state === 'copied' ? Check : Clipboard
  return <div className="copy-box">
    <p ref={paragraph}>{text}</p>
    <button className="button small" onClick={copy} type="button"><Icon size={15} />
      {state === 'copied' ? 'Скопировано' : state === 'selected' ? 'Текст выделен' : 'Скопировать'}
    </button>
  </div>
}

export function ActionLink({ to, children }) {
  return <Link className="button" to={to}>{children}<ArrowUpRight size={15} /></Link>
}

export function Table({ columns, rows, className = '' }) {
  return <div className={'table-wrap ' + className}><table>
    <thead><tr>{columns.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, key) => <td key={key}>{cell ?? '—'}</td>)}</tr>)}</tbody>
  </table></div>
}
