/**
 * Every number the user sees goes through here, so units, precision and locale
 * have exactly one home.
 */

const LOCALE = undefined // follow the browser

function num(value: number, digits: number): string {
  return value.toLocaleString(LOCALE, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

/** kW below 1000, MW above. Grid loads span four orders of magnitude. */
/** Rolls kW -> MW -> GW.
 *
 *  GW matters now that the feed is national grid data rather than LV meters:
 *  European demand across six bidding zones reads 130,841.70 MW, which is a
 *  number nobody parses at a glance. The same figure is 130.84 GW.
 */
export function formatPower(kw: number): { value: string; unit: string } {
  const abs = Math.abs(kw)
  if (abs >= 1_000_000) return { value: num(kw / 1_000_000, 2), unit: 'GW' }
  if (abs >= 1000) return { value: num(kw / 1000, 2), unit: 'MW' }
  return { value: num(kw, 1), unit: 'kW' }
}

export const formatVolts = (v: number) => `${num(v, 1)} V`
export const formatAmps = (a: number) => `${num(a, 1)} A`
export const formatHz = (hz: number) => `${num(hz, 2)} Hz`
/** Power factor is a 0–1 ratio and unitless — never suffix it. */
export const formatPowerFactor = (pf: number) => num(pf, 2)
export const formatPercent = (pct: number, digits = 1) => `${num(pct, digits)}%`
export const formatCount = (n: number) => n.toLocaleString(LOCALE)

export function formatEnergy(kwh: number): string {
  const abs = Math.abs(kwh)
  if (abs >= 1_000_000) return `${num(kwh / 1_000_000, 2)} GWh`
  if (abs >= 1000) return `${num(kwh / 1000, 2)} MWh`
  return `${num(kwh, 1)} kWh`
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return amount.toLocaleString(LOCALE, { style: 'currency', currency })
  } catch {
    // Unknown ISO code — never let a formatting choice break a render.
    return `${num(amount, 2)} ${currency}`
  }
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(LOCALE, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** "just now" / "4m ago" / "2h ago" — for alert rows and freshness badges. */
export function formatRelative(iso: string, now = Date.now()): string {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000)
  if (seconds < 10) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}
