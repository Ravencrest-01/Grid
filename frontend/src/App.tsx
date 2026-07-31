import { useEffect, useState } from 'react'

import styles from './App.module.css'
import { Badge, Card, Toggle } from '@/components/created/ui'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { getHealth } from '@/lib/api'
import { applyTheme, currentTheme, watchSystemTheme, type Theme } from '@/lib/theme'
import { formatCount } from '@/lib/format'
import type { Health } from '@/types/api'

import { KpiContainer } from '@/features/KpiContainer'
import { TopologyContainer } from '@/features/TopologyContainer'
import { ChartsContainer } from '@/features/ChartsContainer'
import { AlertsContainer } from '@/features/AlertsContainer'
import { CostContainer } from '@/features/CostContainer'

type BackendState =
  | { kind: 'loading' }
  | { kind: 'ok'; health: Health }
  | { kind: 'down'; reason: string }

/**
 * Batch 1 shell. Each region is a placeholder naming the batch that fills it —
 * the layout, tokens and primitives are real, the dashboard content is not yet.
 */
export function App() {
  const [theme, setTheme] = useState<Theme>(() => currentTheme())
  const [backend, setBackend] = useState<BackendState>({ kind: 'loading' })
  const [selectedSubstationId, setSelectedSubstationId] = useState<number | null>(null)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // Follow the OS only while the user has expressed no preference.
  useEffect(() => watchSystemTheme(setTheme), [])

  // Proves the API client and the dev proxy end to end. Batch 2 replaces this
  // with the real telemetry connection.
  useEffect(() => {
    const controller = new AbortController()
    getHealth(controller.signal)
      .then((health) => setBackend({ kind: 'ok', health }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setBackend({
          kind: 'down',
          reason: error instanceof Error ? error.message : 'unreachable',
        })
      })
    return () => controller.abort()
  }, [])

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true" />
          <span className={styles.name}>GridSight</span>
          <span className={styles.tagline}>Energy &amp; Grid Monitoring</span>
        </div>

        <div className={styles.headerRight}>
          <BackendBadge state={backend} />
          <Toggle
            pressed={theme === 'dark'}
            onChange={(dark) => setTheme(dark ? 'dark' : 'light')}
            label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <span aria-hidden="true">{theme === 'dark' ? '☾' : '☀'}</span>
          </Toggle>
        </div>
      </header>

      <DashboardLayout
        kpi={<KpiContainer />}
        topology={
          <Card title="Grid topology" className={styles.tall}>
            <TopologyContainer 
              selectedSubstationId={selectedSubstationId} 
              onSubstationSelect={(id) => setSelectedSubstationId(id === selectedSubstationId ? null : id)} 
            />
          </Card>
        }
        charts={
          <Card title="Live charts" className={styles.tall}>
            <ChartsContainer substationId={selectedSubstationId} />
          </Card>
        }
        alerts={
          <Card title="Alerts" className={styles.tall}>
            <AlertsContainer />
          </Card>
        }
        cost={
          <Card title="Cost simulator">
            <CostContainer substationId={selectedSubstationId} />
          </Card>
        }
      />
    </div>
  )
}

function BackendBadge({ state }: { state: BackendState }) {
  if (state.kind === 'loading') return <Badge tone="offline">Connecting</Badge>
  if (state.kind === 'down') return <Badge tone="critical">Backend down</Badge>
  return (
    <Badge tone="normal">
      {formatCount(state.health.counts.devices)} devices ·{' '}
      {formatCount(state.health.counts.readings)} readings
    </Badge>
  )
}
