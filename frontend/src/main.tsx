import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'

// Order matters. Tailwind first: its preflight and utilities live in @layer,
// so our unlayered reset/tokens/modules win any collision regardless of source
// order — but the token bridge in tailwind.css must be parsed before anything
// consumes it.
import './styles/tailwind.css'
import './styles/reset.css'
import './styles/tokens.css'
import './styles/global.css'

import { TooltipProvider } from './components/created/ui'
import { TelemetryProvider } from './features/TelemetryProvider'

const container = document.getElementById('root')
if (!container) throw new Error('#root missing from index.html')

createRoot(container).render(
  <StrictMode>
    <TooltipProvider delayDuration={200}>
      <TelemetryProvider>
        <App />
      </TelemetryProvider>
    </TooltipProvider>
  </StrictMode>,
)
