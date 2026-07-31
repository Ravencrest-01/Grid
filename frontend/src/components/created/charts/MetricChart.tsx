import { useMemo } from 'react';
import { AreaChart, Area } from '@/components/imported/bklit/area-chart';
import { Grid } from '@/components/imported/bklit/grid';
import { XAxis } from '@/components/imported/bklit/x-axis';
import { ChartTooltip, TooltipContent } from '@/components/imported/bklit/tooltip';
import { curveBasis } from '@visx/curve';
import { useReducedMotion } from '@/lib/motion';
import { formatTime } from '@/lib/format';

export interface MetricChartProps {
  points: { ts: string; val: number }[];
  seriesSlot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  unit?: string;
  live?: boolean;
}

export function MetricChart({ points, seriesSlot, unit, live }: MetricChartProps) {
  const reduced = useReducedMotion();
  const animate = !live && !reduced;
  
  const chartData = useMemo(() => {
    return points.map(p => ({
      ts: new Date(p.ts),
      val: p.val,
    }));
  }, [points]);

  if (points.length === 0) {
    return <div className="flex items-center justify-center w-full h-full min-h-50 text-muted-foreground text-sm bg-surface-sunken rounded-sm">No data available for this range</div>;
  }

  // The custom AreaChart expects status="ready" to render
  const status = "ready";

  return (
    <div className="w-full h-full">
      <AreaChart
        data={chartData}
        xDataKey="ts"
        margin={{ top: 10, right: 10, bottom: 20, left: 10 }}
        status={status}
        yDomainTween={animate}
        animationDuration={0} // Disable enter animation for live feeds
        aspectRatio="auto"
        className="h-full"
      >
        <Grid horizontal strokeDasharray="3,3" strokeOpacity={0.5} stroke="var(--gs-chart-grid)" />
        <XAxis numTicks={5} tickMode="domain" />
        <Area 
          dataKey="val" 
          fill={`var(--gs-series-${seriesSlot})`}
          stroke={`var(--gs-series-${seriesSlot})`}
          curve={curveBasis}
          fillOpacity={0.15}
          animate={animate}
        />
        <ChartTooltip
          content={({ point }) => (
            <TooltipContent
              title={formatTime(point.ts as string)}
              rows={[
                {
                  color: `var(--gs-series-${seriesSlot})`,
                  label: "Value",
                  value: `${Number(point.val).toLocaleString()} ${unit ?? ''}`
                }
              ]}
            />
          )}
        />
      </AreaChart>
    </div>
  );
}
