/**
 * Design-system atoms. Zero domain knowledge, zero data access, zero literal
 * colours — this directory plus styles/tokens.css lifts into any project.
 *
 * Drawer, Tooltip, Slider, Select and ScrollArea are thin wrappers over the
 * vendored Radix components in components/imported/shadcn/. The wrapper owns our
 * prop API so callers never import from imported/ directly, and so a future
 * swap of the underlying library touches only this directory.
 */

export { AnimatedNumber } from './AnimatedNumber'
export type { AnimatedNumberProps } from './AnimatedNumber'

export { Badge } from './Badge'
export type { BadgeProps, BadgeTone } from './Badge'

export { Button } from './Button'
export type { ButtonProps } from './Button'

export { Card } from './Card'
export type { CardProps } from './Card'

export { Drawer } from './Drawer'
export type { DrawerProps } from './Drawer'

export { ScrollArea } from './ScrollArea'
export type { ScrollAreaProps } from './ScrollArea'

export { Select } from './Select'
export type { SelectOption, SelectProps } from './Select'

export { Slider } from './Slider'
export type { SliderProps } from './Slider'

export { Tooltip, TooltipProvider } from './Tooltip'
export type { TooltipProps } from './Tooltip'

export { EmptyState } from './EmptyState'
export type { EmptyStateProps } from './EmptyState'

export { Skeleton } from './Skeleton'
export type { SkeletonProps } from './Skeleton'

export { Spinner } from './Spinner'
export type { SpinnerProps } from './Spinner'

export { StatTile } from './StatTile'
export type { StatTileProps } from './StatTile'

export { Toggle } from './Toggle'
export type { ToggleProps } from './Toggle'

export { Toaster } from './Toaster'
export type { ToasterPropsExt as ToasterProps } from './Toaster'
