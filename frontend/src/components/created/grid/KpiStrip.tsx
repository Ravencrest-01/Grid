import { useCallback } from 'react';
import { AnimatedNumber, StatTile } from '@/components/created/ui';
import { Sparkline } from '@/components/created/charts/Sparkline';
import { cn } from '@/lib/cn';
import { formatPower, formatRelative } from '@/lib/format';

export interface KpiStripProps {
  totalLoadKw: number;
  peakLoadKwToday: number;
  devicesOnline: number;
  devicesTotal: number;
  activeAlerts: number;
  loading: boolean;
  loadHistory?: { ts: string; val: number }[];
  /** When the newest reading was taken. Real feeds lag and sometimes stall, so
   *  the dashboard says how old its numbers are instead of implying "now". */
  asOf?: string | null;
  /** Minutes after which the data is called stale. Generation publishes every
   *  15 min, so anything past ~30 means the feed has stopped. */
  staleAfterMinutes?: number;
}

export function KpiStrip({
  asOf,
  staleAfterMinutes = 30,
  totalLoadKw,
  peakLoadKwToday,
  devicesOnline,
  devicesTotal,
  activeAlerts,
  loading,
  loadHistory = [],
}: KpiStripProps) {
  const load = formatPower(totalLoadKw);
  const peak = formatPower(peakLoadKwToday);

  // Stable identities: AnimatedNumber re-aims its tween whenever `format`
  // changes, so an inline lambda would restart it on every parent render.
  const formatLoad = useCallback((kw: number) => formatPower(kw).value, []);
  const formatCount = useCallback((n: number) => String(Math.round(n)), []);

  const ageMinutes = asOf
    ? (Date.now() - new Date(asOf).getTime()) / 60000
    : null;
  const stale = ageMinutes != null && ageMinutes > staleAfterMinutes;

  return (
    <div className="flex flex-col gap-3">
      {asOf && (
        <div className="flex items-center gap-2 text-xs">
          {/* Status is never colour alone (DESIGN.md §6) — icon and label too. */}
          <span
            aria-hidden="true"
            className={cn(
              'inline-block w-2 h-2 rounded-full',
              stale ? 'bg-status-warning' : 'bg-status-normal',
            )}
          />
          <span className={stale ? 'text-status-warning' : 'text-muted-foreground'}>
            {stale ? 'Stale — upstream has not published since' : 'Data as of'}{' '}
            {formatRelative(asOf)}
          </span>
        </div>
      )}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <StatTile
        label="Total Load"
        // The unit stays static while the figure animates — a number sliding
        // past a jumping "kW"/"MW" label reads as broken.
        value={<AnimatedNumber value={totalLoadKw} format={formatLoad} />}
        unit={load.unit}
        detail={`peak ${peak.value} ${peak.unit}`}
        chart={loadHistory.length > 0 ? <Sparkline points={loadHistory} seriesSlot={1} /> : undefined}
        loading={loading}
      />
      <StatTile
        label="Devices Online"
        value={<AnimatedNumber value={devicesOnline} format={formatCount} />}
        detail={`${devicesOnline} / ${devicesTotal} online`}
        state={devicesOnline < devicesTotal ? 'warning' : 'normal'}
        loading={loading}
      />
      <StatTile
        label="Active Alerts"
        value={<AnimatedNumber value={activeAlerts} format={formatCount} />}
        state={activeAlerts > 0 ? 'critical' : 'normal'}
        loading={loading}
      />
      <StatTile
        label="Grid Status"
        // Not a number — nothing to tween, and a status word must switch
        // instantly rather than appear to drift between states.
        value={activeAlerts > 0 || devicesOnline < devicesTotal ? 'Degraded' : 'Normal'}
        state={activeAlerts > 0 ? 'critical' : devicesOnline < devicesTotal ? 'warning' : 'normal'}
        loading={loading}
      />
    </div>
    </div>
  );
}
