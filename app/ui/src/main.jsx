import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { App } from './App'
import './style.css'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } })

createRoot(document.getElementById('root')).render(
  <StrictMode><MotionConfig reducedMotion="user"><QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></MotionConfig></StrictMode>,
)
