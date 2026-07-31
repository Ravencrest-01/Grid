import type { ReactNode } from 'react'

import styles from './EmptyState.module.css'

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
    <div className={styles.empty}>
      {icon && (
        <span className={`${styles.icon} ${styles[tone]}`} aria-hidden="true">
          {icon}
        </span>
      )}
      <p className={`${styles.title} ${tone === 'critical' ? styles.critical : ''}`}>
        {title}
      </p>
      {hint && <p className={styles.hint}>{hint}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}
