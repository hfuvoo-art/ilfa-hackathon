import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, NavLink, useLocation } from 'react-router-dom'
import {
  Activity, CalendarDays, ChartNoAxesCombined, CircleHelp, ClipboardCheck, ClipboardPlus, FileUp,
  LogOut, Menu, Moon, Phone, Sun, UserRound, UsersRound, X,
} from 'lucide-react'
import { api, useApi } from './api'
import { date, number } from './format'
import { Field, Notice, Pending } from './components'
import { Calls } from './Calls'
import { Patient } from './Patient'
import { Analytics } from './Analytics'
import { Results, Segments, Plan } from './Reports'
import { About, Upload, Visit } from './Workspace'

const SECTIONS = [
  ['Работа с пациентами', [
    ['calls', 'Кому позвонить сегодня', Phone, Calls],
    ['visit', 'Новый визит', ClipboardPlus, Visit],
    ['patient', 'Карточка пациента', UserRound, Patient],
    ['results', 'Итоги обзвона', ClipboardCheck, Results],
  ]],
  ['Аналитика', [
    ['segments', 'Сегменты', UsersRound, Segments],
    ['analytics', 'Графики и выводы', ChartNoAxesCombined, Analytics],
    ['plan', 'План обзвона', CalendarDays, Plan],
  ]],
  ['Данные', [['upload', 'Перенос истории', FileUp, Upload]]],
  ['Помощь', [['about', 'Справка', CircleHelp, About]]],
]

function ThemeButton({ dark, setDark }) {
  const label = dark ? 'Светлая тема' : 'Тёмная тема'
  const Icon = dark ? Sun : Moon
  return <button className="icon-button" type="button" onClick={() => setDark(!dark)} title={label} aria-label={label}><Icon size={18} /></button>
}

function Login({ theme, onSuccess }) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const auth = useMutation({ mutationFn: () => api('/auth/login', { body: { login, password } }), onSuccess })
  useEffect(() => { document.title = 'Вход — Ильфа' }, [])
  return <main className="login-shell">
    <div className="login-theme">{theme}</div>
    <div className="login-panel">
      <div className="login-hero"><img src="/tooth.svg" alt="" /><strong>Ильфа</strong><p>Маркетинг, который помнит каждого пациента</p></div>
      <form className="login-form" onSubmit={(event) => { event.preventDefault(); auth.mutate() }}>
        <h1>Вход в сервис</h1>
        <Field label="Логин"><input required autoComplete="username" value={login} onChange={(event) => setLogin(event.target.value)} /></Field>
        <Field label="Пароль"><input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        {auth.isError && <Notice tone="error">{auth.error.message}</Notice>}
        <button className="button primary" disabled={auth.isPending}>{auth.isPending ? 'Входим…' : 'Войти'}</button>
        <small>Логин и пароль выдаёт руководитель. Если у вас нет доступа, напишите <a href="https://t.me/hfuvo" target="_blank" rel="noreferrer">@hfuvo</a>.</small>
      </form>
    </div>
  </main>
}

function Shell({ session, theme, dark, onLogout }) {
  const location = useLocation()
  const [menuFor, setMenuFor] = useState(null)
  const mobileOpen = menuFor === location.key
  const stats = useApi('/stats')
  const logout = useMutation({ mutationFn: () => api('/auth/logout', { body: {} }), onSuccess: onLogout })
  const id = location.pathname.replace(/^\/|\/$/g, '')
  const [section, entries] = SECTIONS.find(([, entries]) => entries.some(([key]) => key === id)) || []
  const Current = entries?.find(([key]) => key === id)?.[3]
  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])
  useEffect(() => {
    if (!mobileOpen) return
    const close = (event) => { if (event.key === 'Escape') setMenuFor(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [mobileOpen])
  if (!session.pages.includes(id) || !Current) return <Navigate to={'/' + session.pages[0]} replace />

  return <div className="app-shell">
    <a className="skip-link" href="#main">К содержанию</a>
    {mobileOpen && <button className="nav-overlay" aria-label="Закрыть меню" onClick={() => setMenuFor(null)} />}
    <aside className={'sidebar' + (mobileOpen ? ' mobile-open' : '')} id="navigation">
      <div className="brand-row">
        <Link className="brand" to={'/' + session.pages[0]} aria-label="Ильфа, главная"><img src={dark ? '/logo-dark.svg' : '/logo.svg'} alt="Ильфа" /></Link>
        <button className="icon-button mobile-only" onClick={() => setMenuFor(null)} aria-label="Закрыть меню"><X size={20} /></button>
      </div>
      <nav aria-label="Разделы">
        {SECTIONS.map(([name, links]) => {
          const allowed = links.filter(([key]) => session.pages.includes(key))
          return allowed.length > 0 && <div className="nav-group" key={name}>
            <div className="nav-label">{name}</div>
            {allowed.map(([key, label, Icon]) => <NavLink key={key} to={'/' + key} onClick={() => setMenuFor(null)}>
              <Icon size={17} />{label}
            </NavLink>)}
          </div>
        })}
      </nav>
      <div className="sidebar-account">
        <div className="account-avatar"><UserRound size={18} /></div>
        <div><strong>{session.title}</strong><small>{session.required ? 'Учётная запись' : 'Локальный режим'}</small></div>
        {session.required && <button className="icon-button" title="Выйти" aria-label="Выйти" onClick={() => logout.mutate()} disabled={logout.isPending}><LogOut size={17} /></button>}
      </div>
      {logout.isError && <Notice tone="error">{logout.error.message}</Notice>}
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="top-context">
          <button className="icon-button mobile-only" aria-label="Открыть меню" aria-expanded={mobileOpen} aria-controls="navigation" onClick={() => setMenuFor(location.key)}><Menu size={21} /></button>
          <span>{section}</span>
        </div>
        <div className="top-actions">
          {stats.data && <div className={'source-indicator' + (stats.data.demo ? ' fixture' : '')}
            title={stats.data.period ? number(stats.data.patients) + ' пациентов · ' + stats.data.period.map(date).join(' — ') : undefined}>
            <Activity size={15} />{stats.data.demo ? 'Тестовые данные' : 'База клиники'}
          </div>}
          {theme}
        </div>
      </header>
      <main id="main" className="main-content"><Current key={id} session={session} stats={stats} dark={dark} /></main>
    </div>
  </div>
}

export function App() {
  const client = useQueryClient()
  const session = useApi('/auth/session', undefined, { staleTime: 0 })
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  const theme = <ThemeButton dark={dark} setDark={setDark} />
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try { localStorage.setItem('ilfa-theme', dark ? 'dark' : 'light') } catch {}
  }, [dark])
  useEffect(() => {
    const expire = () => {
      client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== '/auth/session' })
      client.setQueryData(['/auth/session', undefined], { required: true, role: null })
    }
    window.addEventListener('ilfa:session-expired', expire)
    return () => window.removeEventListener('ilfa:session-expired', expire)
  }, [client])
  function changeSession(data) {
    client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== '/auth/session' })
    client.setQueryData(['/auth/session', undefined], data)
  }
  return <Pending queries={[session]}>
    {session.data?.role
      ? <Shell session={session.data} theme={theme} dark={dark} onLogout={changeSession} />
      : <Login theme={theme} onSuccess={changeSession} />}
  </Pending>
}
