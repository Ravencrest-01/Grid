"""Single home for the load thresholds that decide a node's colour.

Batch 4's OVERLOAD rule reads the same constants, so "overloaded" means one thing
whether it arrives via the topology view or via an alert.
"""

OVERLOAD_PCT = 100.0   # load above rated -> critical
WARNING_PCT = 85.0     # approaching rated -> warning
FLATLINE_MINUTES = 5   # elapsed minutes before a device is considered flatlined


def device_health(
    status: str,
    load_kw: float | None,
    rated_load_kw: float,
    open_alerts: int = 0,
    critical_alerts: int = 0,
) -> str:
    if status != "online":
        return "offline"
    if critical_alerts:
        return "critical"
    pct = 100.0 * (load_kw or 0.0) / rated_load_kw if rated_load_kw else 0.0
    if pct >= OVERLOAD_PCT:
        return "critical"
    if open_alerts or pct >= WARNING_PCT:
        return "warning"
    return "normal"


def substation_health(load_pct: float, open_alerts: int, critical_alerts: int, online: int) -> str:
    if online == 0:
        return "offline"
    if critical_alerts or load_pct >= OVERLOAD_PCT:
        return "critical"
    if open_alerts or load_pct >= WARNING_PCT:
        return "warning"
    return "normal"
