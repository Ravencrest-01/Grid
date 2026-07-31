/**
 * Mirror of `backend/app/schemas.py`. Hand-written on purpose: 12 endpoints do
 * not justify an OpenAPI codegen step in the build. If the surface grows,
 * generate instead of extending this by hand.
 *
 * NodeHealth doubles as a design-token key — `--gs-status-{health}` resolves for
 * every member, so an API string indexes straight into a colour with no mapping
 * table to fall out of sync.
 */

export type NodeHealth = 'normal' | 'warning' | 'critical' | 'offline'
export type DeviceType = 'residential' | 'commercial' | 'industrial'
export type DeviceStatus = 'online' | 'offline' | 'maintenance'
export type Severity = 'info' | 'warning' | 'critical'
export type AlertStatus = 'open' | 'acknowledged' | 'resolved'
export type AlertType =
  | 'OVERLOAD'
  | 'VOLTAGE_SAG'
  | 'FREQ_DEVIATION'
  | 'PF_LOW'
  | 'FLATLINE'
export type BucketSize = 'raw' | 'minute' | 'hour'

export interface Metrics {
  active_power_kw: number
  voltage_v: number
  current_a: number
  frequency_hz: number
  power_factor: number
}

/** The doc §12 payload. Identical over REST and WebSocket. */
export interface ReadingFrame {
  device_id: number
  ts: string
  metrics: Metrics
  score: number | null
  status: NodeHealth
}

export interface Bucket {
  ts: string
  active_power_kw: number
  voltage_v: number
  current_a: number
  frequency_hz: number
  power_factor: number
  peak_power_kw: number
  energy_kwh: number
  n: number
}

export interface ReadingSeries {
  device_id: number
  bucket: BucketSize
  from: string
  to: string
  points: Bucket[]
}

export interface Substation {
  id: number
  name: string
  region: string
  capacity_kw: number
  lat: number | null
  lng: number | null
  device_count: number
  online_count: number
  load_kw: number
  load_pct: number
  open_alerts: number
  health: NodeHealth
}

export interface Device {
  id: number
  substation_id: number
  device_type: DeviceType
  label: string
  rated_load_kw: number
  install_date: string | null
  status: DeviceStatus
}

export interface SubstationDetail extends Substation {
  devices: Device[]
}

export interface Summary {
  total_load_kw: number
  peak_load_kw_today: number
  active_alerts: number
  devices_total: number
  devices_online: number
  nodes_by_health: Record<NodeHealth, number>
  substations: number
  as_of: string | null
}

export interface Alert {
  id: number
  device_id: number
  alert_type: AlertType
  severity: Severity
  message: string
  triggered_at: string
  resolved_at: string | null
  status: AlertStatus
}

export interface AnomalyScore {
  device_id: number
  ts: string
  score: number
  model_version: string
  is_anomaly: boolean
}

export interface Tariff {
  id: number
  name: string
  region: string
  rate_per_kwh: number
  peak_start: string
  peak_end: string
  peak_multiplier: number
  currency: string
}

export interface CostSimulation {
  device_id: number | null
  substation_id: number | null
  tariff_id: number
  total_kwh: number
  peak_kwh: number
  offpeak_kwh: number
  baseline_cost: number
  shifted_cost: number
  savings: number
  savings_pct: number
  peak_kwh_moved: number
  shift_pct: number
  currency: string
}

export interface Health {
  status: string
  db: string
  counts: {
    substations: number
    devices: number
    readings: number
    tariffs: number
  }
}

/** Frames the WebSocket hub pushes. Batch 2 consumes these. */
export type TelemetryMessage =
  | { type: 'reading'; data: ReadingFrame }
  | {
      type: 'alert'
      data: {
        device_id: number
        type: AlertType
        severity: Severity
        message: string
      }
    }
  | { type: 'heartbeat'; data: { ts: string } }
