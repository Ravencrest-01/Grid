import type { ReactNode } from 'react'

import styles from './Toggle.module.css'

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
      className={styles.toggle}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={() => onChange(!pressed)}
    >
      {children ?? <span className={styles.knob} data-on={pressed} />}
    </button>
  )
}
