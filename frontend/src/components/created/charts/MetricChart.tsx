import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatTime } from '@/lib/format';
import { useReducedMotion } from '@/lib/motion';
import styles from './MetricChart.module.css';

export interface MetricChartProps {
  points: { ts: string; val: number }[];
  seriesSlot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  unit?: string;
  domain?: [number | 'dataMin', number | 'dataMax'];
  /**
   * True while the series is fed by the socket. Live data must not animate —
   * the whole line would re-draw on every incoming frame, which is both
   * unreadable and expensive. Historical series animate once on range change.
   */
  live?: boolean;
}

export function MetricChart({ points, seriesSlot, unit, domain, live }: MetricChartProps) {
  const reduced = useReducedMotion();
  const animate = !live && !reduced;
  if (points.length === 0) {
    return <div className={styles.empty}>No data available for this range</div>;
  }

  return (
    <div className={styles.container}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--gs-chart-grid)" vertical={false} />
          <XAxis 
            dataKey="ts" 
            tickFormatter={(val) => formatTime(val)} 
            stroke="var(--gs-chart-axis)"
            tick={{ fill: 'var(--gs-text-secondary)', fontSize: 11 }}
            minTickGap={30}
          />
          <YAxis 
            domain={domain || ['auto', 'auto']}
            stroke="var(--gs-chart-axis)"
            tick={{ fill: 'var(--gs-text-secondary)', fontSize: 11 }}
            width={45}
            tickFormatter={(val) => Number(val).toLocaleString()}
          />
          <Tooltip 
            content={({ active, payload, label }) => {
              if (active && payload && payload.length) {
                return (
                  <div className={styles.tooltip}>
                    <div className={styles.tooltipTime}>{formatTime(label as string)}</div>
                    <div className={styles.tooltipValue}>
                      <span className={styles.tooltipDot} style={{ backgroundColor: `var(--gs-series-${seriesSlot})` }} />
                      {Number(payload[0].value).toLocaleString()} {unit}
                    </div>
                  </div>
                );
              }
              return null;
            }}
          />
          <Line
            type="monotone"
            dataKey="val"
            stroke={`var(--gs-series-${seriesSlot})`}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0, fill: `var(--gs-series-${seriesSlot})` }}
            isAnimationActive={animate}
            animationDuration={320}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
