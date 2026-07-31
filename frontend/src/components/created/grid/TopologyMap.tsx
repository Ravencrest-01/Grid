import type { NodeHealth } from '@/types/api';
import { NodeTile } from './NodeTile';
import styles from './TopologyMap.module.css';

export interface TopologyDevice {
  id: number;
  label: string;
  health: NodeHealth;
}

export interface TopologySubstation {
  id: number;
  name: string;
  devices: TopologyDevice[];
}

export interface TopologyMapProps {
  substations: TopologySubstation[];
  onNodeClick?: (id: number) => void;
  loading?: boolean;
  selectedSubstationId?: number | null;
  onSubstationClick?: (id: number) => void;
}

export function TopologyMap({ 
  substations, 
  onNodeClick, 
  loading,
  selectedSubstationId,
  onSubstationClick
}: TopologyMapProps) {
  if (loading) {
    return (
      <div className={styles.loadingState}>
        <div className={styles.spinner} />
      </div>
    );
  }

  if (substations.length === 0) {
    return <div className={styles.emptyState}>No topology data available.</div>;
  }

  return (
    <div className={styles.container}>
      {substations.map((sub) => (
        <div 
          key={sub.id} 
          className={`${styles.substationGroup} ${selectedSubstationId === sub.id ? styles.selected : ''}`}
        >
          <h3 
            className={styles.substationName}
            onClick={() => onSubstationClick?.(sub.id)}
            role={onSubstationClick ? "button" : undefined}
            tabIndex={onSubstationClick ? 0 : undefined}
          >
            {sub.name}
          </h3>
          <div className={styles.grid}>
            {sub.devices.map((device) => (
              <NodeTile
                key={device.id}
                id={device.id}
                label={device.label}
                health={device.health}
                onClick={onNodeClick}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
