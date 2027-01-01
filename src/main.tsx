import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/app.css'
import App from './app/StocketicsApp.tsx'
import { ErrorBoundary } from './app/ErrorBoundary.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
)
