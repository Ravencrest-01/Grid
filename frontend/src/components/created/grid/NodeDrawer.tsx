import { Drawer } from '@/components/created/ui/Drawer';
import { StatTile } from '@/components/created/ui/StatTile';
import { Badge } from '@/components/created/ui';
import type { NodeHealth, Alert, Metrics } from '@/types/api';
import { formatPower, formatVolts, formatAmps, formatHz, formatPowerFactor, formatDateTime } from '@/lib/format';
import { LiveCharts } from './LiveCharts';
import type { DataPoint } from './LiveCharts';
import styles from './NodeDrawer.module.css';

export interface NodeDrawerProps {
  open: boolean;
  onClose: () => void;
  deviceId: number | null;
  label?: string;
  health?: NodeHealth;
  loading?: boolean;
  metrics?: Metrics;
  alerts?: Alert[];
  /** Live tail for the charts, assembled by the container.
   *  Read from the store here originally, which made this component fetch
   *  its own data and broke the rule that keeps components/ liftable. */
  liveData?: DataPoint[];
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
  liveData = [],
}: NodeDrawerProps) {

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
      className="sm:max-w-4xl w-full p-6 flex flex-col"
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
                  {/* A tile is shown only for a metric this source measures.
                      Rendering "0 V" for a national generation feed states a
                      measurement that was never taken. */}
                  {currentMetrics.active_power_kw != null && (
                    <StatTile
                      label="Power"
                      value={formatPower(currentMetrics.active_power_kw).value}
                      unit={formatPower(currentMetrics.active_power_kw).unit}
                    />
                  )}
                  {currentMetrics.voltage_v != null && (
                    <StatTile label="Voltage" value={formatVolts(currentMetrics.voltage_v)} />
                  )}
                  {currentMetrics.current_a != null && (
                    <StatTile label="Current" value={formatAmps(currentMetrics.current_a)} />
                  )}
                  {currentMetrics.frequency_hz != null && (
                    <StatTile label="Frequency" value={formatHz(currentMetrics.frequency_hz)} />
                  )}
                  {currentMetrics.power_factor != null && (
                    <StatTile label="Power Factor" value={formatPowerFactor(currentMetrics.power_factor)} />
                  )}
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
