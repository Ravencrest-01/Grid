import styles from './Skeleton.module.css'

export interface SkeletonProps {
  lines?: number
  /** CSS length. Applies to the block form when `lines` is 0. */
  height?: string
}

export function Skeleton({ lines = 3, height }: SkeletonProps) {
  if (lines === 0) {
    return <div className={styles.block} style={{ height }} aria-hidden="true" />
  }

  return (
    <div className={styles.stack} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        // Last line is short, the way real text ends.
        <div
          key={i}
          className={styles.line}
          style={{ width: i === lines - 1 ? '60%' : '100%' }}
        />
      ))}
    </div>
  )
}
