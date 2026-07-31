import type { ReactNode } from 'react'

import {
  Tooltip as ShadTooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/imported/shadcn/ui/tooltip'

export interface TooltipProps {
  content: ReactNode
  /** Preferred edge; Radix flips it when there is no room. */
  side?: 'top' | 'right' | 'bottom' | 'left'
  children: ReactNode
}

/**
 * Tooltip over Radix.
 *
 * The hand-rolled version was CSS `:hover` only — it never appeared on keyboard
 * focus, carried no `aria-describedby`, and had no collision handling, so near a
 * viewport edge it rendered off-screen. Radix supplies focus triggers, the ARIA
 * wiring, and flip/shift positioning.
 */
export function Tooltip({ content, side = 'top', children }: TooltipProps) {
  return (
    <ShadTooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{content}</TooltipContent>
    </ShadTooltip>
  )
}

/**
 * Mount once near the app root. Radix shares open/close timing across every
 * tooltip beneath it, so once one is open the rest appear immediately instead of
 * each re-running its own delay.
 */
export { TooltipProvider }
