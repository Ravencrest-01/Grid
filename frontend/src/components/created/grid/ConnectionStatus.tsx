import { cn } from '@/lib/cn';

export interface ConnectionStatusProps {
  status: 'connecting' | 'connected' | 'disconnected';
}

export function ConnectionStatus({ status }: ConnectionStatusProps) {
  let label = 'Offline';
  let dotClass = 'bg-status-offline';

  if (status === 'connected') {
    label = 'Live';
    dotClass = 'bg-status-normal';
  } else if (status === 'connecting') {
    label = 'Reconnecting...';
    dotClass = 'bg-status-warning animate-pulse';
  }

  return (
    <div className="flex items-center gap-2 px-3 py-1 bg-surface-overlay border border-border rounded-sm">
      <div className={cn('w-2 h-2 rounded-full', dotClass)} />
      <span className="text-sm text-foreground font-medium">{label}</span>
    </div>
  );
}
