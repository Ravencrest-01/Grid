import { cn } from '@/lib/cn';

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
    <div className="flex bg-surface-sunken rounded-sm p-0.5 w-fit" role="group" aria-label="Time range">
      {RANGES.map((range) => (
        <button
          key={range.value}
          className={cn(
            'bg-transparent border-none text-secondary-foreground text-sm px-3 py-1 rounded-sm cursor-pointer transition-colors duration-fast hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed',
            value === range.value && 'bg-surface-raised text-foreground shadow-sm font-medium'
          )}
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
