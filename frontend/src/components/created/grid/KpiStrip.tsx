import { useCallback } from 'react';
import { AnimatedNumber, StatTile } from '@/components/created/ui';
import { Sparkline } from '@/components/created/charts/Sparkline';
import { formatPower } from '@/lib/format';
import styles from './KpiStrip.module.css';

export interface KpiStripProps {
  totalLoadKw: number;
  peakLoadKwToday: number;
  devicesOnline: number;
  devicesTotal: number;
  activeAlerts: number;
  loading: boolean;
  loadHistory?: { ts: string; val: number }[];
}

export function KpiStrip({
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

  return (
    <div className={styles.strip}>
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
  );
}
