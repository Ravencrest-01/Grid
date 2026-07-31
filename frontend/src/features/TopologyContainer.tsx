import { useEffect, useState, useMemo } from 'react';
import { TopologyMap } from '@/components/created/grid/TopologyMap';
import type { TopologySubstation } from '@/components/created/grid/TopologyMap';
import { NodeDrawer } from '@/components/created/grid/NodeDrawer';
import { DeviceCommandPalette } from '@/components/created/grid/DeviceCommandPalette';
import { getSubstations, getDevices, getLatestReading } from '@/lib/api';
import type { Substation, Device, ReadingFrame } from '@/types/api';
import { useTelemetryStore } from '@/store/telemetry';

export interface TopologyContainerProps {
  selectedSubstationId?: number | null;
  onSubstationSelect?: (id: number | null) => void;
}

export function TopologyContainer({ selectedSubstationId, onSubstationSelect }: TopologyContainerProps) {
  const [substations, setSubstations] = useState<Substation[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);

  // Drawer state
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  const [nodeDetails, setNodeDetails] = useState<ReadingFrame | null>(null);
  const [nodeLoading, setNodeLoading] = useState(false);

  const liveDevices = useTelemetryStore((state) => state.devices);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getSubstations(controller.signal),
      getDevices({}, controller.signal),
    ])
      .then(([subs, devs]) => {
        setSubstations(subs);
        setDevices(devs);
        setLoading(false);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          console.error('Failed to load topology', err);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  // Fetch node details when a node is selected
  useEffect(() => {
    if (selectedNodeId === null) return;
    
    let active = true;
    setNodeLoading(true);
    const controller = new AbortController();

    getLatestReading(selectedNodeId, controller.signal)
      .then((reading) => {
        if (active) {
          setNodeDetails(reading);
          setNodeLoading(false);
        }
      })
      .catch((err) => {
        if (active && !controller.signal.aborted) {
          console.error('Failed to fetch node details', err);
          setNodeDetails(null);
          setNodeLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedNodeId]);

  const topology = useMemo(() => {
    const map = new Map<number, TopologySubstation>();
    for (const sub of substations) {
      map.set(sub.id, { id: sub.id, name: sub.name, devices: [] });
    }

    for (const dev of devices) {
      const sub = map.get(dev.substation_id);
      if (sub) {
        // liveHealth overrides static API health
        const liveHealth = liveDevices[dev.id]?.health;
        sub.devices.push({
          id: dev.id,
          label: dev.label,
          health: liveHealth || (dev.status === 'online' ? 'normal' : 'offline'),
        });
      }
    }

    return Array.from(map.values());
  }, [substations, devices, liveDevices]);

  // Try to find the static device info for the drawer
  const selectedDevice = useMemo(() => {
    return devices.find(d => d.id === selectedNodeId);
  }, [devices, selectedNodeId]);


  // The live tail for the drawer's charts. This is container work: NodeDrawer is
  // presentational and may not touch the store (COMPONENTS.md §2 rule 1).
  const liveDevice = useTelemetryStore((state) =>
    selectedNodeId !== null ? state.devices[selectedNodeId] : null,
  );
  const drawerLiveData = useMemo(() => {
    if (!liveDevice) return [];
    const ts = liveDevice.activePowerKw.toArray();
    const v = liveDevice.voltageV.toArray();
    const c = liveDevice.currentA.toArray();
    const hz = liveDevice.frequencyHz.toArray();
    const pf = liveDevice.powerFactor.toArray();
    return ts.map((point, i) => ({
      ts: point.ts,
      active_power_kw: point.val,
      voltage_v: v[i]?.val ?? 0,
      current_a: c[i]?.val ?? 0,
      frequency_hz: hz[i]?.val ?? 0,
      power_factor: pf[i]?.val ?? 0,
    }));
  }, [liveDevice]);

  return (
    <>
      <TopologyMap
        substations={topology}
        loading={loading}
        onNodeClick={(id) => setSelectedNodeId(id)}
        selectedSubstationId={selectedSubstationId}
        onSubstationClick={onSubstationSelect}
      />
      <NodeDrawer
        open={selectedNodeId !== null}
        onClose={() => setSelectedNodeId(null)}
        deviceId={selectedNodeId}
        label={selectedDevice?.label}
        health={nodeDetails?.status || (selectedDevice?.status === 'online' ? 'normal' : 'offline')}
        loading={nodeLoading}
        metrics={nodeDetails?.metrics}
        liveData={drawerLiveData}
      />
      <DeviceCommandPalette 
        devices={devices} 
        onSelect={(id) => setSelectedNodeId(id)} 
      />
    </>
  );
}
