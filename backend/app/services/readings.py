"""History queries. Doc §03: the bucket is chosen from the window size so the payload
stays small regardless of range — raw for an hour, 1-minute for a day, hourly beyond."""

from datetime import datetime, timedelta

from .. import db
from ..schemas import Bucket, ReadingSeries

BUCKETS = {"raw": None, "minute": "minute", "hour": "hour"}

AGG_SQL = """
SELECT date_trunc('{unit}', ts)  AS ts,
       avg(active_power_kw)      AS active_power_kw,
       avg(voltage_v)            AS voltage_v,
       avg(current_a)            AS current_a,
       avg(frequency_hz)         AS frequency_hz,
       avg(power_factor)         AS power_factor,
       max(active_power_kw)      AS peak_power_kw,
       COALESCE(max(energy_kwh) - lag(max(energy_kwh)) OVER (ORDER BY date_trunc('{unit}', ts)), max(energy_kwh) - min(energy_kwh)) AS energy_kwh,
       count(*)                  AS n
FROM reading
WHERE device_id = %s AND ts >= %s AND ts < %s
GROUP BY 1 ORDER BY 1
"""

RAW_SQL = """
SELECT ts, active_power_kw, voltage_v, current_a, frequency_hz, power_factor,
       active_power_kw AS peak_power_kw, 0.0 AS energy_kwh, 1 AS n
FROM reading
WHERE device_id = %s AND ts >= %s AND ts < %s
ORDER BY ts
"""


def bucket_for(window: timedelta) -> str:
    if window <= timedelta(hours=1):
        return "raw"
    if window <= timedelta(days=1):
        return "minute"
    return "hour"


def series(device_id: int, frm: datetime, to: datetime, bucket: str = "auto") -> ReadingSeries:
    if bucket == "auto":
        bucket = bucket_for(to - frm)
    if bucket not in BUCKETS:
        raise ValueError(f"bucket must be one of auto, {', '.join(BUCKETS)}")

    sql = RAW_SQL if bucket == "raw" else AGG_SQL.format(unit=BUCKETS[bucket])
    rows = db.query(sql, (device_id, frm, to))
    return ReadingSeries(
        device_id=device_id,
        bucket=bucket,
        from_=frm,
        to=to,
        points=[Bucket(**r) for r in rows],
    )
