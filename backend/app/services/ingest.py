"""The ingestion gateway (doc §02): validate, clamp, fan out.

Write path (persist) and live path (cache + broadcast) are separated here so a slow
database can never stall the real-time feed — the doc's core design principle.
"""

from datetime import datetime, timedelta, timezone

from .. import db
from ..schemas import IngestResult, Metrics, ReadingFrame, ReadingIn
from . import hub, anomaly, alerts

# Physically possible envelope. Values outside this are the sensor lying, not the
# grid misbehaving, so we clamp rather than drop the reading.
#
# active_power_kw carries two populations now: a 230 V LV meter (tens of kW) and
# a national generation total. Measured on real data, DE zone Load peaks at
# 62,723,000 kW — 6,272x the old 10 MW ceiling, which would have silently
# flattened every live reading to 10 MW and reported 100% clamped.
# The ceiling is therefore grid-scale, comfortably above any single European
# bidding zone. The cost is honest: it no longer catches an implausible
# household reading. Split it per device_type if meter-level data ever returns.
CLAMPS: dict[str, tuple[float, float]] = {
    "active_power_kw": (0.0, 500_000_000.0),
    "voltage_v": (0.0, 500.0),
    "current_a": (0.0, 5_000.0),
    "frequency_hz": (40.0, 60.0),
    "power_factor": (0.0, 1.0),
    "energy_kwh": (0.0, 1e9),
}

MAX_CLOCK_SKEW = timedelta(minutes=5)

# ponytail: latest-value cache is a plain dict, correct for exactly one API process.
# Doc §02 puts this in Redis — swap to a Redis hash when the API scales past one instance.
LATEST: dict[int, ReadingFrame] = {}
DEVICE_SUBSTATION_CACHE: dict[int, int] = {}

INSERT_SQL = """
INSERT INTO reading (device_id, ts, active_power_kw, voltage_v, current_a,
                     frequency_hz, power_factor, energy_kwh)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
ON CONFLICT (device_id, ts) DO NOTHING
"""

ANOMALY_INSERT_SQL = """
INSERT INTO anomaly_score (device_id, ts, score, model_version, is_anomaly)
VALUES (%s, %s, %s, %s, %s)
ON CONFLICT (device_id, ts) DO UPDATE SET score=EXCLUDED.score
"""


def _clamp(r: ReadingIn) -> bool:
    """Pull every metric into its physical envelope. True if anything moved."""
    touched = False
    for field, (lo, hi) in CLAMPS.items():
        v = getattr(r, field)
        if v is None:
            continue  # not measured — nothing to pull into range
        c = min(max(v, lo), hi)
        if c != v:
            setattr(r, field, c)
            touched = True
    return touched


def ingest(readings: list[ReadingIn]) -> IngestResult:
    now = datetime.now(timezone.utc)
    known = {
        row["id"]: (row["substation_id"], row["rated_load_kw"], row["status"], row["device_type"])
        for row in db.query(
            "SELECT id, substation_id, rated_load_kw, status, device_type FROM device WHERE id = ANY(%s)", ([r.device_id for r in readings],)
        )
    }
    for device_id, (substation_id, _, _, _) in known.items():
        DEVICE_SUBSTATION_CACHE[device_id] = substation_id

    rows, frames, clamped, rejected = [], [], 0, 0
    for r in readings:
        if r.device_id not in known or r.ts > now + MAX_CLOCK_SKEW:
            rejected += 1
            continue
        if _clamp(r):
            clamped += 1
        rows.append(
            (
                r.device_id, r.ts, r.active_power_kw, r.voltage_v,
                r.current_a, r.frequency_hz, r.power_factor, r.energy_kwh,
            )
        )
        frames.append(
            ReadingFrame(
                device_id=r.device_id,
                ts=r.ts,
                metrics=Metrics(
                    active_power_kw=r.active_power_kw,
                    voltage_v=r.voltage_v,
                    current_a=r.current_a,
                    frequency_hz=r.frequency_hz,
                    power_factor=r.power_factor,
                ),
            )
        )

    if rows:
        # Pre-evaluate rules to get rule_scores
        rule_scores = []
        rated_loads = []
        device_statuses = []
        device_types = []
        alert_rows = []
        for f in frames:
            substation_id, rated_load_kw, status, device_type = known[f.device_id]
            device_types.append(device_type)
            rated_loads.append(rated_load_kw)
            device_statuses.append(status)
            rule_score, new_alerts = alerts.evaluate(f, rated_load_kw, device_type)
            rule_scores.append(rule_score)
            alert_rows.extend(new_alerts)
            
            # live path
            prev = LATEST.get(f.device_id)
            if prev is None or f.ts >= prev.ts:
                LATEST[f.device_id] = f

        # Batch score anomalies
        anomaly_results = anomaly.score_batch(frames, rule_scores, rated_loads, device_statuses)
        anomaly_rows = []
        for i, (f, (final_score, is_anomaly)) in enumerate(zip(frames, anomaly_results)):
            # A 'grid' entity carries one metric, so both statistical detectors
            # abstain and the score is 0.0 for every row by construction —
            # measured over 1126 real samples: 0 flagged, max score 0.0.
            # Persisting that is one table row per reading of pure noise, 43% of
            # this feed's storage. The score still rides the live frame; it is
            # only the history we skip.
            if device_types[i] != "grid":
                anomaly_rows.append((f.device_id, f.ts, final_score, anomaly.MODEL_VERSION, is_anomaly))
            substation_id = known[f.device_id][0]
            hub.broadcast(f, substation_id)
            
        # M4: Sweep flatlines
        batch_max_ts = max((f.ts for f in frames), default=now)
        # Only sweep devices this batch could have covered: everything in the
        # substations it touched. A per-zone batch must not judge other zones.
        batch_substations = {known[f.device_id][0] for f in frames}
        scope = {
            device_id
            for device_id, sub in DEVICE_SUBSTATION_CACHE.items()
            if sub in batch_substations
        }
        flatline_alerts = alerts.sweep_flatlines(LATEST, batch_max_ts, scope)
        alert_rows.extend(flatline_alerts)

        # Broadcast all new alerts
        live_alerts = []
        for alert_row in alert_rows:
            # alert_row: (device_id, alert_type, severity, msg, now, 'open')
            device_id = alert_row[0]
            substation_id = DEVICE_SUBSTATION_CACHE.get(device_id)
            if substation_id is None:
                # Fallback to DB if missing from cache
                row = db.query_one("SELECT substation_id FROM device WHERE id = %s", (device_id,))
                if row is None:
                    # The device is gone. sweep_flatlines walks LATEST, which
                    # outlives a delete, so without this a removed device raises
                    # an alert whose INSERT violates the foreign key and wedges
                    # every subsequent ingest until the process restarts.
                    LATEST.pop(device_id, None)
                    DEVICE_SUBSTATION_CACHE.pop(device_id, None)
                    continue
                substation_id = row["substation_id"]
                DEVICE_SUBSTATION_CACHE[device_id] = substation_id
            live_alerts.append(alert_row)
            hub.broadcast_alert(alert_row, substation_id)
        alert_rows = live_alerts

        # Write path
        db.execute_many(INSERT_SQL, rows)          
        if anomaly_rows:
            db.execute_many(ANOMALY_INSERT_SQL, anomaly_rows)
        if alert_rows:
            alert_sql = "INSERT INTO alert (device_id, alert_type, severity, message, triggered_at, status) VALUES (%s, %s, %s, %s, %s, %s)"
            db.execute_many(alert_sql, alert_rows)

    # batch 3 hands `frames` to services.hub; batch 4 scores them first.
    return IngestResult(accepted=len(rows), clamped=clamped, rejected=rejected)


def latest(device_id: int) -> ReadingFrame | None:
    """Cache first, database on a cold process."""
    if device_id in LATEST:
        return LATEST[device_id]
    row = db.query_one(
        "SELECT * FROM reading WHERE device_id = %s ORDER BY ts DESC LIMIT 1", (device_id,)
    )
    if row is None:
        return None
    frame = ReadingFrame(
        device_id=row["device_id"], ts=row["ts"], metrics=Metrics(**row)
    )
    LATEST[device_id] = frame
    return frame
