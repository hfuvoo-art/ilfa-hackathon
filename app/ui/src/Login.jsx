import { Fragment, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { api } from './api'
import { Field, Notice } from './components'
import { ParallaxBackground } from './ParallaxBackground'
import './login.css'

function Words({ text, offset = 0 }) {
  return text.split(' ').map((word, index) => <Fragment key={index}>
    {index > 0 && ' '}
    <span className="login-word"><span style={{ '--word-index': offset + index }}>{word}</span></span>
  </Fragment>)
}

function LoginHero() {
  const tooth = useRef(null)
  const body = useRef(null)
  const jump = useRef(null)
  const [burst, setBurst] = useState(0)
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

  function resetTilt() {
    tooth.current.style.removeProperty('--tilt-x')
    tooth.current.style.removeProperty('--tilt-y')
  }

  function tilt(event) {
    if (event.pointerType !== 'mouse' || reduced()) return
    const { top, left, width, height } = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - left) / width - 0.5
    const y = (event.clientY - top) / height - 0.5
    tooth.current.style.setProperty('--tilt-x', (-24 * y) + 'deg')
    tooth.current.style.setProperty('--tilt-y', (24 * x) + 'deg')
  }

  function bounce() {
    if (reduced()) return
    jump.current?.cancel()
    jump.current = body.current.animate([
      { transform: 'none', offset: 0 },
      { transform: 'translateY(8px) scale(1.12, .86)', offset: 0.18 },
      { transform: 'translateY(-34px) rotate(-10deg) scale(.94, 1.1)', offset: 0.5 },
      { transform: 'rotate(4deg) scale(1.04, .97)', offset: 0.8 },
      { transform: 'none', offset: 1 },
    ], { duration: 800, easing: 'ease-out' })
    setBurst((value) => value + 1)
  }

  return <div className="login-hero" onPointerMove={tilt} onPointerLeave={resetTilt}>
    <button type="button" className="login-tooth" aria-label="Анимировать зуб" ref={tooth} onClick={bounce}>
      <span className="login-tooth-body" ref={body}><img src="/tooth.svg" alt="" draggable="false" /></span>
      {!!burst && <span className="login-tooth-burst" key={burst} aria-hidden="true">
        <i className="login-tooth-ring" />
        {Array.from({ length: 10 }, (_, index) => {
          const angle = index * Math.PI / 5
          const radius = 90 + (index % 3) * 18
          return <i key={index} className="login-tooth-spark" style={{
            '--spark-x': Math.cos(angle) * radius + 'px',
            '--spark-y': Math.sin(angle) * radius + 'px',
          }} />
        })}
      </span>}
    </button>
    <div className="login-hero-copy">
      <b><Words text="Маркетинг, который помнит каждого пациента" /></b>
      <h1><Words text="Ильфа" offset={5} /></h1>
      <p>Кому позвонить сегодня, что предложить и как сказать — по истории визитов клиники.</p>
    </div>
  </div>
}

export function Login({ theme, onSuccess }) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const auth = useMutation({ mutationFn: () => api('/auth/login', { body: { login, password } }), onSuccess })
  const passwordLabel = showPassword ? 'Скрыть пароль' : 'Показать пароль'
  const PasswordIcon = showPassword ? EyeOff : Eye

  useEffect(() => { document.title = 'Вход — Ильфа' }, [])
  return <main className="login-shell">
    <ParallaxBackground />
    <div className="login-theme">{theme}</div>
    <div className="login-panel">
      <LoginHero />
      <form className="login-form" aria-label="Вход в сервис" onSubmit={(event) => { event.preventDefault(); auth.mutate() }}>
        <Field label="Логин"><input required autoComplete="username" placeholder="rukovoditel, marketolog или vrach"
          value={login} onChange={(event) => setLogin(event.target.value)} /></Field>
        <div className="login-password">
          <Field label="Пароль"><input required type={showPassword ? 'text' : 'password'} autoComplete="current-password"
            placeholder="Введите пароль" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
          <button type="button" className="icon-button login-password-toggle" aria-label={passwordLabel} title={passwordLabel}
            onClick={() => setShowPassword((value) => !value)}><PasswordIcon size={17} /></button>
        </div>
        <small>Внутренний сервис клиники «Ильфа». Логин и пароль выдаёт руководитель. Нет доступа? Напишите в Telegram: <a href="https://t.me/hfuvo" target="_blank" rel="noreferrer">@hfuvo</a>.</small>
        <button className="button primary login-submit" disabled={auth.isPending}>{auth.isPending ? 'Входим…' : 'Войти'}</button>
        {auth.isError && <Notice tone="error">{auth.error.message}</Notice>}
      </form>
    </div>
  </main>
}
