"""REST surface, doc §05. Handlers are sync `def` on purpose: FastAPI runs them in
its threadpool, which is what the blocking psycopg pool wants. The WebSocket path
(batch 3) is async and never touches the database directly."""

from datetime import datetime, timedelta, timezone
from typing import Literal
from enum import Enum

from fastapi import APIRouter, Header, HTTPException, Query

from .. import db
from ..config import settings
from ..schemas import (
    Alert, AnomalyScore, CostSimulation, Device, IngestResult, ReadingFrame, 
    PriceIn, ReadingIn, ReadingSeries, Substation, SubstationDetail, Summary, Tariff,
)
from ..services import alerts, cost, health, ingest as ingest_svc, readings as readings_svc

router = APIRouter(prefix="/api")

# Latest reading per device, one index lookup per device rather than a table scan.
LATEST_PER_DEVICE = """
SELECT d.id, d.substation_id, d.status, d.rated_load_kw, d.device_type,
       r.active_power_kw, r.ts
FROM device d
LEFT JOIN LATERAL (
    SELECT active_power_kw, ts FROM reading WHERE device_id = d.id ORDER BY ts DESC LIMIT 1
) r ON true
"""

# Generation is supply, not demand. Summing every device's power adds a zone's
# output to its consumption and reports the total as "load" — measured at 283 GW
# across six zones, roughly double the truth. It also inflated every substation's
# load_pct, which feeds substation_health, so the topology colours were wrong too.
DEMAND_ONLY = "device_type <> 'generation'"

OPEN_ALERTS_BY_SUBSTATION = """
SELECT d.substation_id,
       count(*)                                        AS open_alerts,
       count(*) FILTER (WHERE a.severity = 'critical') AS critical_alerts
FROM alert a JOIN device d ON d.id = a.device_id
WHERE a.status <> 'resolved'
GROUP BY 1
"""


def _as_utc(dt: datetime | None) -> datetime | None:
    """Treat a naive query timestamp as UTC.

    Timestamps are timezone-aware UTC everywhere in this app, but a client may
    still send `2026-07-29T20:17:17` with no offset. Comparing that against an
    aware default raises TypeError and surfaces as a 500 — a bad request should
    never look like a server fault.
    """
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _open_alerts_by_device() -> dict[int, dict]:
    rows = db.query(
        "SELECT device_id, count(*) AS open_alerts, "
        "count(*) FILTER (WHERE severity = 'critical') AS critical_alerts "
        "FROM alert WHERE status <> 'resolved' GROUP BY 1"
    )
    return {r["device_id"]: r for r in rows}


# --------------------------------------------------------------------------- ingest

@router.post("/ingest", response_model=IngestResult)
def ingest(readings: list[ReadingIn], x_ingest_token: str = Header(default="")) -> IngestResult:
    """Gateway entrypoint. The simulator worker posts batches here."""
    if x_ingest_token != settings.ingest_token:
        raise HTTPException(401, "bad ingest token")
    if not readings:
        return IngestResult(accepted=0, clamped=0, rejected=0)
    if len(readings) > 5000:
        raise HTTPException(413, "batch too large (max 5000)")
    return ingest_svc.ingest(readings)


@router.post("/prices", response_model=IngestResult)
def ingest_prices(prices: list[PriceIn], x_ingest_token: str = Header(default="")) -> IngestResult:
    """Day-ahead spot curve, posted by the poller.

    Same shared-secret gate and same idempotency as /ingest: the poller re-fetches
    overlapping windows, so a repeated price is a no-op rather than a duplicate.
    """
    if x_ingest_token != settings.ingest_token:
        raise HTTPException(401, "bad ingest token")
    if not prices:
        return IngestResult(accepted=0, clamped=0, rejected=0)
    if len(prices) > 5000:
        raise HTTPException(413, "batch too large (max 5000)")

    known = {r["id"] for r in db.query("SELECT id FROM substation")}
    rows = [(p.substation_id, p.ts, p.eur_mwh) for p in prices if p.substation_id in known]
    if rows:
        db.execute_many(
            "INSERT INTO price (substation_id, ts, eur_mwh) VALUES (%s, %s, %s) "
            "ON CONFLICT (substation_id, ts) DO UPDATE SET eur_mwh = EXCLUDED.eur_mwh",
            rows,
        )
    return IngestResult(accepted=len(rows), clamped=0, rejected=len(prices) - len(rows))


# ---------------------------------------------------------------------------- reads

@router.get("/summary", response_model=Summary)
def summary() -> Summary:
    devices = db.query(LATEST_PER_DEVICE)
    open_alerts = _open_alerts_by_device()

    by_health: dict[str, int] = {"normal": 0, "warning": 0, "critical": 0, "offline": 0}
    for d in devices:
        a = open_alerts.get(d["id"], {})
        h = health.device_health(
            d["status"], d["active_power_kw"], d["rated_load_kw"],
            a.get("open_alerts", 0), a.get("critical_alerts", 0),
        )
        by_health[h] += 1

    peak = db.query_one(
        "SELECT coalesce(max(total), 0) AS peak FROM ("
        "  SELECT sum(r.active_power_kw) AS total FROM reading r"
        "  JOIN device d ON d.id = r.device_id"
        f" WHERE r.ts >= date_trunc('day', now()) AND d.{DEMAND_ONLY}"
        "  GROUP BY r.ts) x"
    )
    counts = db.query_one(
        "SELECT (SELECT count(*) FROM substation) AS substations, "
        "(SELECT count(*) FROM alert WHERE status <> 'resolved') AS active_alerts"
    )

    return Summary(
        total_load_kw=round(
            sum(
                d["active_power_kw"] or 0.0
                for d in devices
                if d["device_type"] != "generation"
            ),
            2,
        ),
        peak_load_kw_today=round(peak["peak"], 2),
        active_alerts=counts["active_alerts"],
        devices_total=len(devices),
        devices_online=sum(1 for d in devices if d["status"] == "online"),
        nodes_by_health=by_health,
        substations=counts["substations"],
        as_of=max((d["ts"] for d in devices if d["ts"]), default=None),
    )


@router.get("/substations", response_model=list[Substation])
def substations() -> list[Substation]:
    return _substation_rollup()


@router.get("/substations/{substation_id}", response_model=SubstationDetail)
def substation_detail(substation_id: int) -> SubstationDetail:
    rows = _substation_rollup(substation_id)
    if not rows:
        raise HTTPException(404, "substation not found")
    devices = db.query(
        "SELECT * FROM device WHERE substation_id = %s ORDER BY label", (substation_id,)
    )
    return SubstationDetail(**rows[0].model_dump(), devices=[Device(**d) for d in devices])


def _substation_rollup(substation_id: int | None = None) -> list[Substation]:
    sql = f"""
    WITH latest AS ({LATEST_PER_DEVICE}), alert_counts AS ({OPEN_ALERTS_BY_SUBSTATION})
    SELECT s.id, s.name, s.region, s.capacity_kw, s.lat, s.lng,
           count(l.id)                                       AS device_count,
           count(*) FILTER (WHERE l.status = 'online')        AS online_count,
           coalesce(sum(l.active_power_kw) FILTER (
               WHERE l.device_type <> 'generation'), 0)      AS load_kw,
           coalesce(sum(l.active_power_kw) FILTER (
               WHERE l.device_type = 'generation'), 0)       AS generation_kw,
           coalesce(max(a.open_alerts), 0)                    AS open_alerts,
           coalesce(max(a.critical_alerts), 0)                AS critical_alerts
    FROM substation s
    LEFT JOIN latest l ON l.substation_id = s.id
    LEFT JOIN alert_counts a ON a.substation_id = s.id
    WHERE (%s::int IS NULL OR s.id = %s)
    GROUP BY s.id ORDER BY s.name
    """
    out = []
    for r in db.query(sql, (substation_id, substation_id)):
        # capacity_kw means different things either side of the live-data switch:
        # for a simulator substation it is connected meter load, for a bidding
        # zone it is installed generation. Colour the node by whichever figure
        # that capacity actually rates — otherwise a zone shows demand measured
        # against a generation fleet, which is not a utilisation at all.
        utilised = r["generation_kw"] if r["generation_kw"] else r["load_kw"]
        load_pct = 100.0 * utilised / r["capacity_kw"] if r["capacity_kw"] else 0.0
        out.append(
            Substation(
                **{k: r[k] for k in
                   ("id", "name", "region", "capacity_kw", "lat", "lng",
                    "device_count", "online_count", "open_alerts")},
                load_kw=round(r["load_kw"], 2),
                load_pct=round(load_pct, 1),
                health=health.substation_health(
                    load_pct, r["open_alerts"], r["critical_alerts"], r["online_count"]
                ),
            )
        )
    return out


@router.get("/devices", response_model=list[Device])
def get_devices(
    substation_id: int | None = None,
    status: Literal["online", "offline", "maintenance"] | None = None
) -> list[Device]:
    rows = db.query(
        "SELECT * FROM device WHERE (%s::int IS NULL OR substation_id = %s) "
        "AND (%s::text IS NULL OR status = %s) ORDER BY label",
        (substation_id, substation_id, status, status),
    )
    return [Device(**r) for r in rows]


@router.get("/devices/{device_id}/latest", response_model=ReadingFrame)
def device_latest(device_id: int) -> ReadingFrame:
    frame = ingest_svc.latest(device_id)
    if frame is None:
        raise HTTPException(404, "no readings for device")
    return frame


@router.get("/devices/{device_id}/readings", response_model=ReadingSeries)
def device_readings(
    device_id: int,
    frm: datetime | None = Query(default=None, alias="from"),
    to: datetime | None = None,
    bucket: Literal["auto", "raw", "minute", "hour"] = "auto",
) -> ReadingSeries:
    to = _as_utc(to) or datetime.now(timezone.utc)
    frm = _as_utc(frm) or to - timedelta(hours=1)
    if frm >= to:
        raise HTTPException(422, "`from` must be before `to`")
    if not db.query_one("SELECT 1 FROM device WHERE id = %s", (device_id,)):
        raise HTTPException(404, "device not found")
    try:
        return readings_svc.series(device_id, frm, to, bucket)
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.get("/anomalies", response_model=list[AnomalyScore])
def get_anomalies(
    device_id: int | None = None,
    frm: datetime | None = Query(default=None, alias="from"),
    to: datetime | None = None
) -> list[AnomalyScore]:
    to = _as_utc(to) or datetime.now(timezone.utc)
    frm = _as_utc(frm) or to - timedelta(hours=24)
    sql = "SELECT * FROM anomaly_score WHERE ts >= %s AND ts <= %s"
    params = [frm, to]
    if device_id:
        sql += " AND device_id = %s"
        params.append(device_id)
    sql += " ORDER BY ts DESC LIMIT 1000"
    rows = db.query(sql, params)
    return [AnomalyScore(**r) for r in rows]


class AlertStatus(str, Enum):
    open = "open"
    resolved = "resolved"

class AlertSeverity(str, Enum):
    info = "info"
    warning = "warning"
    critical = "critical"

@router.get("/alerts", response_model=list[Alert])
def get_alerts(
    status: AlertStatus | None = None,
    severity: AlertSeverity | None = None
) -> list[Alert]:
    sql = "SELECT * FROM alert WHERE 1=1"
    params = []
    if status:
        sql += " AND status = %s"
        params.append(status)
    if severity:
        sql += " AND severity = %s"
        params.append(severity)
    sql += " ORDER BY triggered_at DESC LIMIT 1000"
    rows = db.query(sql, params)
    return [Alert(**r) for r in rows]


@router.post("/alerts/{alert_id}/resolve", response_model=Alert)
def resolve_alert(alert_id: int) -> Alert:
    row = db.query_one("SELECT * FROM alert WHERE id = %s", (alert_id,))
    if not row:
        raise HTTPException(404, "alert not found")
    alerts.resolve(alert_id)
    # Refetch to get updated status/resolved_at
    row = db.query_one("SELECT * FROM alert WHERE id = %s", (alert_id,))
    return Alert(**row)


@router.get("/tariffs", response_model=list[Tariff])
def get_tariffs(region: str | None = None) -> list[Tariff]:
    sql = "SELECT * FROM tariff"
    params = []
    if region:
        sql += " WHERE region = %s"
        params.append(region)
    rows = db.query(sql, params)
    return [Tariff(**r) for r in rows]


@router.post("/cost/simulate", response_model=CostSimulation)
def simulate_cost(
    tariff_id: int = 0,
    device_id: int | None = None,
    substation_id: int | None = None,
    shift_pct: float = Query(0.0, ge=0.0, le=1.0),
    frm: datetime | None = Query(default=None, alias="from"),
    to: datetime | None = None
) -> CostSimulation:
    to = _as_utc(to) or datetime.now(timezone.utc)
    frm = _as_utc(frm) or to - timedelta(days=7)
    if frm >= to:
        raise HTTPException(422, "`from` must be before `to`")
    if not device_id and not substation_id:
        raise HTTPException(422, "Must provide device_id or substation_id")
    
    try:
        return cost.simulate_cost(tariff_id, shift_pct, frm, to, device_id, substation_id)
    except ValueError as e:
        if "not found" in str(e).lower():
            raise HTTPException(404, str(e))
        raise HTTPException(422, str(e))
