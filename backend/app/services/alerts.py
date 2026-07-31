import logging
from datetime import datetime, timezone, timedelta
from typing import Literal

from .. import db
from ..config import settings
from ..schemas import ReadingFrame

from .health import (
    FLATLINE_MINUTES,
    FREQ_CRITICAL_HZ,
    FREQ_NOMINAL_HZ,
    FREQ_WARNING_HZ,
    OVERLOAD_PCT,
    WARNING_PCT,
)

log = logging.getLogger(__name__)

# In-memory deduplication dict: (device_id, alert_type) -> last_raised_ts
COOLDOWN: dict[tuple[int, str], datetime] = {}

AlertType = Literal['OVERLOAD', 'VOLTAGE_SAG', 'FREQ_DEVIATION', 'PF_LOW', 'FLATLINE']
Severity = Literal['info', 'warning', 'critical']

def evaluate(
    frame: ReadingFrame, rated_load_kw: float, device_type: str = "residential"
) -> tuple[float, list[tuple]]:
    m = frame.metrics
    now = frame.ts
    
    triggers: dict[str, tuple[Severity, str]] = {}
    
    # A metric of None means the source does not publish it. Every rule below is
    # guarded, so an absent metric raises nothing rather than reading as zero —
    # a real feed carries frequency and power but never voltage or PF.

    # 1. OVERLOAD — a demand-side fault: load exceeding what a feeder or meter is
    # rated to carry. It does not apply to generation, where running at 100% of
    # nameplate is the design point, not a fault. Applying it to production types
    # produced 170 critical alerts on nl_biomass (whose published capacity is
    # simply understated) plus 39 "warnings" for plant doing its job.
    #
    # rated_load_kw <= 0 additionally means capacity unknown, not zero. Several
    # real types publish generation with no /installed_power entry; comparing
    # against 0 made every non-zero reading critical — 8408 false criticals over
    # two days, 24% of all readings flagged.
    if m.active_power_kw is not None and rated_load_kw > 0 and device_type != "generation":
        if m.active_power_kw > rated_load_kw * (OVERLOAD_PCT / 100.0):
            triggers['OVERLOAD'] = ('critical', f"Load {m.active_power_kw:.1f}kW > {OVERLOAD_PCT}% of rated {rated_load_kw}kW")
        elif m.active_power_kw > rated_load_kw * (WARNING_PCT / 100.0):
            triggers['OVERLOAD'] = ('warning', f"Load {m.active_power_kw:.1f}kW > {WARNING_PCT}% of rated {rated_load_kw}kW")

    # 2. VOLTAGE_SAG
    if m.voltage_v is not None and m.voltage_v < 230 * 0.90:
        triggers['VOLTAGE_SAG'] = ('critical', f"Voltage sagged to {m.voltage_v:.1f}V (<90% of 230V)")

    # 3. FREQ_DEVIATION — two bands, per the CE operating standard (health.py).
    if m.frequency_hz is not None:
        deviation = abs(m.frequency_hz - FREQ_NOMINAL_HZ)
        if deviation > FREQ_CRITICAL_HZ:
            triggers['FREQ_DEVIATION'] = ('critical', f"Frequency {m.frequency_hz:.3f}Hz, {deviation * 1000:.0f}mHz off nominal")
        elif deviation > FREQ_WARNING_HZ:
            triggers['FREQ_DEVIATION'] = ('warning', f"Frequency {m.frequency_hz:.3f}Hz, {deviation * 1000:.0f}mHz off nominal")

    # 4. PF_LOW
    if m.power_factor is not None and m.power_factor < 0.85:
        triggers['PF_LOW'] = ('warning', f"Power factor dangerously low at {m.power_factor:.2f}")
        
    new_alerts = []
    max_severity_score = 0.0

    # L2: Clear cooldowns for conditions that are no longer firing
    for alert_type in ['OVERLOAD', 'VOLTAGE_SAG', 'FREQ_DEVIATION', 'PF_LOW']:
        if alert_type not in triggers:
            COOLDOWN.pop((frame.device_id, alert_type), None)

    for alert_type, (severity, msg) in triggers.items():
        if severity == 'critical':
            max_severity_score = max(max_severity_score, 1.0)
        elif severity == 'warning':
            max_severity_score = max(max_severity_score, 0.5)
        elif severity == 'info':
            max_severity_score = max(max_severity_score, 0.25)
            
        key = (frame.device_id, alert_type)
        last_raised = COOLDOWN.get(key)
        if last_raised is None or now >= last_raised + timedelta(seconds=settings.alert_cooldown_s):
            new_alerts.append((frame.device_id, alert_type, severity, msg, now, 'open'))
            COOLDOWN[key] = now

    return max_severity_score, new_alerts

def sweep_flatlines(
    latest_map: dict[int, ReadingFrame],
    batch_max_ts: datetime,
    scope: set[int] | None = None,
) -> list[tuple]:
    """M4: Periodic staleness sweep over LATEST cache.

    `scope` limits the sweep to the devices a batch could plausibly have
    covered. The simulator posts every device in one batch, so a device absent
    from it really has stopped reporting. The live poller posts one batch per
    bidding zone, and comparing the other five zones against this zone's
    batch_max_ts flags them all — 53 spurious FLATLINEs over a 2-day backfill,
    the same storm the batch_max_ts fix cured for the simulator.
    """
    new_alerts = []
    for device_id, frame in latest_map.items():
        if scope is not None and device_id not in scope:
            continue
        # if a meter stopped reporting > FLATLINE_MINUTES ago (relative to batch max ts)
        if batch_max_ts - frame.ts > timedelta(minutes=FLATLINE_MINUTES):
            alert_type = 'FLATLINE'
            key = (device_id, alert_type)
            last_raised = COOLDOWN.get(key)
            if last_raised is None or batch_max_ts >= last_raised + timedelta(seconds=settings.alert_cooldown_s):
                msg = f"Device flatlined (no readings since {frame.ts.isoformat()})"
                new_alerts.append((device_id, alert_type, 'info', msg, batch_max_ts, 'open'))
                COOLDOWN[key] = batch_max_ts
        else:
            COOLDOWN.pop((device_id, 'FLATLINE'), None)
            
    return new_alerts

def resolve(alert_id: int):
    now = datetime.now(timezone.utc)
    db.execute(
        "UPDATE alert SET status = 'resolved', resolved_at = %s WHERE id = %s AND status = 'open'",
        (now, alert_id)
    )
