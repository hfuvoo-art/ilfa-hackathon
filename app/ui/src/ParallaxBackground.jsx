import { useLayoutEffect, useRef } from 'react'

const SHAPES = [
  { name: 'light-left', layer: 'spot', x: 20, y: 10, width: 520, speed: 0.1, mobile: true },
  { name: 'light-right', layer: 'spot', x: 70, y: 60, width: 460, speed: 0.1, mobile: true },
  { name: 'blob-blue', layer: 'far', x: -10, y: 6, width: 484, speed: 0.2, spin: 4, mobile: true },
  { name: 'blob-pale', layer: 'far', x: 76, y: 52, width: 440, speed: 0.25, spin: -3 },
  { name: 'tooth-far', layer: 'far', x: 38, y: 34, width: 132, speed: 0.3, spin: 8 },
  { name: 'ring', layer: 'mid', x: 86, y: 4, width: 150, speed: 0.6, spin: 12, mobile: true },
  { name: 'star', layer: 'mid', x: 14, y: 64, width: 70, speed: 0.7, spin: 18 },
  { name: 'tooth-mid', layer: 'mid', x: 52, y: 86, width: 70, speed: 0.55, spin: -10, mobile: true },
  { name: 'tooth', layer: 'near', x: 86, y: 68, width: 250, speed: 1.3, spin: -15, grow: 0.08, mobile: true },
  { name: 'brush', layer: 'near', x: -16, y: 30, width: 265, speed: 1.1, spin: 18, grow: 0.05, mobile: true },
  { name: 'star-near', layer: 'near', x: 71, y: 19, width: 65, speed: 1.5, spin: -20 },
]

const INERTIA = 120
const OFFSCREEN = 540

export function ParallaxBackground() {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const layer = ref.current
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
    const compact = matchMedia('(max-width: 860px)')
    let height = Math.max(1, layer.clientHeight)
    let strength = compact.matches ? 0.5 : 1
    let shapes
    let target = window.scrollY
    let current = target
    let previous
    let frame = 0

    function render(scroll) {
      const span = height + OFFSCREEN * 2
      const screens = scroll / height
      for (const { element, shape } of shapes) {
        const start = height * shape.y / 100
        const offset = start - scroll * shape.speed * strength
        const wrapped = ((offset + OFFSCREEN) % span + span) % span - OFFSCREEN
        const angle = (shape.spin || 0) * screens * strength
        const scale = 1 + (shape.grow || 0) * Math.sin(screens * strength)
        element.style.transform = 'translate3d(0,' + (wrapped - start) + 'px,0) rotate(' + angle + 'deg) scale(' + scale + ')'
      }
    }

    function tick(now) {
      const elapsed = Math.min(64, now - (previous ?? now - 16))
      const delta = target - current
      current = Math.abs(delta) < 0.3 ? target : current + delta * (1 - Math.exp(-elapsed / INERTIA))
      render(current)
      previous = current === target ? undefined : now
      frame = current === target ? 0 : requestAnimationFrame(tick)
    }

    function scroll() {
      if (reducedMotion.matches) return
      target = window.scrollY
      if (!frame) frame = requestAnimationFrame(tick)
    }

    function reset() {
      cancelAnimationFrame(frame)
      frame = 0
      previous = undefined
      height = Math.max(1, layer.clientHeight)
      shapes = SHAPES.map((shape, index) => ({ shape, element: layer.children[index] }))
        .filter(({ shape }) => !compact.matches || shape.mobile)
      strength = compact.matches ? 0.5 : 1
      current = target = reducedMotion.matches ? 0 : window.scrollY
      render(current)
    }

    reset()
    const observer = new ResizeObserver(reset)
    observer.observe(layer)
    window.addEventListener('scroll', scroll, { passive: true })
    reducedMotion.addEventListener('change', reset)
    compact.addEventListener('change', reset)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', scroll)
      reducedMotion.removeEventListener('change', reset)
      compact.removeEventListener('change', reset)
    }
  }, [])

  return <div className="parallax-background" aria-hidden="true" ref={ref}>
    {SHAPES.map(({ name, layer, x, y, width, mobile }) => {
      const classes = 'parallax-shape ' + layer + (mobile ? ' parallax-mobile' : '')
      const style = { left: x + '%', top: y + '%', '--shape-width': width + 'px' }
      return layer === 'spot'
        ? <div key={name} className={classes} style={style} />
        : <img key={name} className={classes} style={style} src={'/depth/' + name + '.svg'} alt="" draggable="false" />
    })}
  </div>
}
