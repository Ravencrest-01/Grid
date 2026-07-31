import type { TelemetryState } from './telemetry';
import type { NodeHealth } from '@/types/api';

export const selectDeviceHealth = (deviceId: number) => (state: TelemetryState): NodeHealth | undefined =>
  state.devices[deviceId]?.health;

export const selectDeviceActivePowerKw = (deviceId: number) => (state: TelemetryState) =>
  state.devices[deviceId]?.activePowerKw.toArray() || [];

export const selectDeviceVoltageV = (deviceId: number) => (state: TelemetryState) =>
  state.devices[deviceId]?.voltageV.toArray() || [];

export const selectDeviceCurrentA = (deviceId: number) => (state: TelemetryState) =>
  state.devices[deviceId]?.currentA.toArray() || [];

export const selectDeviceFrequencyHz = (deviceId: number) => (state: TelemetryState) =>
  state.devices[deviceId]?.frequencyHz.toArray() || [];

export const selectDevicePowerFactor = (deviceId: number) => (state: TelemetryState) =>
  state.devices[deviceId]?.powerFactor.toArray() || [];

export const selectWsStatus = (state: TelemetryState) => state.wsStatus;

// Selector to get health of all devices to power the Topology Map
export const selectAllDeviceHealths = (state: TelemetryState): Record<number, NodeHealth> => {
  const result: Record<number, NodeHealth> = {};
  for (const [idStr, device] of Object.entries(state.devices)) {
    result[Number(idStr)] = device.health;
  }
  return result;
};
