import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/cn';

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
    <div className="flex flex-col gap-6 w-full">
      <div className="grid grid-cols-3 gap-4 pb-4 border-b border-border">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-secondary-foreground uppercase font-semibold tracking-wide">Baseline Cost</span>
          <span className="text-lg text-foreground font-medium tabular-nums">{formatMoney(baselineCost, currency)}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-secondary-foreground uppercase font-semibold tracking-wide">Shifted Cost</span>
          <span className="text-lg text-foreground font-medium tabular-nums">{formatMoney(shiftedCost, currency)}</span>
        </div>
        <div className="flex flex-col gap-1 text-right items-end">
          <span className="text-xs text-secondary-foreground uppercase font-semibold tracking-wide">{isIncrease ? 'Additional Cost' : 'Savings'}</span>
          <span className={cn('text-lg font-medium tabular-nums', isIncrease ? 'text-status-critical' : 'text-status-normal')}>
            {isIncrease ? '+' : '-'}{formatMoney(absSavings, currency)} ({isIncrease ? '+' : ''}{savingsPct.toFixed(1)}%)
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-4">
          <div className="w-16 text-sm text-secondary-foreground font-medium">Baseline</div>
          <div className="flex-1 h-3 bg-surface-sunken rounded-full overflow-hidden">
            <div 
              className="h-full rounded-full duration-300 ease-in-out bg-muted-foreground" 
              style={{ width: `${baselineWidth}%`, transitionProperty: 'width' }}
            />
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="w-16 text-sm text-secondary-foreground font-medium">Shifted</div>
          <div className="flex-1 h-3 bg-surface-sunken rounded-full overflow-hidden">
            <div 
              className="h-full rounded-full duration-300 ease-in-out bg-series-3" 
              style={{ width: `${shiftedWidth}%`, transitionProperty: 'width' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
