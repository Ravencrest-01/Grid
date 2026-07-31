import type { ReactNode } from 'react'

import styles from './StatTile.module.css'

export interface StatTileProps {
  label: string
  /**
   * Pre-formatted by lib/format — the tile never decides precision. Accepts a
   * node so callers can pass an <AnimatedNumber> instead of a static string.
   */
  value: ReactNode
  unit?: string
  /** Secondary line: "118 / 120 online", "peak 5.9 MW". */
  detail?: ReactNode
  /** Tints the value. Omit for a neutral figure. */
  state?: 'normal' | 'warning' | 'critical'
  /** A Sparkline, wired in batch 3. */
  chart?: ReactNode
  loading?: boolean
}

/**
 * The KPI hero figure. Proportional figures on purpose — tabular numerals are
 * for columns that must align vertically, not for a standalone number.
 */
export function StatTile({
  label,
  value,
  unit,
  detail,
  state,
  chart,
  loading,
}: StatTileProps) {
  return (
    <div className={styles.tile}>
      <span className={styles.label}>{label}</span>

      {loading ? (
        <span className={styles.placeholder} aria-hidden="true" />
      ) : (
        <span className={`${styles.value} ${state ? styles[state] : ''}`}>
          {value}
          {unit && <span className={styles.unit}>{unit}</span>}
        </span>
      )}

      {detail && <span className={styles.detail}>{detail}</span>}
      {chart && <div className={styles.chart}>{chart}</div>}
    </div>
  )
}
