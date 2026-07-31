import { ChartFrame } from '../charts/ChartFrame';
import { MetricChart } from '../charts/MetricChart';
import { DataTable } from '../charts/DataTable';
import type { Column } from '../charts/DataTable';
import { formatTime } from '@/lib/format';
import styles from './LiveCharts.module.css';

export interface DataPoint {
  ts: string;
  active_power_kw: number;
  voltage_v: number;
  current_a: number;
  frequency_hz: number;
  power_factor: number;
}

export interface LiveChartsProps {
  data: DataPoint[];
  loading?: boolean;
  /** Socket-fed series must not animate — see MetricChart. */
  live?: boolean;
}

const METRICS = [
  { key: 'active_power_kw', label: 'Active Power', unit: 'kW', slot: 1 as const, domain: ['auto', 'auto'] as [any, any] },
  { key: 'voltage_v', label: 'Voltage', unit: 'V', slot: 2 as const, domain: ['dataMin', 'dataMax'] as [any, any] },
  { key: 'current_a', label: 'Current', unit: 'A', slot: 3 as const, domain: ['auto', 'auto'] as [any, any] },
  { key: 'frequency_hz', label: 'Frequency', unit: 'Hz', slot: 4 as const, domain: ['dataMin', 'dataMax'] as [any, any] },
  { key: 'power_factor', label: 'Power Factor', unit: '', slot: 5 as const, domain: [0, 1] as [any, any] },
] as const;

export function LiveCharts({ data, loading, live }: LiveChartsProps) {
  if (loading && data.length === 0) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {METRICS.map((metric) => {
        const points = data.map((d) => ({ ts: d.ts, val: d[metric.key] }));
        
        const columns: Column<DataPoint>[] = [
          { header: 'Time', accessor: (row: DataPoint) => formatTime(row.ts) },
          { header: metric.label, accessor: (row: DataPoint) => Number(row[metric.key as keyof DataPoint]).toLocaleString(), align: 'right' },
        ];

        return (
          <div key={metric.key} className={styles.chartWrapper}>
            <ChartFrame 
              title={metric.label} 
              unit={metric.unit}
              tableView={<DataTable columns={columns} rows={data} keyExtractor={(r: DataPoint) => r.ts} />}
            >
              <MetricChart
                points={points}
                seriesSlot={metric.slot}
                unit={metric.unit}
                domain={metric.domain}
                live={live}
              />
            </ChartFrame>
          </div>
        );
      })}
    </div>
  );
}
