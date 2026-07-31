import { useEffect, useState, useMemo } from 'react';
import { KpiStrip } from '@/components/created/grid/KpiStrip';
import { getSummary } from '@/lib/api';
import type { Summary } from '@/types/api';
import { useTelemetryStore } from '@/store/telemetry';
import { useAlertsStore } from '@/store/alerts';

export function KpiContainer() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<Error | null>(null);

  // We need the total live load. We can calculate this by summing the latest active power
  // from all devices currently tracked in the store.
  const devices = useTelemetryStore((state) => state.devices);
  const activeAlertsCount = useAlertsStore((state) => state.alerts.filter(a => a.status !== 'resolved').length);
  
  const liveTotalLoad = useMemo(() => {
    let total = 0;
    for (const device of Object.values(devices)) {
      const arr = device.activePowerKw.toArray();
      // A device whose newest sample carries no power contributes nothing —
      // adding 0 would be the same arithmetic but would claim it measured zero.
      const latest = arr.length > 0 ? arr[arr.length - 1].val : null;
      if (latest != null) total += latest;
    }
    return total;
  }, [devices]);

  useEffect(() => {
    const controller = new AbortController();
    getSummary(controller.signal)
      .then(setSummary)
      .catch((err) => {
        if (!controller.signal.aborted) setError(err as Error);
      });
    return () => controller.abort();
  }, []);

  const totalLoad = liveTotalLoad > 0 ? liveTotalLoad : summary?.total_load_kw ?? 0;
  
  // Create a pseudo-history for the sparkline based on the store?
  // We can just use one device's history or sum across all. Summing across all history is complex.
  // The plan just says "total load live-updated from the socket tail".
  // Sparkline needs an array. We'll skip sparkline history if it's too expensive, or just pass empty for now.

  return (
    <KpiStrip
      asOf={summary?.as_of ?? null}
      totalLoadKw={totalLoad}
      peakLoadKwToday={summary?.peak_load_kw_today ?? 0}
      devicesOnline={summary?.devices_online ?? 0}
      devicesTotal={summary?.devices_total ?? 0}
      activeAlerts={activeAlertsCount}
      loading={!summary && !error}
    />
  );
}
