import { useState } from 'react';
import type { Alert } from '@/types/api';
import { formatRelative } from '@/lib/format';
import { Badge } from '@/components/created/ui';
import { cn } from '@/lib/cn';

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
      className={cn(
        'flex justify-between items-center px-4 py-3 bg-surface-page border border-border rounded-md transition-opacity duration-fast',
        alert.status !== 'open' && 'opacity-60',
        isNew && 'animate-alert-arrive'
      )}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <Badge tone={alert.severity === 'critical' ? 'critical' : alert.severity === 'warning' ? 'warning' : 'normal'}>
            {alert.alert_type}
          </Badge>
          <span className="text-xs text-muted-foreground">{formatRelative(alert.triggered_at)}</span>
        </div>
        <div className="text-sm text-foreground">
          {alert.message} (Device {alert.device_id})
        </div>
      </div>
      <div className="flex items-center">
        {alert.status === 'open' ? (
          <button 
            className="bg-transparent border border-border-strong text-foreground px-3 py-1 rounded-sm text-sm cursor-pointer transition-colors duration-fast hover:bg-surface-sunken disabled:opacity-50 disabled:cursor-not-allowed" 
            onClick={handleResolve}
            disabled={resolving}
          >
            {resolving ? 'Resolving...' : 'Resolve'}
          </button>
        ) : (
          <span className="text-sm text-muted-foreground">Resolved</span>
        )}
      </div>
    </div>
  );
}
