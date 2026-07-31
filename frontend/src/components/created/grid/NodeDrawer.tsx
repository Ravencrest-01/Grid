import { Drawer } from '@/components/created/ui/Drawer';
import { StatTile } from '@/components/created/ui/StatTile';
import { Badge } from '@/components/created/ui';
import type { NodeHealth, Alert } from '@/types/api';
import { formatPower, formatVolts, formatAmps, formatHz, formatPowerFactor, formatDateTime } from '@/lib/format';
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
  return (
    // The panel draws its own header, so the Drawer's title stays visually
    // hidden — but it must still name this device, since it is what a screen
    // reader announces when the dialog opens.
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      title={label || `Device ${deviceId}`}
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
              {metrics ? (
                <div className={styles.metricsGrid}>
                  <StatTile label="Power" value={formatPower(metrics.active_power_kw).value} unit={formatPower(metrics.active_power_kw).unit} />
                  <StatTile label="Voltage" value={formatVolts(metrics.voltage_v)} />
                  <StatTile label="Current" value={formatAmps(metrics.current_a)} />
                  <StatTile label="Frequency" value={formatHz(metrics.frequency_hz)} />
                  <StatTile label="Power Factor" value={formatPowerFactor(metrics.power_factor)} />
                </div>
              ) : (
                <div className={styles.empty}>No recent metrics</div>
              )}
            </section>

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
