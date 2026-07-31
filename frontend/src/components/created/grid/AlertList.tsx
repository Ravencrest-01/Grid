import { ScrollArea } from '@/components/created/ui';
import type { Alert } from '@/types/api';
import { AlertItem } from './AlertItem';
import styles from './AlertList.module.css';

export interface AlertListProps {
  alerts: Alert[];
  onResolve?: (id: number) => void;
  loading?: boolean;
}

export function AlertList({ alerts, onResolve, loading }: AlertListProps) {
  if (loading && alerts.length === 0) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div className={styles.empty}>
        No alerts at this time.
      </div>
    );
  }

  return (
    // The rail is the one region that reliably overflows — an active grid
    // accumulates alerts faster than the viewport grows. Scroll inside the box
    // rather than letting the page grow, with a themed scrollbar instead of the
    // platform's (which stays light in dark mode on Windows).
    <ScrollArea maxHeight="var(--gs-alerts-max-height)">
      <div className={styles.list}>
        {alerts.map((alert) => (
          <AlertItem
            key={alert.id}
            alert={alert}
            onResolve={onResolve}
            // The store stamps socket-delivered alerts with a negative id, so a
            // negative id means "arrived while the operator was watching" — the
            // ones worth flashing. Rows from the initial fetch carry real ids
            // and stay still. Critical only; flashing every warning would make
            // the rail noise.
            isNew={alert.id < 0 && alert.severity === 'critical'}
          />
        ))}
      </div>
    </ScrollArea>
  );
}
