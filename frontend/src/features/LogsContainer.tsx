import { useTelemetryStore } from '@/store/telemetry';
import { DeviceLogs } from '@/components/created/grid/DeviceLogs';

export function LogsContainer() {
  const logs = useTelemetryStore((state) => state.logs);
  return <DeviceLogs logs={logs} />;
}
