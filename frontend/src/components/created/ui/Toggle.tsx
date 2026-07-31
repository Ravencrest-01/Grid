import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface ToggleProps {
  pressed: boolean
  onChange: (pressed: boolean) => void
  /** Always required — the control is never labelled by its icon alone. */
  label: string
  /** Optional glyph; the label stays available to assistive tech regardless. */
  children?: ReactNode
}

export function Toggle({ pressed, onChange, label, children }: ToggleProps) {
  return (
    <button
      type="button"
      className="inline-flex items-center justify-center min-w-8 min-h-8 text-base leading-none text-muted-foreground bg-transparent border border-border-strong rounded-md transition-colors duration-fast ease-gs hover:text-foreground hover:bg-surface-sunken"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={() => onChange(!pressed)}
    >
      {children ?? (
        <span 
          className={cn(
            'w-3 h-3 rounded-full',
            pressed ? 'bg-series-1' : 'bg-muted-foreground'
          )} 
          data-on={pressed} 
        />
      )}
    </button>
  )
}
