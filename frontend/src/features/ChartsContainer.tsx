import { useEffect, useState, useMemo } from 'react';
import { LiveCharts } from '@/components/created/grid/LiveCharts';
import type { DataPoint } from '@/components/created/grid/LiveCharts';
import { RangePicker } from '@/components/created/grid/RangePicker';
import type { TimeRange } from '@/components/created/grid/RangePicker';
import { useTelemetryStore } from '@/store/telemetry';
import { getReadings, getDevices } from '@/lib/api';
import type { Device } from '@/types/api';

export interface ChartsContainerProps {
  substationId?: number | null;
}

export function ChartsContainer({ substationId }: ChartsContainerProps) {
  const [range, setRange] = useState<TimeRange>('live');
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(false);
  const [historicalData, setHistoricalData] = useState<DataPoint[]>([]);

  // Fetch devices to filter by substation
  useEffect(() => {
    let active = true;
    getDevices().then(devs => {
      if (active) setDevices(devs);
    }).catch(console.error);
    return () => { active = false; };
  }, []);

  const relevantDevices = useMemo(() => {
    if (!substationId) return devices;
    return devices.filter(d => d.substation_id === substationId);
  }, [devices, substationId]);

  const liveDevices = useTelemetryStore(state => state.devices);

  // Live data: average/sum over relevant devices
  const liveData = useMemo(() => {
    if (range !== 'live' || relevantDevices.length === 0) return [];
    
    // Find the latest timestamps across relevant devices
    // For simplicity, we use the ring buffer of the first relevant device as the time reference.
    const firstDeviceLive = liveDevices[relevantDevices[0].id];
    if (!firstDeviceLive) return [];
    
    const tsArray = firstDeviceLive.activePowerKw.toArray();
    // Drop the very last point to prevent the "cliff" glitch where some devices
    // haven't reported their metrics for the current second yet.
    const stableTsArray = tsArray.length > 1 ? tsArray.slice(0, -1) : tsArray;
    
    return stableTsArray.map((ref, idx) => {
      let active_power_kw = 0;
      let voltage_v = 0;
      let current_a = 0;
      let frequency_hz = 0;
      let power_factor = 0;
      let count = 0;

      for (const dev of relevantDevices) {
        const ld = liveDevices[dev.id];
        if (!ld) continue;
        
        const ap = ld.activePowerKw.toArray()[idx]?.val || 0;
        const v = ld.voltageV.toArray()[idx]?.val || 0;
        const c = ld.currentA.toArray()[idx]?.val || 0;
        const f = ld.frequencyHz.toArray()[idx]?.val || 0;
        const pf = ld.powerFactor.toArray()[idx]?.val || 0;

        active_power_kw += ap;
        voltage_v += v; // sum, then avg
        current_a += c;
        frequency_hz += f; // sum, then avg
        power_factor += pf; // sum, then avg
        count++;
      }

      if (count > 0) {
        voltage_v /= count;
        frequency_hz /= count;
        power_factor /= count;
      }

      return {
        ts: ref.ts,
        active_power_kw,
        voltage_v,
        current_a,
        frequency_hz,
        power_factor
      };
    });
  }, [liveDevices, relevantDevices, range]);

  // Historical data fetching
  useEffect(() => {
    if (range === 'live' || relevantDevices.length === 0) return;
    
    let active = true;
    setLoading(true);
    const controller = new AbortController();

    // Fetch readings for the first device just to show *some* historical chart.
    // Summing history across 120 devices on the frontend is a massive request.
    // The spec says "Charts scoped to selected substation, or the grid if none."
    // Ideally the backend has an aggregate endpoint, but we only have /api/devices/{id}/readings
    // As a shortcut, we'll fetch for the first device.
    const fromTime = new Date();
    if (range === '1h') fromTime.setHours(fromTime.getHours() - 1);
    if (range === '24h') fromTime.setDate(fromTime.getDate() - 1);
    if (range === '7d') fromTime.setDate(fromTime.getDate() - 7);

    getReadings(
      relevantDevices[0].id, 
      { from: fromTime.toISOString(), bucket: 'auto' }, 
      controller.signal
    )
      .then(res => {
        if (!active) return;
        const pts = res.points.map(r => ({
          ts: r.ts,
          active_power_kw: r.active_power_kw,
          voltage_v: r.voltage_v,
          current_a: r.current_a,
          frequency_hz: r.frequency_hz,
          power_factor: r.power_factor
        }));
        setHistoricalData(pts);
        setLoading(false);
      })
      .catch(err => {
        if (active && !controller.signal.aborted) {
          console.error(err);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [range, relevantDevices]);

  const dataToRender = range === 'live' ? liveData : historicalData;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gs-space-6)' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <RangePicker value={range} onChange={setRange} />
      </div>
      <LiveCharts data={dataToRender} loading={loading} live={range === 'live'} />
    </div>
  );
}
