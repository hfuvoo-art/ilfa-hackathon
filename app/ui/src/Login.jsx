import { Fragment, useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { motion, useAnimate, useReducedMotion, useSpring } from 'motion/react'
import { api } from './api'
import { Field, Notice } from './components'
import { ParallaxBackground } from './ParallaxBackground'
import './login.css'

const WORD_EASE = [0.22, 1, 0.36, 1]
const TILT_SPRING = { stiffness: 220, damping: 18 }
const SPARKS = Array.from({ length: 10 }, (_, index) => {
  const angle = index * Math.PI / 5
  const radius = 90 + (index % 3) * 18
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
})

function Words({ text, offset = 0 }) {
  return text.split(' ').map((word, index) => <Fragment key={index}>
    {index > 0 && ' '}
    <span className="login-word"><motion.span initial={{ y: '110%' }} animate={{ y: 0 }}
      transition={{ duration: 0.56, delay: (offset + index) * 0.038, ease: WORD_EASE }}>{word}</motion.span></span>
  </Fragment>)
}

function LoginHero() {
  const reduced = useReducedMotion()
  const tiltX = useSpring(0, TILT_SPRING)
  const tiltY = useSpring(0, TILT_SPRING)
  const [body, animate] = useAnimate()
  const dragged = useRef(false)
  const [burst, setBurst] = useState(0)

  function tilt(event) {
    if (event.pointerType !== 'mouse' || reduced || dragged.current) return
    const { top, left, width, height } = event.currentTarget.getBoundingClientRect()
    tiltX.set(-24 * ((event.clientY - top) / height - 0.5))
    tiltY.set(24 * ((event.clientX - left) / width - 0.5))
  }

  function resetTilt() {
    tiltX.set(0)
    tiltY.set(0)
  }

  // Нажатие: зуб приседает, подпрыгивает с поворотом и приземляется; вокруг расходятся искры.
  // После перетаскивания прыжок не нужен — зуб и так возвращается на место пружиной.
  function bounce() {
    if (dragged.current) {
      dragged.current = false
      return
    }
    if (reduced) return
    animate(body.current, {
      y: [0, 8, -34, 0, 0],
      rotate: [0, 0, -10, 4, 0],
      scaleX: [1, 1.12, 0.94, 1.04, 1],
      scaleY: [1, 0.86, 1.1, 0.97, 1],
    }, { duration: 0.8, times: [0, 0.18, 0.5, 0.8, 1], ease: 'easeOut' })
    setBurst((value) => value + 1)
  }

  return <div className="login-hero" onPointerMove={tilt} onPointerLeave={resetTilt}>
    <motion.button type="button" className="login-tooth" aria-label="Анимировать зуб"
      style={{ rotateX: tiltX, rotateY: tiltY }}
      drag dragSnapToOrigin dragElastic={0.5} dragTransition={{ bounceStiffness: 260, bounceDamping: 12 }}
      onDragStart={() => { dragged.current = true; resetTilt() }} onDragEnd={resetTilt}
      whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.95 }} whileDrag={{ scale: 1.08, zIndex: 5 }}
      onTap={bounce}>
      <span className="login-tooth-body" ref={body}><img src="/tooth.svg" alt="" draggable="false" /></span>
      {!!burst && <span className="login-tooth-burst" key={burst} aria-hidden="true">
        <motion.i className="login-tooth-ring" initial={{ opacity: 0.65, scale: 0.4 }} animate={{ opacity: 0, scale: 1.5 }}
          transition={{ duration: 0.7, ease: 'easeOut' }} />
        {SPARKS.map(({ x, y }, index) => <motion.i key={index} className="login-tooth-spark"
          initial={{ x: 0, y: 0, scale: 0, opacity: 0 }} animate={{ x, y, scale: [0, 1, 0.35], opacity: [0, 1, 0] }}
          transition={{ duration: 0.7, delay: 0.12, times: [0, 0.28, 1], ease: 'easeOut' }} />)}
      </span>}
    </motion.button>
    <div className="login-hero-copy">
      <b><Words text="Маркетинг, который помнит каждого пациента" /></b>
      <h1><Words text="Ильфа" offset={5} /></h1>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 0.52, ease: 'easeOut' }}>
        Кому позвонить сегодня, что предложить и как сказать — по истории визитов клиники.</motion.p>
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
