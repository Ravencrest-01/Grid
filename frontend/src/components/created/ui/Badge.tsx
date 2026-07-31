import type { ReactNode } from 'react'

import styles from './Badge.module.css'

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

export function Badge({ tone, icon, children }: BadgeProps) {
  return (
    <span className={`${styles.badge} ${styles[tone]}`}>
      {icon ? (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      ) : (
        <span className={styles.dot} aria-hidden="true" />
      )}
      {children}
    </span>
  )
}
