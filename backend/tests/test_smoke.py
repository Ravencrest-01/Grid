"""One check per batch. Runs against the dev database — seed it first.

    .venv/bin/pytest -q
"""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.readings import bucket_for

TOKEN = {"X-Ingest-Token": settings.ingest_token}




# --- batch 1: schema + seed --------------------------------------------------

def test_health_and_seed(client):
    body = client.get("/health").json()
    assert body["db"] == "ok"
    # >= rather than ==: app.seed_live adds live-data reference rows alongside
    # the simulator's, so these assert "the simulator seed is present", which is
    # what the test is actually for.
    assert body["counts"]["substations"] >= 6
    assert body["counts"]["devices"] >= 120
    assert body["counts"]["tariffs"] == 4


# --- batch 2: ingest, clamping, history --------------------------------------

def test_ingest_clamps_and_rejects(client, device):
    ts = datetime.now(timezone.utc).replace(microsecond=0)
    body = client.post("/api/ingest", headers=TOKEN, json=[
        # impossible values that must be clamped into the physical envelope
        {"device_id": device["id"], "ts": ts.isoformat(), "active_power_kw": 12.0,
         "voltage_v": 231.0, "current_a": 55.0, "frequency_hz": 50.0,
         "power_factor": 1.9, "energy_kwh": -5.0},
        # unknown device -> rejected, not persisted
        {"device_id": 999_999, "ts": ts.isoformat(), "active_power_kw": 1.0,
         "voltage_v": 230.0, "current_a": 4.0, "frequency_hz": 50.0,
         "power_factor": 0.9, "energy_kwh": 1.0},
    ]).json()
    assert body == {"accepted": 1, "clamped": 1, "rejected": 1}

    latest = client.get(f"/api/devices/{device['id']}/latest").json()
    assert latest["metrics"]["power_factor"] == 1.0      # clamped from 1.9
    assert latest["ts"].startswith(ts.isoformat()[:19])


def test_ingest_requires_token(client):
    assert client.post("/api/ingest", json=[]).status_code == 401


def test_bucket_selection():
    assert bucket_for(timedelta(minutes=30)) == "raw"
    assert bucket_for(timedelta(hours=6)) == "minute"
    assert bucket_for(timedelta(days=7)) == "hour"


def test_readings_series(client, device):
    ts = datetime.now(timezone.utc).replace(microsecond=0, second=0)
    client.post("/api/ingest", headers=TOKEN, json=[
        {"device_id": device["id"], "ts": (ts + timedelta(seconds=s)).isoformat(),
         "active_power_kw": 10.0 + s, "voltage_v": 230.0, "current_a": 45.0,
         "frequency_hz": 50.0, "power_factor": 0.95, "energy_kwh": 100.0 + s}
        for s in range(4)
    ])
    frm, to = ts - timedelta(minutes=1), ts + timedelta(minutes=1)

    raw = client.get(f"/api/devices/{device['id']}/readings",
                     params={"from": frm.isoformat(), "to": to.isoformat()}).json()
    assert raw["bucket"] == "raw" and len(raw["points"]) >= 4

    minute = client.get(f"/api/devices/{device['id']}/readings",
                        params={"from": frm.isoformat(), "to": to.isoformat(),
                                "bucket": "minute"}).json()
    pt = next(p for p in minute["points"]
              if datetime.fromisoformat(p["ts"]) == ts)   # buckets must land on UTC minutes
    assert pt["n"] >= 4
    assert pt["peak_power_kw"] >= 13.0          # max, not mean
    assert pt["active_power_kw"] < pt["peak_power_kw"]


def test_readings_rejects_bad_range(client, device):
    now = datetime.now(timezone.utc)
    r = client.get(f"/api/devices/{device['id']}/readings",
                   params={"from": now.isoformat(),
                           "to": (now - timedelta(hours=1)).isoformat()})
    assert r.status_code == 422
    assert client.get("/api/devices/999999/readings").status_code == 404


def test_summary_and_substations(client):
    s = client.get("/api/summary").json()
    assert s["devices_total"] >= 120
    # The invariant is what matters: every device lands in exactly one health
    # bucket, whatever the total happens to be.
    assert sum(s["nodes_by_health"].values()) == s["devices_total"]
    assert s["total_load_kw"] >= 0

    subs = client.get("/api/substations").json()
    assert len(subs) >= 6
    assert sum(x["device_count"] for x in subs) == s["devices_total"]

    detail = client.get(f"/api/substations/{subs[0]['id']}").json()
    assert len(detail["devices"]) == detail["device_count"]
    assert client.get("/api/substations/999999").status_code == 404


def test_devices_filter(client, device):
    filtered = client.get("/api/devices",
                          params={"substation_id": device["substation_id"]}).json()
    assert filtered and all(d["substation_id"] == device["substation_id"] for d in filtered)


# --- batch 3: websockets -----------------------------------------------------

def test_websocket_routing(client, device):
    with client.websocket_connect("/ws/telemetry") as websocket:
        websocket.send_json({"action": "subscribe", "substation_ids": [device["substation_id"]]})
        
        ts = datetime.now(timezone.utc).replace(microsecond=0)
        client.post("/api/ingest", headers=TOKEN, json=[
            {"device_id": device["id"], "ts": ts.isoformat(), "active_power_kw": 12.0,
             "voltage_v": 230.0, "current_a": 55.0, "frequency_hz": 50.0,
             "power_factor": 1.0, "energy_kwh": 5.0}
        ])
        
        data = websocket.receive_json()
        assert data["type"] == "reading"
        assert data["data"]["device_id"] == device["id"]


# --- batch 4: anomaly engine -------------------------------------------------

def test_anomaly_and_alerts(client, device):
    from app.services.alerts import COOLDOWN
    from app import db
    COOLDOWN.clear()
    db.execute("DELETE FROM alert WHERE device_id = %s", (device["id"],))

    # Simulate an overload
    ts1 = datetime.now(timezone.utc).replace(microsecond=0)
    overload_kw = device["rated_load_kw"] * 1.3  # 130% load
    
    # Ingest the anomalous reading
    client.post("/api/ingest", headers=TOKEN, json=[
        {"device_id": device["id"], "ts": ts1.isoformat(), "active_power_kw": overload_kw,
         "voltage_v": 230.0, "current_a": 55.0, "frequency_hz": 50.0,
         "power_factor": 0.9, "energy_kwh": 5.0}
    ])
    
    # Check if anomaly was scored and alert raised
    anomalies = client.get(f"/api/anomalies?device_id={device['id']}").json()
    assert len(anomalies) >= 1

    alerts = client.get("/api/alerts?severity=critical").json()
    device_alerts = [a for a in alerts if a["device_id"] == device["id"] and a["alert_type"] == "OVERLOAD"]
    assert len(device_alerts) == 1
    alert_id = device_alerts[0]["id"]

    # Ingest a second reading within cooldown (1 minute later)
    ts2 = ts1 + timedelta(minutes=1)
    client.post("/api/ingest", headers=TOKEN, json=[
        {"device_id": device["id"], "ts": ts2.isoformat(), "active_power_kw": overload_kw,
         "voltage_v": 230.0, "current_a": 55.0, "frequency_hz": 50.0,
         "power_factor": 0.9, "energy_kwh": 6.0}
    ])
    
    # Check that no new alert was raised (cooldown working)
    alerts2 = client.get("/api/alerts?severity=critical").json()
    device_alerts2 = [a for a in alerts2 if a["device_id"] == device["id"] and a["alert_type"] == "OVERLOAD"]
    assert len(device_alerts2) == 1
    assert device_alerts2[0]["id"] == alert_id

    # Resolve the alert
    res = client.post(f"/api/alerts/{alert_id}/resolve")
    assert res.status_code == 200
    alerts3 = client.get("/api/alerts?status=resolved").json()
    assert any(a["id"] == alert_id for a in alerts3)
