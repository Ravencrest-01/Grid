import React, { useState } from 'react';
import { Toggle } from '@/components/created/ui';
import styles from './ChartFrame.module.css';

export interface ChartFrameProps {
  title: string;
  unit?: string;
  legend?: React.ReactNode;
  tableView?: React.ReactNode;
  children: React.ReactNode; // The chart itself
}

export function ChartFrame({ title, unit, legend, tableView, children }: ChartFrameProps) {
  const [showTable, setShowTable] = useState(false);

  return (
    <div className={styles.frame}>
      <header className={styles.header}>
        <div className={styles.titleGroup}>
          <h3 className={styles.title}>{title}</h3>
          {unit && <span className={styles.unit}>({unit})</span>}
        </div>
        <div className={styles.actions}>
          {legend && <div className={styles.legend}>{legend}</div>}
          {tableView && (
            <Toggle
              pressed={showTable}
              onChange={setShowTable}
              label={showTable ? 'Show chart view' : 'Show table view'}
            >
              <span aria-hidden="true" className={styles.toggleIcon}>
                {showTable ? '📈' : '▦'}
              </span>
            </Toggle>
          )}
        </div>
      </header>
      
      <div className={styles.content}>
        {showTable && tableView ? tableView : children}
      </div>
    </div>
  );
}
