import type { ReactNode } from 'react'

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/imported/shadcn/ui/sheet'

export interface DrawerProps {
  open: boolean
  side?: 'left' | 'right'
  onClose: () => void
  /** Accessible name for the panel. Visually hidden unless `showHeader`. */
  title?: string
  description?: string
  showHeader?: boolean
  className?: string
  children: ReactNode
}

/**
 * Side panel over Radix Dialog.
 *
 * The hand-rolled version handled Esc and click-outside but not focus: it never
 * trapped focus inside the panel, never restored it to the trigger on close, and
 * never locked background scroll — so a keyboard or screen-reader user tabbed
 * straight out into the page behind an `aria-modal` dialog. Radix does all three.
 *
 * The prop signature is unchanged, so callers did not have to move.
 */
export function Drawer({
  open,
  side = 'right',
  onClose,
  title = 'Details',
  description,
  showHeader = false,
  className,
  children,
}: DrawerProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side={side} className={className}>
        {/* Radix requires a title for the accessible name. Keep it in the tree
            even when the panel draws its own header, just visually hidden. */}
        <SheetHeader className={showHeader ? undefined : 'sr-only'}>
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  )
}
