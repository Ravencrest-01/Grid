import type { ReactNode } from 'react'

import styles from './DashboardLayout.module.css'

export interface DashboardLayoutProps {
  kpi: ReactNode
  topology: ReactNode
  charts: ReactNode
  alerts: ReactNode
  cost: ReactNode
}

/**
 * The doc §07 operator view. Takes each region as a prop, so it composes
 * anything — it has no idea what a substation is.
 */
export function DashboardLayout({
  kpi,
  topology,
  charts,
  alerts,
  cost,
}: DashboardLayoutProps) {
  return (
    <main className={styles.grid}>
      <div className={styles.kpi}>{kpi}</div>
      <div className={styles.topology}>{topology}</div>
      <div className={styles.alerts}>{alerts}</div>
      <div className={styles.charts}>{charts}</div>
      <div className={styles.cost}>{cost}</div>
    </main>
  )
}
