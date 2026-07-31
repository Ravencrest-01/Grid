from datetime import datetime
from zoneinfo import ZoneInfo

from .. import db
from ..schemas import CostSimulation, Tariff
from . import readings as readings_svc


# --- real day-ahead pricing ---------------------------------------------------

def spot_curve(substation_id: int, frm: datetime, to: datetime) -> dict[datetime, float]:
    """Published price per hour for a zone, EUR/kWh, keyed by hour start."""
    rows = db.query(
        "SELECT date_trunc('hour', ts) AS h, avg(eur_mwh) AS eur_mwh FROM price "
        "WHERE substation_id = %s AND ts >= %s AND ts < %s GROUP BY 1",
        (substation_id, frm, to),
    )
    # EUR/MWh -> EUR/kWh. One conversion, at the boundary.
    return {r["h"]: float(r["eur_mwh"]) / 1000.0 for r in rows}


def bucket_kwh(bucket) -> float:
    """Energy for one hourly bucket, in kWh.

    Prefers the cumulative register when the source has one (a meter), because
    max-min is immune to gaps. A real grid feed publishes instantaneous power and
    no register, so energy is integrated instead: average kW over an hour is kWh.
    Returns 0.0 when neither is available rather than guessing.
    """
    if bucket.energy_kwh:
        return float(bucket.energy_kwh)
    if bucket.active_power_kw is not None:
        return float(bucket.active_power_kw)   # hourly bucket: kW x 1 h = kWh
    return 0.0


def simulate_on_spot(
    substation_id: int, series_res: list, shift_pct: float,
    frm: datetime, to: datetime, device_id: int | None,
) -> CostSimulation | None:
    """Cost against the real spot curve. None when the zone has no prices.

    There is no peak *window* here — there is a price for every hour, and the
    expensive hours are wherever they fall. Demand response moves consumption out
    of the dearest hours into the cheapest, which is the decision an operator
    actually faces. Measured on DE-LU, one day spanned EUR 1.38 to EUR 221.71/MWh.
    """
    curve = spot_curve(substation_id, frm, to)
    if not curve:
        return None

    hours: dict[datetime, float] = {}
    for series in series_res:
        for bucket in series.points:
            h = bucket.ts.replace(minute=0, second=0, microsecond=0)
            if h in curve:
                hours[h] = hours.get(h, 0.0) + bucket_kwh(bucket)

    if not hours:
        return None

    total_kwh = sum(hours.values())
    baseline_cost = sum(kwh * curve[h] for h, kwh in hours.items())

    # Split at the median price: "peak" is simply the dearer half of the period.
    prices = sorted(curve[h] for h in hours)
    median = prices[len(prices) // 2]
    peak_kwh = sum(kwh for h, kwh in hours.items() if curve[h] >= median)
    offpeak_kwh = total_kwh - peak_kwh

    # Move shift_pct of dear-hour energy to the cheapest hour actually observed.
    cheapest = min(curve[h] for h in hours)
    moved = peak_kwh * shift_pct
    shifted_cost = baseline_cost - sum(
        kwh * shift_pct * (curve[h] - cheapest)
        for h, kwh in hours.items()
        if curve[h] >= median
    )

    savings = baseline_cost - shifted_cost
    return CostSimulation(
        device_id=device_id,
        substation_id=substation_id,
        tariff_id=0,                      # 0 = priced on the real curve, not a tariff
        total_kwh=round(total_kwh, 2),
        peak_kwh=round(peak_kwh, 2),
        offpeak_kwh=round(offpeak_kwh, 2),
        baseline_cost=round(baseline_cost, 2),
        shifted_cost=round(shifted_cost, 2),
        savings=round(savings, 2),
        savings_pct=round((savings / baseline_cost * 100) if baseline_cost > 0 else 0.0, 2),
        peak_kwh_moved=round(moved, 2),
        shift_pct=shift_pct,
        currency="EUR",
    )


def simulate_cost(tariff_id: int, shift_pct: float, frm: datetime, to: datetime, device_id: int | None = None, substation_id: int | None = None) -> CostSimulation:
    """Price a period, preferring the real day-ahead curve.

    A published spot curve beats a fixed tariff with an invented peak window, so
    it wins whenever the zone has one. The tariff path stays for the simulator,
    which has no market behind it.
    """
    tariff = None
    if tariff_id:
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
        # Demand only. A zone publishes its consumption (the Load entity) and
        # its generation separately; summing both bills the zone for its own
        # output. Measured before this filter: 4.38 TWh over two days for
        # DE-LU, roughly double the real 2.5 TWh.
        d_rows = db.query(
            "SELECT id FROM device WHERE substation_id = %s AND device_type <> 'generation'",
            (substation_id,),
        )
        series_res = [readings_svc.series(r["id"], frm, to, bucket="hour") for r in d_rows]
    else:
        raise ValueError("Must provide device_id or substation_id")
        
    # Real prices first; fall back to the tariff only where none are published.
    spot = simulate_on_spot(actual_substation_id, series_res, shift_pct, frm, to, device_id)
    if spot is not None:
        _record(spot, frm, to)
        return spot

    if tariff is None:
        raise ValueError(
            "No published prices for this zone and no tariff given — "
            "run `python -m app.poller --price-days 2`"
        )

    total_kwh = 0.0
    baseline_cost = 0.0
    shifted_cost = 0.0
    peak_kwh = 0.0
    offpeak_kwh = 0.0
    
    tz = ZoneInfo(tariff.timezone)
    
    for series in series_res:
        for bucket in series.points:
            kwh = bucket_kwh(bucket)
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
    
    _record(sim, frm, to)
    return sim


def _record(sim: CostSimulation, frm: datetime, to: datetime) -> None:
    db.execute(
        """
        INSERT INTO cost_record (device_id, substation_id, tariff_id, period_start, period_end,
                                 total_kwh, baseline_cost, shifted_cost, savings)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (sim.device_id, sim.substation_id, sim.tariff_id or None, frm, to,
         sim.total_kwh, sim.baseline_cost, sim.shifted_cost, sim.savings),
    )
