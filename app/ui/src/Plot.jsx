import { useEffect, useRef, useState } from 'react'
import { Loading, Notice } from './components'

let plotly
function loadPlotly() {
  if (!plotly) plotly = import('plotly.js-cartesian-dist-min').then((module) => module.default).catch((error) => {
    plotly = undefined
    throw error
  })
  return plotly
}

export function Plot(props) {
  const slot = useRef(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!window.IntersectionObserver) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '180px 0px' })
    observer.observe(slot.current)
    return () => observer.disconnect()
  }, [])
  return <div ref={slot} style={{ minHeight: props.layout.height }}>
    {visible && <VisiblePlot {...props} />}
  </div>
}

function VisiblePlot({ traces, layout, label, dark }) {
  const target = useRef(null)
  const chart = useRef(null)
  const [status, setStatus] = useState('loading')
  useEffect(() => {
    const element = target.current
    let active = true
    let observer
    async function draw() {
      try {
        const library = await loadPlotly()
        if (!active) return
        chart.current = library
        const foreground = dark ? '#e7eefc' : '#263956'
        const grid = dark ? '#2c405f' : '#e5edf7'
        const axes = Object.fromEntries(Object.entries(layout).filter(([key]) => /^[xy]axis/.test(key)).map(([key, axis]) =>
          [key, { gridcolor: grid, zerolinecolor: grid, automargin: true, ...axis }]))
        await library.react(element, structuredClone(traces), {
          margin: { l: 56, r: 28, t: 58, b: 56 }, ...structuredClone(layout), ...structuredClone(axes),
          width: undefined, autosize: true, separators: ', ',
          font: { color: foreground, family: 'Inter, system-ui, sans-serif', size: 12 },
          paper_bgcolor: 'transparent', plot_bgcolor: 'transparent',
        }, { displayModeBar: false, responsive: false, locale: 'ru' })
        if (!active) return
        let width = element.clientWidth
        observer = new ResizeObserver(() => {
          const next = element.clientWidth
          if (next && next !== width) {
            width = next
            library.Plots.resize(element).catch(() => {})
          }
        })
        observer.observe(element)
        setStatus('ready')
      } catch {
        if (active) setStatus('error')
      }
    }
    draw()
    return () => { active = false; observer?.disconnect() }
  }, [traces, layout, dark])
  useEffect(() => {
    const element = target.current
    return () => { if (chart.current) chart.current.purge(element) }
  }, [])
  return <>
    {status === 'loading' && <Loading>Готовим график…</Loading>}
    {status === 'error' && <Notice tone="error">Не удалось отобразить график.</Notice>}
    <div className="plot" ref={target} role="img" aria-label={label} hidden={status === 'error'} />
  </>
}
