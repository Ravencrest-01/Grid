import { useId } from 'react'

import { Slider as ShadSlider } from '@/components/imported/shadcn/ui/slider'

import styles from './Slider.module.css'

export interface SliderProps {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  label?: string
  disabled?: boolean
  /** Defaults to a percentage, which is what every current caller wants. */
  formatValue?: (value: number) => string
}

/**
 * Slider over Radix.
 *
 * The native `<input type="range">` it replaces was already keyboard-accessible
 * — this swap is for consistent rendering and a real hit target rather than an
 * accessibility fix. Radix also gives us Home/End and PageUp/PageDown, which the
 * native control only offers in some browsers.
 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  label,
  disabled,
  formatValue = (v) => `${v}%`,
}: SliderProps) {
  const labelId = useId()

  return (
    // role="group" + aria-labelledby, not aria-label on the slider: `role=slider`
    // lives on Radix's Thumb, and shadcn's component does not forward labelling
    // props down to it. Naming the group gets the label announced when focus
    // reaches the thumb, without editing vendored source.
    <div
      className={styles.container}
      role={label ? 'group' : undefined}
      aria-labelledby={label ? labelId : undefined}
    >
      {label && (
        <div className={styles.labelRow}>
          <span className={styles.label} id={labelId}>
            {label}
          </span>
          <span className={styles.value}>{formatValue(value)}</span>
        </div>
      )}
      <ShadSlider
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={([next]) => onChange(next)}
      />
    </div>
  )
}
