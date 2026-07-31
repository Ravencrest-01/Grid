import type { ReactNode } from 'react'

import styles from './Card.module.css'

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
    <section className={[styles.card, className].filter(Boolean).join(' ')}>
      {(title || actions) && (
        <header className={styles.header}>
          {title && <h2 className={styles.title}>{title}</h2>}
          {actions && <div className={styles.actions}>{actions}</div>}
        </header>
      )}
      <div className={flush ? styles.bodyFlush : styles.body}>{children}</div>
    </section>
  )
}
