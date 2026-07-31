import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface CardProps {
  title?: ReactNode
  /** Right-aligned controls in the header. Header is omitted without a title. */
  actions?: ReactNode
  /** Removes body padding — for edge-to-edge content like tables and charts. */
  flush?: boolean
  className?: string
  children: ReactNode
}

/** The one surface everything in the dashboard sits on. */
export function Card({ title, actions, flush, className, children }: CardProps) {
  return (
    <section className={cn('flex flex-col min-w-0 bg-surface-card border border-border rounded-lg shadow-sm h-full', className)}>
      {(title || actions) && (
        <header className="flex gap-3 items-center justify-between px-5 py-4 border-b border-border">
          {title && <h2 className="text-lg font-semibold leading-tight">{title}</h2>}
          {actions && <div className="flex shrink-0 gap-2 items-center">{actions}</div>}
        </header>
      )}
      <div className={cn('flex-1 flex flex-col min-h-0 min-w-0', !flush && 'p-5')}>{children}</div>
    </section>
  )
}
