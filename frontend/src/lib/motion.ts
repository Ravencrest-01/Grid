import { useEffect, useState } from 'react'

/**
 * `prefers-reduced-motion` for JavaScript-driven animation.
 *
 * styles/global.css already neutralises CSS animations and transitions, but a
 * requestAnimationFrame tween is invisible to that rule — it has to opt out
 * itself. Anything in this app that animates from JS reads this first.
 */

const QUERY = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(QUERY).matches
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion)

  useEffect(() => {
    const media = window.matchMedia(QUERY)
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return reduced
}
