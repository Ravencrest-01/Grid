import { create } from 'zustand';
import type { NodeHealth, ReadingFrame, TelemetryMessage } from '@/types/api';
import { RingBuffer } from '@/lib/ring';
import { useAlertsStore } from './alerts';
import { toast } from 'sonner';

export const RING_N = 300;

export interface DeviceLive {
  health: NodeHealth;
  latestScore: number | null;
  activePowerKw: RingBuffer<{ ts: string; val: number }>;
  voltageV: RingBuffer<{ ts: string; val: number }>;
  currentA: RingBuffer<{ ts: string; val: number }>;
  frequencyHz: RingBuffer<{ ts: string; val: number }>;
  powerFactor: RingBuffer<{ ts: string; val: number }>;
}

export interface LogEntry {
  id: number;
  ts: string;
  deviceId: number;
  message: string;
}

export interface TelemetryState {
  devices: Record<number, DeviceLive>;
  wsStatus: 'connecting' | 'connected' | 'disconnected';
  logs: LogEntry[];
  setWsStatus: (status: 'connecting' | 'connected' | 'disconnected') => void;
  processMessage: (msg: TelemetryMessage) => void;
}

const createDeviceLive = (health: NodeHealth): DeviceLive => ({
  health,
  latestScore: null,
  activePowerKw: new RingBuffer(RING_N),
  voltageV: new RingBuffer(RING_N),
  currentA: new RingBuffer(RING_N),
  frequencyHz: new RingBuffer(RING_N),
  powerFactor: new RingBuffer(RING_N),
});

let lastToastTime = 0;
let nextLogId = 0;
const pendingAlerts = new Map<number, { timeoutId: ReturnType<typeof setTimeout>; alertData: any }>();

export const useTelemetryStore = create<TelemetryState>()((set) => ({
  devices: {},
  logs: [],
  wsStatus: 'disconnected',

  setWsStatus: (status) => set({ wsStatus: status }),

  processMessage: (msg) => {
    if (msg.type === 'alert') {
      if (!pendingAlerts.has(msg.data.device_id)) {
        const timeoutId = setTimeout(() => {
          // Delay finished, device is still bad
          useAlertsStore.getState().addAlert({
            device_id: msg.data.device_id,
            alert_type: msg.data.type,
            severity: msg.data.severity,
            message: msg.data.message,
          });

          if (msg.data.severity === 'critical') {
            const now = Date.now();
            if (now - lastToastTime > 60000) {
              lastToastTime = now;
              const deviceLabel = `dev_${msg.data.device_id.toString().padStart(3, '0')}`;
              toast.error(`Critical Alert: ${msg.data.message}`, {
                description: deviceLabel,
              });
            }
          }
          pendingAlerts.delete(msg.data.device_id);
        }, 10000); // 10s debounce

        pendingAlerts.set(msg.data.device_id, { timeoutId, alertData: msg.data });
      }
      return;
    }

    if (msg.type !== 'reading') return;

    // Queue rather than commit. See flushFrames below for why.
    pendingFrames.push(msg.data);
    scheduleFlush();
  },
}));

/**
 * Frame batching — doc §07's "a burst of frames triggers one batched re-render
 * rather than a cascade".
 *
 * The grid emits one reading per device per second, so at 120 devices the hub
 * pushes ~120 messages/second and bursts well past that. Committing each one
 * separately means a React render per frame, and every render re-runs the
 * topology's 120 tiles and the charts' O(devices x ring) aggregate — measured at
 * ~208 frames/second the tab ran out of memory and crashed inside 10 seconds.
 *
 * Frames accumulate here and land in a single `set()` per animation frame, so
 * the commit rate is capped at the display refresh no matter how fast the feed
 * runs. Ring buffers are bounded, so a slow frame just coalesces more readings.
 */
const pendingFrames: ReadingFrame[] = [];
let flushHandle: number | null = null;

function scheduleFlush() {
  if (flushHandle !== null) return;
  flushHandle = requestAnimationFrame(flushFrames);
}

function flushFrames() {
  flushHandle = null;
  if (pendingFrames.length === 0) return;

  const batch = pendingFrames.splice(0, pendingFrames.length);

  useTelemetryStore.setState((state) => {
    // One clone of the map for the whole batch, not one per frame.
    const devices = { ...state.devices };
    const logs = [...state.logs];

    for (const f of batch) {
      const prev = devices[f.device_id] ?? state.devices[f.device_id] ?? createDeviceLive(f.status);

      if (prev.health !== f.status) {
        logs.unshift({
          id: nextLogId++,
          ts: f.ts,
          deviceId: f.device_id,
          message: `Status changed to ${f.status.toUpperCase()}`,
        });
        
        // If device recovered, cancel pending alert
        if (f.status === 'normal' && pendingAlerts.has(f.device_id)) {
          const pending = pendingAlerts.get(f.device_id);
          if (pending) {
            clearTimeout(pending.timeoutId);
            pendingAlerts.delete(f.device_id);
          }
        }
      }

      // Ring buffers are mutated in place; the DeviceLive wrapper is replaced so
      // selectors comparing by reference still see the change.
      prev.activePowerKw.push({ ts: f.ts, val: f.metrics.active_power_kw });
      prev.voltageV.push({ ts: f.ts, val: f.metrics.voltage_v });
      prev.currentA.push({ ts: f.ts, val: f.metrics.current_a });
      prev.frequencyHz.push({ ts: f.ts, val: f.metrics.frequency_hz });
      prev.powerFactor.push({ ts: f.ts, val: f.metrics.power_factor });

      devices[f.device_id] = {
        health: f.status,
        latestScore: f.score,
        activePowerKw: prev.activePowerKw,
        voltageV: prev.voltageV,
        currentA: prev.currentA,
        frequencyHz: prev.frequencyHz,
        powerFactor: prev.powerFactor,
      };
    }

    if (logs.length > 200) {
      logs.splice(200); // Cap memory
    }

    return { devices, logs };
  });
}
