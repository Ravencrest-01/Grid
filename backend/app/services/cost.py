from datetime import datetime
from zoneinfo import ZoneInfo

from .. import db
from ..schemas import CostSimulation, Tariff
from . import readings as readings_svc


def simulate_cost(tariff_id: int, shift_pct: float, frm: datetime, to: datetime, device_id: int | None = None, substation_id: int | None = None) -> CostSimulation:
    row = db.query_one("SELECT * FROM tariff WHERE id = %s", (tariff_id,))
    if not row:
        raise ValueError("Tariff not found")
    tariff = Tariff(**row)
    
    actual_substation_id = substation_id
    if device_id:
        d_row = db.query_one("SELECT substation_id FROM device WHERE id = %s", (device_id,))
        if not d_row:
            raise ValueError(f"Device {device_id} not found")
        actual_substation_id = d_row["substation_id"]
        series_res = [readings_svc.series(device_id, frm, to, bucket="hour")]
    elif substation_id:
        s_row = db.query_one("SELECT id FROM substation WHERE id = %s", (substation_id,))
        if not s_row:
            raise ValueError(f"Substation {substation_id} not found")
        d_rows = db.query("SELECT id FROM device WHERE substation_id = %s", (substation_id,))
        series_res = [readings_svc.series(r["id"], frm, to, bucket="hour") for r in d_rows]
    else:
        raise ValueError("Must provide device_id or substation_id")
        
    total_kwh = 0.0
    baseline_cost = 0.0
    shifted_cost = 0.0
    peak_kwh = 0.0
    offpeak_kwh = 0.0
    
    tz = ZoneInfo(tariff.timezone)
    
    for series in series_res:
        for bucket in series.points:
            kwh = bucket.energy_kwh if bucket.energy_kwh else 0.0
            total_kwh += kwh
            
            ts_local = bucket.ts.astimezone(tz)
            ts_time = ts_local.time()
            
            if tariff.peak_start <= tariff.peak_end:
                is_peak = tariff.peak_start <= ts_time < tariff.peak_end
            else:
                is_peak = ts_time >= tariff.peak_start or ts_time < tariff.peak_end
                
            rate = float(tariff.rate_per_kwh)
            if is_peak:
                peak_kwh += kwh
                peak_rate = rate * float(tariff.peak_multiplier)
                baseline_cost += kwh * peak_rate
                
                shifted_cost += (kwh * (1.0 - shift_pct)) * peak_rate
                shifted_cost += (kwh * shift_pct) * rate
            else:
                offpeak_kwh += kwh
                baseline_cost += kwh * rate
                shifted_cost += kwh * rate
                
    savings = baseline_cost - shifted_cost
    savings_pct = (savings / baseline_cost * 100) if baseline_cost > 0 else 0.0
    peak_kwh_moved = peak_kwh * shift_pct
    
    sim = CostSimulation(
        device_id=device_id,
        substation_id=actual_substation_id,
        tariff_id=tariff_id,
        total_kwh=round(total_kwh, 2),
        peak_kwh=round(peak_kwh, 2),
        offpeak_kwh=round(offpeak_kwh, 2),
        shifted_cost=round(shifted_cost, 2),
        baseline_cost=round(baseline_cost, 2),
        savings=round(savings, 2),
        savings_pct=round(savings_pct, 2),
        peak_kwh_moved=round(peak_kwh_moved, 2),
        shift_pct=shift_pct,
        currency=tariff.currency
    )
    
    db.execute(
        """
        INSERT INTO cost_record (device_id, substation_id, tariff_id, period_start, period_end,
                                 total_kwh, baseline_cost, shifted_cost, savings)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (sim.device_id, sim.substation_id, sim.tariff_id, frm, to, sim.total_kwh, sim.baseline_cost, sim.shifted_cost, sim.savings)
    )
    
    return sim
