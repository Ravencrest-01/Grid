import { Drawer } from '@/components/created/ui/Drawer';
import { StatTile } from '@/components/created/ui/StatTile';
import { Badge } from '@/components/created/ui';
import type { NodeHealth, Alert } from '@/types/api';
import { formatPower, formatVolts, formatAmps, formatHz, formatPowerFactor, formatDateTime } from '@/lib/format';
import { useTelemetryStore } from '@/store/telemetry';
import { LiveCharts } from './LiveCharts';
import type { DataPoint } from './LiveCharts';
import { useMemo } from 'react';
import styles from './NodeDrawer.module.css';

export interface NodeDrawerProps {
  open: boolean;
  onClose: () => void;
  deviceId: number | null;
  label?: string;
  health?: NodeHealth;
  loading?: boolean;
  metrics?: {
    active_power_kw: number;
    voltage_v: number;
    current_a: number;
    frequency_hz: number;
    power_factor: number;
  };
  alerts?: Alert[];
}

export function NodeDrawer({
  open,
  onClose,
  deviceId,
  label,
  health,
  loading,
  metrics,
  alerts = [],
}: NodeDrawerProps) {
  const liveDevice = useTelemetryStore((state) => deviceId !== null ? state.devices[deviceId] : null);

  const liveData = useMemo(() => {
    if (!liveDevice) return [];
    
    const tsArray = liveDevice.activePowerKw.toArray();
    const vArray = liveDevice.voltageV.toArray();
    const cArray = liveDevice.currentA.toArray();
    const hzArray = liveDevice.frequencyHz.toArray();
    const pfArray = liveDevice.powerFactor.toArray();
    
    const count = tsArray.length;
    const points: DataPoint[] = [];
    
    for (let i = 0; i < count; i++) {
      points.push({
        ts: tsArray[i].ts,
        active_power_kw: tsArray[i].val,
        voltage_v: vArray[i]?.val ?? 0,
        current_a: cArray[i]?.val ?? 0,
        frequency_hz: hzArray[i]?.val ?? 0,
        power_factor: pfArray[i]?.val ?? 0,
      });
    }
    return points;
  }, [liveDevice]);

  const currentMetrics = liveData.length > 0 ? liveData[liveData.length - 1] : metrics;

  return (
    // The panel draws its own header, so the Drawer's title stays visually
    // hidden — but it must still name this device, since it is what a screen
    // reader announces when the dialog opens.
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      title={label || `Device ${deviceId}`}
      className="sm:max-w-4xl w-[95vw] sm:w-[85vw] p-6 flex flex-col"
    >
      <div className={styles.header}>
        <h2 className={styles.title}>{label || `Device ${deviceId}`}</h2>
        {health && <Badge tone={health}>{health.toUpperCase()}</Badge>}
      </div>

      <div className={styles.content}>
        {loading ? (
          <div className={styles.loading}>Loading details...</div>
        ) : (
          <>
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>Current Metrics</h3>
              {currentMetrics ? (
                <div className={styles.metricsGrid}>
                  <StatTile label="Power" value={formatPower(currentMetrics.active_power_kw).value} unit={formatPower(currentMetrics.active_power_kw).unit} />
                  <StatTile label="Voltage" value={formatVolts(currentMetrics.voltage_v)} />
                  <StatTile label="Current" value={formatAmps(currentMetrics.current_a)} />
                  <StatTile label="Frequency" value={formatHz(currentMetrics.frequency_hz)} />
                  <StatTile label="Power Factor" value={formatPowerFactor(currentMetrics.power_factor)} />
                </div>
              ) : (
                <div className={styles.empty}>No recent metrics</div>
              )}
            </section>

            {liveData.length > 0 && (
              <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Live Telemetry</h3>
                <div className="mt-4 pb-8 overflow-y-auto">
                  <LiveCharts data={liveData} live={true} />
                </div>
              </section>
            )}

            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>Recent Alerts</h3>
              {alerts.length > 0 ? (
                <ul className={styles.alertList}>
                  {alerts.map((alert) => (
                    <li key={alert.id} className={styles.alertItem}>
                      <Badge tone={alert.severity === 'critical' ? 'critical' : alert.severity === 'warning' ? 'warning' : 'normal'}>
                        {alert.alert_type}
                      </Badge>
                      <span className={styles.alertMessage}>{alert.message}</span>
                      <span className={styles.alertTime}>{formatDateTime(alert.triggered_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={styles.empty}>No alerts logged</div>
              )}
            </section>
          </>
        )}
      </div>
    </Drawer>
  );
}
