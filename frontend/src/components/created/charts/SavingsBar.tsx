import { formatMoney } from '@/lib/format';
import styles from './SavingsBar.module.css';

export interface SavingsBarProps {
  baselineCost: number;
  shiftedCost: number;
  savings: number;
  savingsPct: number;
  currency: string;
}

export function SavingsBar({ baselineCost, shiftedCost, savings, savingsPct, currency }: SavingsBarProps) {
  // If shifted > baseline, it's a cost increase, not savings. (Our API might return negative savings)
  const isIncrease = savings < 0;
  const absSavings = Math.abs(savings);
  
  // To visualize, we'll draw a bar representing the total (max of baseline or shifted)
  const max = Math.max(baselineCost, shiftedCost);
  const baselineWidth = max > 0 ? (baselineCost / max) * 100 : 0;
  const shiftedWidth = max > 0 ? (shiftedCost / max) * 100 : 0;

  return (
    <div className={styles.container}>
      <div className={styles.metricsRow}>
        <div className={styles.metric}>
          <span className={styles.label}>Baseline Cost</span>
          <span className={styles.value}>{formatMoney(baselineCost, currency)}</span>
        </div>
        <div className={styles.metric}>
          <span className={styles.label}>Shifted Cost</span>
          <span className={styles.value}>{formatMoney(shiftedCost, currency)}</span>
        </div>
        <div className={`${styles.metric} ${styles.alignRight}`}>
          <span className={styles.label}>{isIncrease ? 'Additional Cost' : 'Savings'}</span>
          <span className={`${styles.value} ${isIncrease ? styles.negative : styles.positive}`}>
            {isIncrease ? '+' : '-'}{formatMoney(absSavings, currency)} ({isIncrease ? '+' : ''}{savingsPct.toFixed(1)}%)
          </span>
        </div>
      </div>

      <div className={styles.chartArea}>
        <div className={styles.barContainer}>
          <div className={styles.barLabel}>Baseline</div>
          <div className={styles.barTrack}>
            <div 
              className={`${styles.barFill} ${styles.baseline}`} 
              style={{ width: `${baselineWidth}%` }}
            />
          </div>
        </div>
        <div className={styles.barContainer}>
          <div className={styles.barLabel}>Shifted</div>
          <div className={styles.barTrack}>
            <div 
              className={`${styles.barFill} ${styles.shifted}`} 
              style={{ width: `${shiftedWidth}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
