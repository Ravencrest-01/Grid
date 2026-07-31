import React from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/imported/shadcn/ui/table';
import { cn } from '@/lib/cn';

export interface Column<T> {
  header: string;
  accessor: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  keyExtractor: (row: T) => string | number;
}

export function DataTable<T>({ columns, rows, keyExtractor }: DataTableProps<T>) {
  if (rows.length === 0) {
    return <div className="text-center p-8 text-muted-foreground text-sm">No data available</div>;
  }

  return (
    <div className="w-full h-full overflow-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((col, idx) => (
              <TableHead
                key={idx}
                className={cn(col.align === 'right' && 'text-right')}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={keyExtractor(row)}>
              {columns.map((col, idx) => (
                <TableCell
                  key={idx}
                  className={cn(col.align === 'right' && 'text-right')}
                >
                  {col.accessor(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
