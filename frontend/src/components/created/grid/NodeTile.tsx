import type { NodeHealth } from '@/types/api';
import { cn } from '@/lib/cn';

export interface NodeTileProps {
  id: number;
  label: string;
  health: NodeHealth;
  onClick?: (id: number) => void;
}

const HealthIcon = ({ health }: { health: NodeHealth }) => {
  switch (health) {
    case 'normal':
      return <span aria-hidden="true">✓</span>;
    case 'warning':
      return <span aria-hidden="true">!</span>;
    case 'critical':
      return <span aria-hidden="true">✕</span>;
    case 'offline':
      return <span aria-hidden="true">—</span>;
  }
};

const tileStyles = {
  normal: 'border-status-normal',
  warning: 'border-status-warning',
  critical: 'border-status-critical',
  offline: 'border-status-offline opacity-70',
};

const iconStyles = {
  normal: 'bg-status-normal text-primary-foreground',
  warning: 'bg-status-warning text-primary-foreground',
  critical: 'bg-status-critical text-primary-foreground',
  offline: 'bg-status-offline text-primary-foreground',
};

export function NodeTile({ id, label, health, onClick }: NodeTileProps) {
  return (
    <button 
      className={cn(
        'flex flex-col items-center justify-center gap-2 p-3 bg-surface-page border border-border rounded-md cursor-pointer transition-node duration-fast text-foreground w-full min-h-20 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
        tileStyles[health]
      )}
      onClick={() => onClick?.(id)}
      aria-label={`${label} (${health})`}
    >
      <div className={cn('flex items-center justify-center w-6 h-6 rounded-full font-bold', iconStyles[health])}>
        <HealthIcon health={health} />
      </div>
      <span className="text-xs text-center overflow-hidden text-ellipsis whitespace-nowrap max-w-full">{label}</span>
    </button>
  );
}
