import { ChartFrame } from '../charts/ChartFrame';
import { EmptyState, Spinner } from '@/components/created/ui';
import { MetricChart } from '../charts/MetricChart';
import { DataTable } from '../charts/DataTable';
import type { Column } from '../charts/DataTable';
import { formatTime } from '@/lib/format';

export interface DataPoint {
  ts: string;
  active_power_kw: number | null;
  voltage_v: number | null;
  current_a: number | null;
  frequency_hz: number | null;
  power_factor: number | null;
  /** Output as a share of installed capacity. Derived by the container from
   *  power and the device's rating, so it costs no extra request. */
  utilisation_pct?: number | null;
}

export interface LiveChartsProps {
  data: DataPoint[];
  loading?: boolean;
  /** Socket-fed series must not animate — see MetricChart. */
  live?: boolean;
}

// Colour follows the entity, never its rank (DESIGN.md §2): active power is
// always slot 1 whether it is the only chart on screen or the third.
const METRICS = [
  { key: 'active_power_kw', label: 'Active Power', unit: 'kW', slot: 1 as const, domain: ['auto', 'auto'] as [any, any] },
  { key: 'utilisation_pct', label: 'Capacity Utilisation', unit: '%', slot: 3 as const, domain: [0, 'auto'] as [any, any] },
  { key: 'frequency_hz', label: 'Frequency', unit: 'Hz', slot: 4 as const, domain: ['dataMin', 'dataMax'] as [any, any] },
  { key: 'voltage_v', label: 'Voltage', unit: 'V', slot: 2 as const, domain: ['dataMin', 'dataMax'] as [any, any] },
  { key: 'current_a', label: 'Current', unit: 'A', slot: 3 as const, domain: ['auto', 'auto'] as [any, any] },
  { key: 'power_factor', label: 'Power Factor', unit: '', slot: 5 as const, domain: [0, 1] as [any, any] },
] as const;

export function LiveCharts({ data, loading, live }: LiveChartsProps) {
  if (loading && data.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-48">
        <Spinner size="md" />
      </div>
    );
  }

  // Render a chart only for metrics this device actually reports. A national
  // generation feed measures power and nothing else, so a fixed list of five
  // left three panels reading "No data available" permanently — which looks
  // like a broken dashboard rather than a source that never had the metric.
  const present = METRICS.filter((metric) =>
    data.some((d) => d[metric.key as keyof DataPoint] != null),
  );

  if (present.length === 0) {
    return (
      <EmptyState
        title="No metrics available"
        hint="This device has not reported any measurements in the selected range."
      />
    );
  }

  return (
    <div className="flex flex-col gap-8 w-full">
      {present.map((metric) => {
        // Skip unmeasured samples rather than plotting them as zero.
        const points = data
          .filter((d) => d[metric.key as keyof DataPoint] != null)
          .map((d) => ({ ts: d.ts, val: Number(d[metric.key as keyof DataPoint]) }));
        
        const columns: Column<DataPoint>[] = [
          { header: 'Time', accessor: (row: DataPoint) => formatTime(row.ts) },
          {
            header: metric.label,
            accessor: (row: DataPoint) => {
              const v = row[metric.key as keyof DataPoint];
              return v == null ? '—' : Number(v).toLocaleString();
            },
            align: 'right',
          },
        ];

        return (
          <div key={metric.key} className="h-64 w-full">
            <ChartFrame 
              title={metric.label} 
              unit={metric.unit}
              tableView={<DataTable columns={columns} rows={data} keyExtractor={(r: DataPoint) => r.ts} />}
            >
              <MetricChart
                points={points}
                seriesSlot={metric.slot}
                unit={metric.unit}
                live={live}
              />
            </ChartFrame>
          </div>
        );
      })}
    </div>
  );
}
