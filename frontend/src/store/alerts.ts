import { create } from 'zustand';
import type { Alert } from '@/types/api';

export interface AlertsState {
  alerts: Alert[];
  setAlerts: (alerts: Alert[]) => void;
  addAlert: (alert: Omit<Alert, 'id' | 'status' | 'triggered_at' | 'resolved_at'>) => void;
  resolveAlertOpt: (id: number) => void;
}

// Simple counter for local ephemeral alerts
let nextLocalId = -1;

export const useAlertsStore = create<AlertsState>()((set) => ({
  alerts: [],
  setAlerts: (alerts) => set({ alerts }),
  addAlert: (alertData) =>
    set((state) => {
      const newAlert: Alert = {
        ...alertData,
        id: nextLocalId--,
        status: 'open',
        triggered_at: new Date().toISOString(),
        resolved_at: null,
      };
      
      // Prepend to top
      return { alerts: [newAlert, ...state.alerts] };
    }),
  resolveAlertOpt: (id) =>
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, status: 'resolved', resolved_at: new Date().toISOString() } : a
      ),
    })),
}));
