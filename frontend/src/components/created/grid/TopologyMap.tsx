import type { NodeHealth } from '@/types/api';
import { NodeTile } from './NodeTile';
import styles from './TopologyMap.module.css';
import { motion, AnimatePresence } from 'motion/react';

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
  onSubstationClick?: (id: number | null) => void;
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

  const isAllGridsActive = selectedSubstationId === null || selectedSubstationId === undefined;
  const activeSubstation = substations.find(s => s.id === selectedSubstationId);
  const isFirstTabActive = isAllGridsActive;

  return (
    <div className={styles.container}>
      <div className={styles.tabsContainer}>
        <button
          key="tab-all-grids"
          className={`${styles.tab} ${isAllGridsActive ? styles.tabActive : ''}`}
          onClick={() => onSubstationClick?.(null)}
        >
          All Grids
        </button>
        {substations.map((sub) => {
          const isActive = selectedSubstationId === sub.id;
          return (
            <button
              key={`tab-${sub.id}`}
              className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}
              onClick={() => onSubstationClick?.(sub.id)}
            >
              {sub.name}
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={isAllGridsActive ? 'all-grids' : `window-${activeSubstation?.id}`}
          className={`${styles.browserWindow} ${isFirstTabActive ? styles.firstTabActive : ''}`}
          initial={{ opacity: 0, y: -5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -5, transition: { duration: 0.15 } }}
          transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
        >
          {isAllGridsActive ? (
            <div className={styles.allGridsContainer}>
              {substations.map((sub) => (
                <div 
                  key={`squircle-${sub.id}`} 
                  className={styles.squircle}
                  onClick={() => onSubstationClick?.(sub.id)}
                >
                  <h4 className={styles.squircleTitle}>{sub.name}</h4>
                  <div className={styles.miniGrid}>
                    {sub.devices.map(device => (
                      <div 
                        key={`minidot-${device.id}`}
                        className={`${styles.miniDot} ${styles[device.health] || styles.offline}`}
                        title={`${device.label} - ${device.health}`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : activeSubstation ? (
            <>
              <div className={styles.windowHeader}>
                <h3 className={styles.windowTitle}>
                  {activeSubstation.name}
                </h3>
              </div>
              
              <motion.div 
                className={styles.grid}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.05 }}
              >
                {activeSubstation.devices.map((device) => (
                  <NodeTile
                    key={device.id}
                    id={device.id}
                    label={device.label}
                    health={device.health}
                    onClick={onNodeClick}
                  />
                ))}
              </motion.div>
            </>
          ) : null}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

