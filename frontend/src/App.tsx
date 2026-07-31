import { useEffect, useState } from 'react'

import { Card, Toggle } from '@/components/created/ui'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { applyTheme, currentTheme, watchSystemTheme, type Theme } from '@/lib/theme'

import { KpiContainer } from '@/features/KpiContainer'
import { TopologyContainer } from '@/features/TopologyContainer'
import { ChartsContainer } from '@/features/ChartsContainer'
import { AlertsContainer } from '@/features/AlertsContainer'
import { LogsContainer } from '@/features/LogsContainer'
import { CostContainer } from '@/features/CostContainer'
import { Toaster } from '@/components/created/ui'

/**
 * Batch 1 shell. Each region is a placeholder naming the batch that fills it —
 * the layout, tokens and primitives are real, the dashboard content is not yet.
 */
export function App() {
  const [view, setView] = useState<'dashboard' | 'logs'>('dashboard')
  const [theme, setTheme] = useState<Theme>(() => currentTheme())
  const [selectedSubstationId, setSelectedSubstationId] = useState<number | null>(null)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // Follow the OS only while the user has expressed no preference.
  useEffect(() => watchSystemTheme(setTheme), [])

  return (
    <div className="flex flex-col min-h-full">
      <header className="sticky top-0 z-10 flex gap-4 items-center justify-between h-header px-5 bg-surface-card border-b border-border">
        <div className="flex gap-3 items-baseline min-w-0">
          <span className="self-center w-2.5 h-2.5 bg-series-1 rounded-sm" aria-hidden="true" />
          <span className="text-lg font-semibold tracking-tight">GridSight</span>
          <span className="overflow-hidden text-sm text-muted-foreground text-ellipsis whitespace-nowrap max-sm:hidden">Energy &amp; Grid Monitoring</span>
        </div>

        <div className="flex shrink-0 gap-3 items-center">
          <button 
            onClick={() => setView(view === 'dashboard' ? 'logs' : 'dashboard')}
            className="text-sm font-medium px-3 py-1.5 bg-surface-sunken border border-border rounded hover:bg-surface-hover transition-colors"
          >
            {view === 'dashboard' ? 'View Event Logs' : 'Back to Dashboard'}
          </button>
          <Toggle
            pressed={theme === 'dark'}
            onChange={(dark) => setTheme(dark ? 'dark' : 'light')}
            label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <span aria-hidden="true">{theme === 'dark' ? '☾' : '☀'}</span>
          </Toggle>
        </div>
      </header>

      {view === 'dashboard' ? (
        <DashboardLayout
          kpi={<KpiContainer />}
          topology={
            <Card title="Grid topology" className="min-h-80">
              <TopologyContainer 
                selectedSubstationId={selectedSubstationId} 
                onSubstationSelect={(id) => setSelectedSubstationId(id === selectedSubstationId ? null : id)} 
              />
            </Card>
          }
          charts={
            <Card title="Live charts" className="min-h-80">
              <ChartsContainer substationId={selectedSubstationId} />
            </Card>
          }
          alerts={
            <Card title="Alerts" className="min-h-80">
              <AlertsContainer />
            </Card>
          }
          cost={
            <Card title="Cost simulator">
              <CostContainer substationId={selectedSubstationId} />
            </Card>
          }
        />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col w-full max-w-5xl mx-auto p-6 gap-4">
          <h1 className="text-2xl font-bold tracking-tight">Event Logs</h1>
          <Card className="flex-1 min-h-0">
            <LogsContainer />
          </Card>
        </div>
      )}
      <footer className="px-5 py-3 text-xs text-muted-foreground border-t border-border">
        {/* CC BY 4.0 obliges us to credit the source, so this is a licence
            requirement rather than a courtesy. See docs/LIVE_DATA_PLAN.md §9. */}
        Live grid data from{' '}
        <a href="https://energy-charts.info" target="_blank" rel="noreferrer noopener"
           className="underline hover:text-foreground">Energy-Charts</a>
        {' '}(Fraunhofer ISE), licensed{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer noopener"
           className="underline hover:text-foreground">CC BY 4.0</a>
        . Source: Bundesnetzagentur | SMARD.de
      </footer>
      <Toaster theme={theme} />
    </div>
  )
}
