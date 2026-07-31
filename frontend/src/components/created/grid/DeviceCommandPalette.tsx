import { useState, useEffect } from 'react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/imported/shadcn/ui/command';
import type { Device } from '@/types/api';

export interface DeviceCommandPaletteProps {
  devices: Device[];
  onSelect: (deviceId: number) => void;
}

export function DeviceCommandPalette({ devices, onSelect }: DeviceCommandPaletteProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((open) => !open);
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search devices..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading="Devices">
          {devices.map((device) => (
            <CommandItem
              key={device.id}
              value={device.label}
              onSelect={() => {
                onSelect(device.id);
                setOpen(false);
              }}
            >
              <div className="flex items-center gap-2">
                <span className="font-medium">{device.label}</span>
                <span className="text-muted-foreground text-sm">
                  {device.device_type}
                </span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
