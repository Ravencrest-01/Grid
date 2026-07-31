/**
 * Typed client for the backend contract (docs/BACKEND_PLAN.md §4).
 * No React in here — callable from anywhere, testable without a DOM.
 */

import type {
  Alert,
  AlertStatus,
  AnomalyScore,
  BucketSize,
  CostSimulation,
  Device,
  Health,
  ReadingFrame,
  ReadingSeries,
  Severity,
  Substation,
  SubstationDetail,
  Summary,
  Tariff,
} from '@/types/api'

/** Empty in dev — vite proxies /api to the backend. Set for a cross-origin build. */
const BASE = import.meta.env.VITE_API_URL ?? ''

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type Params = Record<string, string | number | boolean | null | undefined>

function qs(params?: Params): string {
  if (!params) return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

async function request<T>(
  path: string,
  init?: RequestInit & { params?: Params },
): Promise<T> {
  const { params, ...rest } = init ?? {}
  const res = await fetch(`${BASE}${path}${qs(params)}`, {
    headers: { Accept: 'application/json' },
    ...rest,
  })

  if (!res.ok) {
    // FastAPI puts the reason in `detail`; fall back to the status line.
    let detail = res.statusText
    try {
      const body = (await res.json()) as { detail?: unknown }
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      /* not JSON — keep the status line */
    }
    throw new ApiError(res.status, detail)
  }

  return (await res.json()) as T
}

// --- reads -------------------------------------------------------------------

export const getHealth = (signal?: AbortSignal) =>
  request<Health>('/health', { signal })

export const getSummary = (signal?: AbortSignal) =>
  request<Summary>('/api/summary', { signal })

export const getSubstations = (signal?: AbortSignal) =>
  request<Substation[]>('/api/substations', { signal })

export const getSubstation = (id: number, signal?: AbortSignal) =>
  request<SubstationDetail>(`/api/substations/${id}`, { signal })

export const getDevices = (
  params?: { substation_id?: number; status?: string },
  signal?: AbortSignal,
) => request<Device[]>('/api/devices', { params, signal })

export const getLatestReading = (deviceId: number, signal?: AbortSignal) =>
  request<ReadingFrame>(`/api/devices/${deviceId}/latest`, { signal })

export const getReadings = (
  deviceId: number,
  params: { from?: string; to?: string; bucket?: BucketSize | 'auto' },
  signal?: AbortSignal,
) => request<ReadingSeries>(`/api/devices/${deviceId}/readings`, { params, signal })

export const getAnomalies = (
  params: { device_id?: number; from?: string; to?: string },
  signal?: AbortSignal,
) => request<AnomalyScore[]>('/api/anomalies', { params, signal })

export const getAlerts = (
  params?: { status?: AlertStatus; severity?: Severity },
  signal?: AbortSignal,
) => request<Alert[]>('/api/alerts', { params, signal })

export const getTariffs = (params?: { region?: string }, signal?: AbortSignal) =>
  request<Tariff[]>('/api/tariffs', { params, signal })

// --- writes ------------------------------------------------------------------

export const resolveAlert = (alertId: number) =>
  request<{ status: string }>(`/api/alerts/${alertId}/resolve`, { method: 'POST' })

export const simulateCost = (
  params: {
    tariff_id: number
    device_id?: number
    substation_id?: number
    shift_pct?: number
    from?: string
    to?: string
  },
  signal?: AbortSignal,
) => request<CostSimulation>('/api/cost/simulate', { method: 'POST', params, signal })
