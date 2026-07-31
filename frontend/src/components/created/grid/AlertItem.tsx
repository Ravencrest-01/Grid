import { useState } from 'react';
import type { Alert } from '@/types/api';
import { formatRelative } from '@/lib/format';
import { Badge } from '@/components/created/ui';
import styles from './AlertItem.module.css';

export interface AlertItemProps {
  alert: Alert;
  onResolve?: (id: number) => void;
  /** Arrived while the operator was watching — flash once to draw the eye. */
  isNew?: boolean;
}

export function AlertItem({ alert, onResolve, isNew }: AlertItemProps) {
  const [resolving, setResolving] = useState(false);

  const handleResolve = () => {
    if (resolving || alert.status !== 'open') return;
    setResolving(true);
    onResolve?.(alert.id);
  };

  return (
    <div
      className={[
        styles.item,
        alert.status !== 'open' ? styles.resolved : '',
        isNew ? styles.arriving : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className={styles.main}>
        <div className={styles.header}>
          <Badge tone={alert.severity === 'critical' ? 'critical' : alert.severity === 'warning' ? 'warning' : 'normal'}>
            {alert.alert_type}
          </Badge>
          <span className={styles.time}>{formatRelative(alert.triggered_at)}</span>
        </div>
        <div className={styles.message}>
          {alert.message} (Device {alert.device_id})
        </div>
      </div>
      <div className={styles.actions}>
        {alert.status === 'open' ? (
          <button 
            className={styles.resolveButton} 
            onClick={handleResolve}
            disabled={resolving}
          >
            {resolving ? 'Resolving...' : 'Resolve'}
          </button>
        ) : (
          <span className={styles.resolvedText}>Resolved</span>
        )}
      </div>
    </div>
  );
}
