import { useEffect, useState } from 'react';
import { AlertList } from '@/components/created/grid/AlertList';
import { getAlerts, resolveAlert } from '@/lib/api';
import { useAlertsStore } from '@/store/alerts';

export function AlertsContainer() {
  const [loading, setLoading] = useState(true);
  const alerts = useAlertsStore((state) => state.alerts);
  const setAlerts = useAlertsStore((state) => state.setAlerts);
  const resolveAlertOpt = useAlertsStore((state) => state.resolveAlertOpt);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    getAlerts({}, controller.signal)
      .then((data) => {
        if (active) {
          setAlerts(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active && !controller.signal.aborted) {
          console.error('Failed to load alerts', err);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [setAlerts]);

  const handleResolve = async (id: number) => {
    // Optimistic UI update
    resolveAlertOpt(id);
    
    // If it's a real DB alert (id > 0), call the backend
    if (id > 0) {
      try {
        await resolveAlert(id);
      } catch (err) {
        console.error('Failed to resolve alert on backend', err);
        // We could revert the optimistic update here if needed
      }
    }
  };

  return <AlertList alerts={alerts} loading={loading} onResolve={handleResolve} />;
}
