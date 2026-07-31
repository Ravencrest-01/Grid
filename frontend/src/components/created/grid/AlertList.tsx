import { ScrollArea, Spinner } from '@/components/created/ui';
import type { Alert } from '@/types/api';
import { AlertItem } from './AlertItem';


export interface AlertListProps {
  alerts: Alert[];
  onResolve?: (id: number) => void;
  loading?: boolean;
}

export function AlertList({ alerts, onResolve, loading }: AlertListProps) {
  if (loading && alerts.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-24">
        <Spinner size="md" />
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-24 text-muted-foreground text-sm bg-surface-sunken rounded-sm">
        No alerts at this time.
      </div>
    );
  }

  return (
    // The rail is the one region that reliably overflows.
    // It scales natively with the flex grid now.
    <ScrollArea className="flex-1 min-h-0">
      <div className="flex flex-col gap-3 w-full">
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
