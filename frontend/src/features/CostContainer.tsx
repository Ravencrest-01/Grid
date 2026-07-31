import { useEffect, useState, useMemo } from 'react';
import { getTariffs, simulateCost } from '@/lib/api';
import type { Tariff, CostSimulation } from '@/types/api';
import { SavingsBar } from '@/components/created/charts/SavingsBar';
import { Badge, Select, Slider } from '@/components/created/ui';
import styles from './CostContainer.module.css';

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
    if (!selectedTariffId || !substationId) {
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
      tariff_id: selectedTariffId,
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
    <div className={styles.container}>
      <div className={styles.controls}>
        <div className={styles.tariffSelect}>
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
            <div className={styles.emptyText}>No tariffs available</div>
          )}
          {activeTariff && (
            <div className={styles.tariffDetails}>
              <Badge tone="warning">Peak: {activeTariff.peak_start.slice(0, 5)} - {activeTariff.peak_end.slice(0, 5)}</Badge>
              <Badge tone="critical">{activeTariff.peak_multiplier}x Multiplier</Badge>
            </div>
          )}
        </div>

        <div className={styles.sliderControl}>
          <Slider
            label="Load Shift Target"
            value={shiftPct}
            min={0}
            max={50}
            step={5}
            onChange={setShiftPct}
            disabled={!selectedTariffId || loading}
          />
          <p className={styles.helpText}>
            Simulate the financial impact of shifting peak load to off-peak hours.
          </p>
        </div>
      </div>

      <div className={styles.results}>
        {error ? (
          <div className={styles.error}>{error}</div>
        ) : loading && !simulation ? (
          <div className={styles.loading}>Running simulation...</div>
        ) : simulation ? (
          <SavingsBar
            baselineCost={simulation.baseline_cost}
            shiftedCost={simulation.shifted_cost}
            savings={simulation.savings}
            savingsPct={simulation.savings_pct}
            currency={simulation.currency}
          />
        ) : (
          <div className={styles.emptyText}>
            {substationId
              ? 'Select a tariff to see simulation'
              : 'Select a substation on the topology map to simulate its cost'}
          </div>
        )}
      </div>
    </div>
  );
}
