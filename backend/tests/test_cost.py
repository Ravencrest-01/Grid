import pytest
from datetime import datetime, timezone, timedelta
from app import db
from app.services import cost

def test_cost_simulation(client, device):
    # Setup tariff
    tariff = db.query_one("SELECT * FROM tariff LIMIT 1")
    if not tariff:
        # Insert a dummy tariff
        db.execute(
            "INSERT INTO tariff (name, region, rate_per_kwh, peak_start, peak_end, peak_multiplier, currency, timezone) "
            "VALUES ('Test Tariff', 'North', 0.20, '14:00', '20:00', 1.5, 'EUR', 'Europe/Berlin')"
        )
        tariff = db.query_one("SELECT * FROM tariff WHERE name = 'Test Tariff'")
    
    tariff_id = tariff["id"]

    # Insert some dummy readings to form an hour bucket (e.g. 15:00 to 16:00 peak, 12:00 to 13:00 offpeak)
    peak_hour = tariff["peak_start"].hour
    offpeak_hour = (peak_hour - 3) % 24
    
    from zoneinfo import ZoneInfo
    tz = ZoneInfo(tariff["timezone"])
    
    base = datetime.now(tz) - timedelta(days=2)
    now = base.replace(hour=offpeak_hour, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    peak_time = base.replace(hour=peak_hour, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    
    # Insert readings
    from app.config import settings
    client.post("/api/ingest", headers={"X-Ingest-Token": settings.ingest_token}, json=[
        {"device_id": device["id"], "ts": now.isoformat(), "active_power_kw": 10.0, "voltage_v": 230, "current_a": 43, "frequency_hz": 50, "power_factor": 0.9, "energy_kwh": 10},
        {"device_id": device["id"], "ts": (now + timedelta(minutes=30)).isoformat(), "active_power_kw": 10.0, "voltage_v": 230, "current_a": 43, "frequency_hz": 50, "power_factor": 0.9, "energy_kwh": 20},
        
        {"device_id": device["id"], "ts": peak_time.isoformat(), "active_power_kw": 20.0, "voltage_v": 230, "current_a": 86, "frequency_hz": 50, "power_factor": 0.9, "energy_kwh": 25},
        {"device_id": device["id"], "ts": (peak_time + timedelta(minutes=30)).isoformat(), "active_power_kw": 20.0, "voltage_v": 230, "current_a": 86, "frequency_hz": 50, "power_factor": 0.9, "energy_kwh": 45},
    ])
    
    # We test via endpoint
    frm = (now - timedelta(hours=1)).isoformat().replace("+", "%2B")
    to = (peak_time + timedelta(hours=2)).isoformat().replace("+", "%2B")
    
    # Simulation without shift
    res1 = client.post(f"/api/cost/simulate?device_id={device['id']}&tariff_id={tariff_id}&shift_pct=0.0&from={frm}&to={to}")
    assert res1.status_code == 200, res1.text
    data1 = res1.json()
    
    # max - min energy per bucket
    # max - lag(max) energy per bucket
    # offpeak bucket: max=20, min=10 -> 10 (no lag since first bucket)
    # peak bucket: max=45, lag(max)=20 -> 25
    # total: 35
    assert data1["total_kwh"] == 35.0
    assert data1["peak_kwh"] == 25.0
    assert data1["offpeak_kwh"] == 10.0
    
    rate = float(tariff["rate_per_kwh"])
    peak_rate = rate * float(tariff["peak_multiplier"])
    
    expected_baseline = (10.0 * rate) + (25.0 * peak_rate)
    assert data1["baseline_cost"] == round(expected_baseline, 2)
    assert data1["shifted_cost"] == round(expected_baseline, 2)

    # Simulation with 50% shift
    res2 = client.post(f"/api/cost/simulate?device_id={device['id']}&tariff_id={tariff_id}&shift_pct=0.5&from={frm}&to={to}")
    assert res2.status_code == 200, res2.text
    data2 = res2.json()

    assert data2["baseline_cost"] == round(expected_baseline, 2)
    
    expected_shifted = (10.0 * rate) + (25.0 * 0.5 * peak_rate) + (25.0 * 0.5 * rate)
    assert data2["shifted_cost"] == round(expected_shifted, 2)
    assert data2["savings"] == round(expected_baseline - expected_shifted, 2)
    assert data2["savings_pct"] > 0
    assert data2["peak_kwh_moved"] == 12.5
