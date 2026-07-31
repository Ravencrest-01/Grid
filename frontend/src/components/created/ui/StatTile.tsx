import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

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

const stateStyles = {
  normal: 'text-status-normal',
  warning: 'text-status-warning',
  critical: 'text-status-critical',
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
    <div className="flex flex-col gap-1 min-w-0">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{label}</span>

      {loading ? (
        <span 
          className="bg-surface-sunken rounded-sm" 
          style={{ width: '60%', height: 'var(--gs-text-hero)' }} 
          aria-hidden="true" 
        />
      ) : (
        <span className={cn('flex gap-2 items-baseline text-hero font-semibold leading-tight text-foreground', state && stateStyles[state])}>
          {value}
          {unit && <span className="text-lg font-normal text-muted-foreground">{unit}</span>}
        </span>
      )}

      {detail && <span className="text-sm text-secondary-foreground">{detail}</span>}
      {chart && <div className="mt-2">{chart}</div>}
    </div>
  )
}
