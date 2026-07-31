import logging
from datetime import datetime, timezone, timedelta
from typing import Literal

from .. import db
from ..config import settings
from ..schemas import ReadingFrame

from .health import OVERLOAD_PCT, WARNING_PCT, FLATLINE_MINUTES

log = logging.getLogger(__name__)

# In-memory deduplication dict: (device_id, alert_type) -> last_raised_ts
COOLDOWN: dict[tuple[int, str], datetime] = {}

AlertType = Literal['OVERLOAD', 'VOLTAGE_SAG', 'FREQ_DEVIATION', 'PF_LOW', 'FLATLINE']
Severity = Literal['info', 'warning', 'critical']

def evaluate(frame: ReadingFrame, rated_load_kw: float) -> tuple[float, list[tuple]]:
    m = frame.metrics
    now = frame.ts
    
    triggers: dict[str, tuple[Severity, str]] = {}
    
    # 1. OVERLOAD
    if m.active_power_kw > rated_load_kw * (OVERLOAD_PCT / 100.0):
        triggers['OVERLOAD'] = ('critical', f"Load {m.active_power_kw:.1f}kW > {OVERLOAD_PCT}% of rated {rated_load_kw}kW")
    elif m.active_power_kw > rated_load_kw * (WARNING_PCT / 100.0):
        triggers['OVERLOAD'] = ('warning', f"Load {m.active_power_kw:.1f}kW > {WARNING_PCT}% of rated {rated_load_kw}kW")
        
    # 2. VOLTAGE_SAG
    if m.voltage_v < 230 * 0.90:
        triggers['VOLTAGE_SAG'] = ('critical', f"Voltage sagged to {m.voltage_v:.1f}V (<90% of 230V)")
        
    # 3. FREQ_DEVIATION
    if abs(m.frequency_hz - 50.0) > 0.5:
        triggers['FREQ_DEVIATION'] = ('warning', f"Frequency deviation {m.frequency_hz:.2f}Hz")
        
    # 4. PF_LOW
    if m.power_factor < 0.85:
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

def sweep_flatlines(latest_map: dict[int, ReadingFrame], batch_max_ts: datetime) -> list[tuple]:
    """M4: Periodic staleness sweep over LATEST cache"""
    new_alerts = []
    for device_id, frame in latest_map.items():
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
