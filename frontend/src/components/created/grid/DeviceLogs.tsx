import { ScrollArea } from '@/components/created/ui';
import type { LogEntry } from '@/store/telemetry';
import { formatDateTime } from '@/lib/format';
import { Badge } from '@/components/created/ui';

export interface DeviceLogsProps {
  logs: LogEntry[];
}

export function DeviceLogs({ logs }: DeviceLogsProps) {
  if (logs.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-24 text-muted-foreground text-sm bg-surface-sunken rounded-sm h-full flex-1">
        No state changes recorded yet.
      </div>
    );
  }

  return (
    <ScrollArea className="flex-1 min-h-0 w-full">
      <ul className="flex flex-col gap-2 w-full">
        {logs.map((log) => {
          const isWarning = log.message.includes('WARNING');
          const isCritical = log.message.includes('CRITICAL');
          const isOffline = log.message.includes('OFFLINE');
          const tone = isCritical ? 'critical' : isWarning ? 'warning' : isOffline ? 'offline' : 'normal';

          return (
            <li key={log.id} className="flex flex-col gap-1 text-sm bg-surface-overlay border border-border p-3 rounded-md min-w-0 max-w-full">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-medium truncate">dev_{log.deviceId.toString().padStart(3, '0')}</span>
                <span className="text-xs text-muted-foreground shrink-0">{formatDateTime(log.ts)}</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <Badge tone={tone}>{tone.toUpperCase()}</Badge>
                <span className="text-muted-foreground truncate" style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {log.message}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </ScrollArea>
  );
}
