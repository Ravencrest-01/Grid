export interface SkeletonProps {
  lines?: number
  /** CSS length. Applies to the block form when `lines` is 0. */
  height?: string
}

export function Skeleton({ lines = 3, height }: SkeletonProps) {
  if (lines === 0) {
    return (
      <div 
        className="w-full bg-surface-sunken rounded-sm animate-pulse" 
        style={{ height }} 
        aria-hidden="true" 
      />
    )
  }

  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        // Last line is short, the way real text ends.
        <div
          key={i}
          className="h-4 bg-surface-sunken rounded-sm animate-pulse"
          style={{ width: i === lines - 1 ? '60%' : '100%' }}
        />
      ))}
    </div>
  )
}
