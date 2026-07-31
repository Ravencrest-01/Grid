import type { NodeHealth } from '@/types/api';
import styles from './NodeTile.module.css';

export interface NodeTileProps {
  id: number;
  label: string;
  health: NodeHealth;
  onClick?: (id: number) => void;
}

const HealthIcon = ({ health }: { health: NodeHealth }) => {
  switch (health) {
    case 'normal':
      return <span aria-hidden="true" className={styles.icon}>✓</span>;
    case 'warning':
      return <span aria-hidden="true" className={styles.icon}>!</span>;
    case 'critical':
      return <span aria-hidden="true" className={styles.icon}>✕</span>;
    case 'offline':
      return <span aria-hidden="true" className={styles.icon}>—</span>;
  }
};

export function NodeTile({ id, label, health, onClick }: NodeTileProps) {
  return (
    <button 
      className={`${styles.tile} ${styles[health]}`} 
      onClick={() => onClick?.(id)}
      aria-label={`${label} (${health})`}
    >
      <div className={styles.iconWrapper}>
        <HealthIcon health={health} />
      </div>
      <span className={styles.label}>{label}</span>
    </button>
  );
}
