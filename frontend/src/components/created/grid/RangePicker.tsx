import styles from './RangePicker.module.css';

export type TimeRange = 'live' | '1h' | '24h' | '7d';

export interface RangePickerProps {
  value: TimeRange;
  onChange: (range: TimeRange) => void;
  disabled?: boolean;
}

const RANGES: { value: TimeRange; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: '1h', label: '1 Hour' },
  { value: '24h', label: '24 Hours' },
  { value: '7d', label: '7 Days' },
];

export function RangePicker({ value, onChange, disabled }: RangePickerProps) {
  return (
    <div className={styles.picker} role="group" aria-label="Time range">
      {RANGES.map((range) => (
        <button
          key={range.value}
          className={`${styles.button} ${value === range.value ? styles.active : ''}`}
          onClick={() => onChange(range.value)}
          disabled={disabled}
          aria-pressed={value === range.value}
        >
          {range.label}
        </button>
      ))}
    </div>
  );
}
