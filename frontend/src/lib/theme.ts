/**
 * Theme persistence. The initial stamp happens in an inline script in
 * index.html so there is no flash of the wrong theme before the bundle loads;
 * this module owns everything after that. Keep the two in sync.
 */

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'gs-theme'

/** What the OS asks for, when the user has expressed no preference. */
export function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** The user's explicit choice, or null if they have not made one. */
export function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null // private mode
  }
}

export function currentTheme(): Theme {
  return storedTheme() ?? systemTheme()
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    /* not persisting is survivable; the stamp still applied */
  }
}

/** Fires only while the user has no explicit choice stored. */
export function watchSystemTheme(onChange: (theme: Theme) => void): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const handler = (event: MediaQueryListEvent) => {
    if (storedTheme() === null) onChange(event.matches ? 'dark' : 'light')
  }
  media.addEventListener('change', handler)
  return () => media.removeEventListener('change', handler)
}
