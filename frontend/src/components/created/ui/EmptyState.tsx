import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface EmptyStateProps {
  icon?: ReactNode
  title: string
  hint?: ReactNode
  action?: ReactNode
  /** Renders the error variant — same shape, different tone. */
  tone?: 'neutral' | 'critical'
}

/** Rule 4's default: nothing assumes data will be there. */
export function EmptyState({
  icon,
  title,
  hint,
  action,
  tone = 'neutral',
}: EmptyStateProps) {
  return (
    <div className="flex flex-col gap-2 items-center justify-center py-8 px-4 text-center">
      {icon && (
        <span
          className={cn(
            'text-xl leading-none',
            tone === 'critical' ? 'text-status-critical' : 'text-muted-foreground'
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      <p
        className={cn(
          'text-base font-medium',
          tone === 'critical' ? 'text-status-critical' : 'text-secondary-foreground'
        )}
      >
        {title}
      </p>
      {hint && <p className="text-sm text-muted-foreground" style={{ maxWidth: '42ch' }}>{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
