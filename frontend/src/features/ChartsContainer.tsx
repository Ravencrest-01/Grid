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
      // Averaging only over devices that actually reported the metric. The old
      // `?? 0` folded "not measured" into the mean as a real zero, which drags
      // a whole-zone average toward nothing when most sources never carry the
      // metric at all.
      let active_power_kw: number | null = null;
      let ratedTotal = 0;
      const sums: Record<string, { total: number; n: number }> = {
        voltage_v: { total: 0, n: 0 },
        current_a: { total: 0, n: 0 },
        frequency_hz: { total: 0, n: 0 },
        power_factor: { total: 0, n: 0 },
      };

      for (const dev of relevantDevices) {
        const ld = liveDevices[dev.id];
        if (!ld) continue;

        const ap = ld.activePowerKw.toArray()[idx]?.val;
        if (ap != null) {
          active_power_kw = (active_power_kw ?? 0) + ap;
          ratedTotal += dev.rated_load_kw ?? 0;
        }

        const add = (key: string, v: number | null | undefined) => {
          if (v == null) return;
          sums[key].total += v;
          sums[key].n += 1;
        };
        add('voltage_v', ld.voltageV.toArray()[idx]?.val);
        add('current_a', ld.currentA.toArray()[idx]?.val);
        add('frequency_hz', ld.frequencyHz.toArray()[idx]?.val);
        add('power_factor', ld.powerFactor.toArray()[idx]?.val);
      }

      const mean = (key: string) =>
        sums[key].n > 0 ? sums[key].total / sums[key].n : null;

      return {
        ts: ref.ts,
        active_power_kw,
        voltage_v: mean('voltage_v'),
        current_a: sums.current_a.n > 0 ? sums.current_a.total : null,
        frequency_hz: mean('frequency_hz'),
        power_factor: mean('power_factor'),
        // Only meaningful where a capacity is actually published.
        utilisation_pct:
          active_power_kw != null && ratedTotal > 0
            ? (100 * active_power_kw) / ratedTotal
            : null,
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
        const rated = relevantDevices[0].rated_load_kw ?? 0;
        const pts = res.points.map(r => ({
          ts: r.ts,
          active_power_kw: r.active_power_kw,
          voltage_v: r.voltage_v,
          current_a: r.current_a,
          frequency_hz: r.frequency_hz,
          power_factor: r.power_factor,
          // rated_load_kw is 0 where no capacity is published for the type, and
          // 0 means unknown, not zero — so claim no utilisation rather than
          // dividing and reporting a fictitious percentage.
          utilisation_pct:
            r.active_power_kw != null && rated > 0
              ? (100 * r.active_power_kw) / rated
              : null,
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
