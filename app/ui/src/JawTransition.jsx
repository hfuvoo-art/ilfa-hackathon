import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './jaw-transition.css'

const DURATION = { closing: 400, closed: 300, opening: 420 }
const TIMING = {
  '--jaw-close-time': DURATION.closing + 'ms',
  '--jaw-hold-time': DURATION.closed + 'ms',
  '--jaw-open-time': DURATION.opening + 'ms',
}

export function useJawNavigation(pathname) {
  const navigate = useNavigate()
  const mainRef = useRef(null)
  const [transition, setTransition] = useState(null)

  useEffect(() => {
    if (!transition) return
    const { phase, from, to } = transition
    const interrupted = phase === 'closing' && pathname !== from
    const delay = interrupted ? 0 : phase === 'closed' && pathname !== to ? 800 : DURATION[phase]
    const timer = window.setTimeout(() => {
      if (interrupted) {
        setTransition(null)
      } else if (phase === 'closing') {
        setTransition({ ...transition, phase: 'closed' })
        navigate(to)
      } else if (phase === 'opening') {
        setTransition(null)
        mainRef.current?.focus({ preventScroll: true })
      } else {
        setTransition({ ...transition, phase: 'opening' })
      }
    }, delay)
    return () => clearTimeout(timer)
  }, [transition, pathname, navigate])

  function onSectionClick(event, to, preload) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (transition) {
      event.preventDefault()
      return
    }
    if (pathname === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    event.preventDefault()
    preload()
    setTransition({ from: pathname, to, phase: 'closing' })
  }

  return { phase: transition?.phase, mainRef, onSectionClick }
}

const TEETH = [
  { width: 1.15, height: 92, tip: 0.35 },
  { width: 0.95, height: 86, tip: 0.35 },
  { width: 0.92, height: 97, tip: 0.9 },
  { width: 1.0, height: 80, tip: 0.3 },
  { width: 1.22, height: 72, tip: 0.08 },
]

function toothRow(count, lower) {
  const side = Array.from({ length: count / 2 + Number(lower) }, (_, i) => TEETH[Math.min(i, TEETH.length - 1)])
  const teeth = [...side.slice(lower ? 1 : 0).reverse(), ...side]
  const total = teeth.reduce((sum, tooth) => sum + tooth.width, 0)
  let start = 0
  return teeth.map(({ width: weight, height, tip }) => {
    const width = weight / total * 1000
    const center = start + width / 2
    const end = start + width
    const curve = width * (0.42 - 0.3 * tip)
    const x0 = start + 3
    const x1 = end - 3
    const outline = `M${x0} 0V${height * 0.42}C${x0} ${height * 0.8} ${center - curve} ${height} ${center} ${height}C${center + curve} ${height} ${x1} ${height * 0.8} ${x1} ${height * 0.42}V0`
    start = end
    return { outline, width, height, center, end, x0 }
  })
}

function Jaw({ lower = false, count }) {
  const gradient = useId()
  const teeth = toothRow(count, lower)
  const arcs = teeth.map(({ center, end }) => `Q${center} -2 ${end} 16`).join('')
  return <div className={'ilfa-jaw ' + (lower ? 'ilfa-jaw-b' : 'ilfa-jaw-t')}>
    <div className="ilfa-gum" />
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop className="tooth-base" offset="0" /><stop className="tooth-tip" offset=".38" />
        </linearGradient>
      </defs>
      <g transform={lower ? 'matrix(1 0 0 -1 0 100)' : undefined}>
        {teeth.map(({ outline, width, height, x0 }, index) => <g className="jaw-tooth" key={index}
          style={{ '--tooth-delay': index * 9 + 'ms' }}>
          <path fill={'url(#' + gradient + ')'} d={outline + 'Z'} />
          <path className="tooth-line" d={outline} />
          <rect className="shine" x={x0 + width * 0.17} y={height * 0.2} width={width * 0.11} height={height * 0.34} rx={width * 0.055} />
        </g>)}
        <path className="gum" d={'M0 0L0 16' + arcs + 'L1000 0Z'} />
        <path className="gum-edge" d={'M0 16' + arcs} />
      </g>
    </svg>
  </div>
}

function Grip({ height }) {
  return <>
    <rect className="grip" x="19" width="22" height={height} rx="11" />
    <path className="notches" d="M19 34H41M19 46H41M19 58H41M19 70H41M19 82H41" />
  </>
}

function Tool({ type, lower, position, angle, index }) {
  return <svg className={'jaw-tool ' + type + (lower ? ' lower' : '')} viewBox="0 0 60 300"
    style={{ '--tool-x': position + '%', '--tool-angle': angle + 'deg', '--tool-delay': index * 24 + 'ms' }}>
    <g transform={lower ? 'matrix(1 0 0 -1 0 300)' : undefined}>
      {type === 'mirror' && <>
        <Grip height="190" /><path className="metal" d="M24 186L27.5 248H32.5L36 186Z" />
        <circle className="metal" cx="30" cy="270" r="28" /><circle className="mirror-face" cx="30" cy="270" r="21" />
        <path className="highlight" d="M16 266Q20 252 34 249" />
      </>}
      {type === 'probe' && <>
        <Grip height="200" /><path className="metal" d="M22 196L27 216H33L38 196Z" />
        <path className="stem" d="M30 214L30 258Q30 292 48 292Q58 290 55 277" />
      </>}
      {type === 'drill' && <>
        <path className="grip" d="M12 0H48L42 198H18Z" /><path className="notches" d="M15 150H45M16 166H44M17 182H43" />
        <path className="metal" d="M20 196H40L37 242H23Z" /><rect className="metal" x="13" y="238" width="38" height="26" rx="11" />
        <path className="stem thin" d="M36 264V293" /><circle className="metal-dark" cx="36" cy="296" r="4.5" />
        <path className="highlight" d="M19 20L18 130" />
      </>}
      {type === 'tweezers' && <>
        <path className="stem wide" d="M22 8L26 160Q28 232 30.5 294M38 8L34 160Q32 232 30.5 294" />
        <rect className="metal-dark" x="16" width="28" height="18" rx="8" /><path className="notches" d="M20 62H40M20 74H40M20 86H40" />
      </>}
      {type === 'scaler' && <>
        <Grip height="196" /><path className="metal" d="M22 192L27 214H33L38 192Z" />
        <path className="stem" d="M30 212C30 250 13 256 18 276C21 291 38 295 45 283" />
      </>}
    </g>
  </svg>
}

const TOOLS = [
  { type: 'mirror', position: 15, angle: -16 },
  { type: 'probe', position: 42, angle: 7 },
  { type: 'drill', position: 80, angle: 15 },
  { type: 'tweezers', position: 27, angle: 13, lower: true },
  { type: 'scaler', position: 63, angle: -9, lower: true },
]

export function JawTransition({ phase }) {
  if (!phase) return null
  const count = Math.max(8, Math.min(16, 2 * Math.round(window.innerWidth / 280)))
  return <div className="jaw-transition" data-phase={phase} aria-hidden="true" style={TIMING}>
    <div className="jaw-mouth" />
    <Jaw count={count} />
    <Jaw count={count} lower />
    {TOOLS.map((tool, index) => <Tool key={tool.type} {...tool} index={index} />)}
    <div className="jaw-spark first" /><div className="jaw-spark second" />
  </div>
}
