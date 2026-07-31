import { useEffect, useRef, useState } from 'react'

import { useReducedMotion } from '@/lib/motion'

export interface AnimatedNumberProps {
  value: number
  /** Turns the tweened number into display text. Also decides when to stop. */
  format: (value: number) => string
}

/** Fraction of the remaining distance covered per frame — ~0.4 s to settle. */
const APPROACH = 0.12

/**
 * A number that eases toward its target instead of jumping.
 *
 * Exponential smoothing rather than a fixed-duration tween, because these values
 * are fed by a live socket: a tween would be restarted by every incoming frame
 * and never finish, where smoothing just re-aims at the new target mid-flight.
 *
 * It stops when the *formatted* text matches the target's, not when the numbers
 * are close — there is no point animating a difference the display rounds away,
 * and it means the rAF loop is idle whenever the value is steady rather than
 * burning a frame callback forever.
 */
export function AnimatedNumber({ value, format }: AnimatedNumberProps) {
  const reduced = useReducedMotion()
  const [display, setDisplay] = useState(value)
  const current = useRef(value)
  const frame = useRef<number | null>(null)

  useEffect(() => {
    if (reduced) {
      current.current = value
      setDisplay(value)
      return
    }

    const step = () => {
      const delta = value - current.current
      current.current += delta * APPROACH

      // Close enough that the formatter can no longer tell them apart.
      if (format(current.current) === format(value)) {
        current.current = value
        setDisplay(value)
        frame.current = null
        return
      }

      setDisplay(current.current)
      frame.current = requestAnimationFrame(step)
    }

    if (frame.current === null) frame.current = requestAnimationFrame(step)

    return () => {
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
        frame.current = null
      }
    }
  }, [value, format, reduced])

  return <>{format(display)}</>
}
