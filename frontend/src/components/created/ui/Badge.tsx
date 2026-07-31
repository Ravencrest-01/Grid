import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** Matches the backend's NodeHealth / severity vocabulary. */
export type BadgeTone = 'normal' | 'warning' | 'critical' | 'offline' | 'neutral'

export interface BadgeProps {
  tone: BadgeTone
  /**
   * A status is never carried by colour alone — the dot is decorative and the
   * children supply the label. Pass an icon for extra redundancy, never instead
   * of text.
   */
  icon?: ReactNode
  children: ReactNode
}

const toneStyles: Record<BadgeTone, string> = {
  normal: 'text-status-normal bg-status-normal-wash',
  warning: 'text-status-warning bg-status-warning-wash',
  critical: 'text-status-critical bg-status-critical-wash',
  offline: 'text-status-offline bg-status-offline-wash',
  neutral: 'text-muted-foreground bg-surface-sunken',
}

export function Badge({ tone, icon, children }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex gap-2 items-center px-3 py-1 text-xs font-medium leading-tight uppercase whitespace-nowrap rounded-pill',
        toneStyles[tone]
      )}
    >
      {icon ? (
        <span className="inline-flex text-sm leading-none" aria-hidden="true">
          {icon}
        </span>
      ) : (
        <span className="w-1.5 h-1.5 bg-current rounded-full" aria-hidden="true" />
      )}
      {children}
    </span>
  )
}
