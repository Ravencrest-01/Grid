import { Line, LineChart, ResponsiveContainer, YAxis } from 'recharts';

export interface SparklineProps {
  points: { ts: string; val: number }[];
  seriesSlot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
}

export function Sparkline({ points, seriesSlot }: SparklineProps) {
  if (points.length === 0) {
    return <div className="h-8 w-16 bg-surface-overlay rounded-sm" />;
  }

  // Calculate domain nicely to give some breathing room
  const vals = points.map(p => p.val);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const diff = Math.max(max - min, 1);

  return (
    <div className="h-8 w-16">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points}>
          <YAxis domain={[min - diff * 0.1, max + diff * 0.1]} hide />
          <Line
            type="monotone"
            dataKey="val"
            stroke={`var(--gs-series-${seriesSlot})`}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false} // Sparklines update rapidly, avoid animating
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
