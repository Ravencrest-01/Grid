import React, { useState } from 'react';
import { Toggle } from '@/components/created/ui';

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
    <div className="flex flex-col gap-4 w-full h-full">
      <header className="flex items-center justify-between">
        <div className="flex items-baseline gap-2">
          <h3 className="text-base font-semibold text-foreground m-0">{title}</h3>
          {unit && <span className="text-sm text-secondary-foreground">({unit})</span>}
        </div>
        <div className="flex items-center gap-4">
          {legend && <div className="flex items-center gap-2">{legend}</div>}
          {tableView && (
            <Toggle
              pressed={showTable}
              onChange={setShowTable}
              label={showTable ? 'Show chart view' : 'Show table view'}
            >
              <span aria-hidden="true" className="text-sm">
                {showTable ? '📈' : '▦'}
              </span>
            </Toggle>
          )}
        </div>
      </header>
      
      <div className="flex-1 min-h-0 w-full relative">
        {showTable && tableView ? tableView : children}
      </div>
    </div>
  );
}
