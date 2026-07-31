import type { ReactNode } from 'react'

import { ScrollArea as ShadScrollArea } from '@/components/imported/shadcn/ui/scroll-area'

export interface ScrollAreaProps {
  /** CSS length. Content taller than this scrolls inside its own box. */
  maxHeight?: string
  className?: string
  children: ReactNode
}

/**
 * Scroll container over Radix.
 *
 * Gives the alerts rail a themed scrollbar instead of the platform's, which on
 * Windows is a wide light-grey bar that stays light in dark mode. Also keeps
 * long content scrolling inside its own box rather than growing the page — the
 * rule in DESIGN.md §5 that the body never scrolls sideways.
 */
export function ScrollArea({ maxHeight = '100%', className, children }: ScrollAreaProps) {
  return (
    <ShadScrollArea className={className} style={{ maxHeight }}>
      {children}
    </ShadScrollArea>
  )
}
