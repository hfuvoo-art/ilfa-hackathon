import { Component, lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, NavLink, useLocation } from 'react-router-dom'
import {
  Activity, CalendarDays, ChartNoAxesCombined, CircleHelp, ClipboardCheck, ClipboardPlus, FileUp,
  LogOut, Menu, Moon, Phone, Sun, UserRound, UsersRound, X,
} from 'lucide-react'
import { api, useApi } from './api'
import { date, number } from './format'
import { Loading, Notice, Pending } from './components'
import { ParallaxBackground } from './ParallaxBackground'
import { JawTransition, useJawNavigation } from './JawTransition'
import { Login } from './Login'

function page(load, name) {
  const Screen = lazy(() => load().then(module => ({ default: module[name] })))
  Screen.preload = load
  return Screen
}

const reports = () => import('./Reports')
const workspace = () => import('./Workspace')
const Calls = page(() => import('./Calls'), 'Calls')
const Patient = page(() => import('./Patient'), 'Patient')
const Analytics = page(() => import('./Analytics'), 'Analytics')
const Results = page(reports, 'Results')
const Segments = page(reports, 'Segments')
const Plan = page(reports, 'Plan')
const About = page(workspace, 'About')
const Upload = page(workspace, 'Upload')
const Visit = page(workspace, 'Visit')

class ScreenBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (this.state.failed) return <Notice tone="error">Не удалось открыть раздел. <button className="text-button" onClick={() => window.location.reload()}>Обновить страницу</button></Notice>
    return this.props.children
  }
}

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

function Shell({ session, theme, dark, onLogout }) {
  const location = useLocation()
  const [menuFor, setMenuFor] = useState(null)
  const mobileOpen = menuFor === location.key
  const stats = useApi('/stats')
  const logout = useMutation({ mutationFn: () => api('/auth/logout', { body: {} }), onSuccess: onLogout })
  const id = location.pathname.replace(/^\/|\/$/g, '')
  const [section, entries] = SECTIONS.find(([, entries]) => entries.some(([key]) => key === id)) || []
  const Current = entries?.find(([key]) => key === id)?.[3]
  const { phase, mainRef, onSectionClick } = useJawNavigation(location.pathname)
  useLayoutEffect(() => { window.scrollTo(0, 0) }, [location.pathname])
  useEffect(() => {
    if (!mobileOpen) return
    const close = (event) => { if (event.key === 'Escape') setMenuFor(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [mobileOpen])
  if (!session.pages.includes(id) || !Current) return <Navigate to={'/' + session.pages[0]} replace />

  function openSection(event, key) {
    setMenuFor(null)
    onSectionClick(event, '/' + key, () => {
      const entry = SECTIONS.flatMap(([, links]) => links).find(([route]) => route === key)
      entry?.[3].preload().catch(() => {})
    })
  }

  return <div className="app-shell">
    <a className="skip-link" href="#main">К содержанию</a>
    {mobileOpen && <button className="nav-overlay" aria-label="Закрыть меню" onClick={() => setMenuFor(null)} />}
    <aside className={'sidebar' + (mobileOpen ? ' mobile-open' : '')} id="navigation">
      <div className="brand-row">
        <Link className="brand" to={'/' + session.pages[0]} aria-label="Ильфа, главная"
          onClick={(event) => openSection(event, session.pages[0])}><img src={dark ? '/logo-dark.svg' : '/logo.svg'} alt="Ильфа" /></Link>
        <button className="icon-button mobile-only" onClick={() => setMenuFor(null)} aria-label="Закрыть меню"><X size={20} /></button>
      </div>
      <nav aria-label="Разделы">
        {SECTIONS.map(([name, links]) => {
          const allowed = links.filter(([key]) => session.pages.includes(key))
          return allowed.length > 0 && <div className="nav-group" key={name}>
            <div className="nav-label">{name}</div>
            {allowed.map(([key, label, Icon]) => <NavLink key={key} to={'/' + key} onClick={(event) => openSection(event, key)}>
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
      <ParallaxBackground />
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
      <main id="main" className="main-content" ref={mainRef} tabIndex={-1} aria-busy={Boolean(phase)}>
        <ScreenBoundary key={id}>
          <Suspense fallback={<Loading />}><Current session={session} stats={stats} dark={dark} /></Suspense>
        </ScreenBoundary>
      </main>
    </div>
    <JawTransition phase={phase} />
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
