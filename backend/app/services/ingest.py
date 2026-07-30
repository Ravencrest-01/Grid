"""The ingestion gateway (doc §02): validate, clamp, fan out.

Write path (persist) and live path (cache + broadcast) are separated here so a slow
database can never stall the real-time feed — the doc's core design principle.
"""

from datetime import datetime, timedelta, timezone

from .. import db
from ..schemas import IngestResult, Metrics, ReadingFrame, ReadingIn
from . import hub

# Physically possible envelope for a 230 V LV meter. Values outside this are the
# sensor lying, not the grid misbehaving, so we clamp rather than drop the reading.
CLAMPS: dict[str, tuple[float, float]] = {
    "active_power_kw": (0.0, 10_000.0),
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

INSERT_SQL = """
INSERT INTO reading (device_id, ts, active_power_kw, voltage_v, current_a,
                     frequency_hz, power_factor, energy_kwh)
VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
ON CONFLICT (device_id, ts) DO NOTHING
"""


def _clamp(r: ReadingIn) -> bool:
    """Pull every metric into its physical envelope. True if anything moved."""
    touched = False
    for field, (lo, hi) in CLAMPS.items():
        v = getattr(r, field)
        c = min(max(v, lo), hi)
        if c != v:
            setattr(r, field, c)
            touched = True
    return touched


def ingest(readings: list[ReadingIn]) -> IngestResult:
    now = datetime.now(timezone.utc)
    known = {
        row["id"]: row["substation_id"]
        for row in db.query(
            "SELECT id, substation_id FROM device WHERE id = ANY(%s)", ([r.device_id for r in readings],)
        )
    }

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
        db.execute_many(INSERT_SQL, rows)          # write path
        for f in frames:                            # live path
            prev = LATEST.get(f.device_id)
            if prev is None or f.ts >= prev.ts:
                LATEST[f.device_id] = f
            hub.broadcast(f, known[f.device_id])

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
