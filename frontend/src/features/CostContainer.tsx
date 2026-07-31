import { useEffect, useState, useMemo } from 'react';
import { getTariffs, simulateCost } from '@/lib/api';
import type { Tariff, CostSimulation } from '@/types/api';
import { SavingsBar } from '@/components/created/charts/SavingsBar';
import { Badge, Select, Slider } from '@/components/created/ui';


export interface CostContainerProps {
  substationId?: number | null;
}

export function CostContainer({ substationId }: CostContainerProps) {
  const [tariffs, setTariffs] = useState<Tariff[]>([]);
  const [selectedTariffId, setSelectedTariffId] = useState<number | null>(null);
  const [shiftPct, setShiftPct] = useState(15);
  const [simulation, setSimulation] = useState<CostSimulation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load tariffs on mount
  useEffect(() => {
    let active = true;
    getTariffs()
      .then((data) => {
        if (active) {
          setTariffs(data);
          if (data.length > 0 && !selectedTariffId) {
            setSelectedTariffId(data[0].id);
          }
        }
      })
      .catch((err) => {
        if (active) console.error('Failed to load tariffs', err);
      });
    return () => { active = false; };
  }, [selectedTariffId]);

  // Run simulation when inputs change
  useEffect(() => {
    // The API scopes a simulation to a device or a substation and 422s without
    // one, so don't fire a request that cannot succeed — prompt for a scope.
    if (!substationId) {
      setSimulation(null)
      setError(null)
      setLoading(false)
      return
    }

    let active = true;
    setLoading(true);
    setError(null);

    const controller = new AbortController();

    // Default simulation range to last 24h
    const fromTime = new Date();
    fromTime.setDate(fromTime.getDate() - 1);
    
    // Simulate cost API call
    simulateCost({
      tariff_id: selectedTariffId ?? 0,
      substation_id: substationId,
      shift_pct: shiftPct,
      from: fromTime.toISOString(),
    }, controller.signal)
      .then((data) => {
        if (active) {
          setSimulation(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active && !controller.signal.aborted) {
          console.error('Failed to simulate cost', err);
          setError(err.message || 'Simulation failed');
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedTariffId, substationId, shiftPct]);

  const activeTariff = useMemo(() => 
    tariffs.find(t => t.id === selectedTariffId), 
  [tariffs, selectedTariffId]);

  return (
    <div className="flex flex-col gap-8 w-full">
      <div className="flex flex-col gap-6 pb-6 border-b border-border">
        <div className="flex flex-col gap-2">
          {tariffs.length > 0 ? (
            <Select
              label="Tariff Structure"
              value={selectedTariffId}
              onChange={setSelectedTariffId}
              options={tariffs.map((t) => ({
                value: t.id,
                label: `${t.name} (${t.currency} ${t.rate_per_kwh}/kWh)`,
              }))}
            />
          ) : (
            <div className="text-sm text-muted-foreground px-4 py-3 bg-surface-sunken rounded-sm">
              Priced on the published day-ahead curve for this zone — no fixed
              tariff applies.
            </div>
          )}
          {activeTariff && (
            <div className="flex gap-2 mt-1">
              <Badge tone="warning">Peak: {activeTariff.peak_start.slice(0, 5)} - {activeTariff.peak_end.slice(0, 5)}</Badge>
              <Badge tone="critical">{activeTariff.peak_multiplier}x Multiplier</Badge>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <Slider
            label="Load Shift Target"
            value={shiftPct}
            min={0}
            max={50}
            step={5}
            onChange={setShiftPct}
            disabled={loading}
          />
          <p className="text-xs text-muted-foreground m-0">
            Simulate the financial impact of shifting peak load to off-peak hours.
          </p>
        </div>
      </div>

      <div className="min-h-30 flex flex-col justify-center">
        {error ? (
          <div className="text-center text-sm text-status-critical p-6 bg-surface-sunken rounded-sm">{error}</div>
        ) : loading && !simulation ? (
          <div className="text-center text-sm text-muted-foreground p-6 bg-surface-sunken rounded-sm">Running simulation...</div>
        ) : simulation ? (
          <SavingsBar
            baselineCost={simulation.baseline_cost}
            shiftedCost={simulation.shifted_cost}
            savings={simulation.savings}
            savingsPct={simulation.savings_pct}
            currency={simulation.currency}
          />
        ) : (
          <div className="text-center text-sm text-muted-foreground p-6 bg-surface-sunken rounded-sm">
            {substationId
              ? 'No prices published for this zone yet — run the poller with --price-days'
              : 'Select a substation on the topology map to simulate its cost'}
          </div>
        )}
      </div>
    </div>
  );
}
