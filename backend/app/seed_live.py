"""Reference data for the live-data feed (docs/LIVE_DATA_PLAN.md).

    python -m app.seed_live

Idempotent and additive: it never touches the simulator's 6 substations or 120
devices, so both worlds can coexist while the switch is in progress.

Creates, from the live Energy-Charts catalogue rather than a hardcoded list:

  * 6 bidding zones as substations, with capacity summed from real installed power
  * one 'generation' device per production type per zone (66 measured)
  * one 'grid' Load device per zone — real total demand, the KPI headline
  * one 'grid' entity for Continental Europe frequency, shared by all six zones

Frequency belongs to the synchronous area, not to a country: DE, FR, NL, BE, AT
and CH all share one value, so it gets one entity rather than six copies.
"""

import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date

from . import db

API_BASE = "https://api.energy-charts.info"
USER_AGENT = "GridSight/0.1 (portfolio project; +https://energy.ravencrest.space)"
# Measured: 8 rapid catalogue calls are fine, the 9th draws a 429.
REQUEST_SPACING_S = 1.5

# --- zones -------------------------------------------------------------------
# (api country code, bidding zone, display region, lat, lng)
ZONES = [
    ("de", "DE-LU", "Germany / Luxembourg", 51.1657, 10.4515),
    ("fr", "FR", "France", 46.6034, 1.8883),
    ("nl", "NL", "Netherlands", 52.1326, 5.2913),
    ("be", "BE", "Belgium", 50.5039, 4.4699),
    ("at", "AT", "Austria", 47.5162, 14.5501),
    ("ch", "CH", "Switzerland", 46.8182, 8.2275),
]

# Continental Europe synchronous area — all six zones sit inside it.
CE_ZONE_NAME = "Continental Europe"
FREQ_LABEL = "ce_frequency"

# --- what counts as a device -------------------------------------------------
# /public_power mixes generation with aggregates and flows. These are not
# production and must not become devices: 'Renewable share of load' is a
# percentage, 'Load' is demand (modelled separately as a zone entity), and
# 'Cross border electricity trading' is a flow that goes negative.
LOAD_TYPE = "Load"
NOT_GENERATION = {
    LOAD_TYPE,
    "Residual load",
    "Renewable share of load",
    "Renewable share of generation",
    "Cross border electricity trading",
    "Hydro pumped storage consumption",
}
# Consumption series are negative by definition — storage charging, not output.
# Matched on the word rather than by name because the naming is not consistent
# across zones: DE publishes "Hydro pumped storage consumption", FR publishes
# "Battery Consumption". Listing DE's name alone let 248 negative French values
# through, which the ingest clamp then silently rewrote to 0.
CONSUMPTION_MARKER = "consumption"


def is_generation(name: str) -> bool:
    return name not in NOT_GENERATION and CONSUMPTION_MARKER not in name.lower()

# --- capacity ----------------------------------------------------------------
# /installed_power names do not match /public_power names one-for-one.
# 'Solar' generation is rated 'Solar AC' (grid-facing) and 'Solar DC' (panels);
# AC is the correct denominator for a utilisation figure.
CAPACITY_ALIAS = {"Solar": "Solar AC"}
# Forward-looking build-out targets, not installed plant.
CAPACITY_SKIP = ("planned",)
# Types with no published capacity keep rated_load_kw = 0.0, which device_health
# already reads as "no utilisation" rather than dividing by zero. Honest: the
# capacity is unknown, so no utilisation is claimed.
UNKNOWN_CAPACITY = 0.0

MW_TO_KW = 1_000.0
GW_TO_KW = 1_000_000.0


def _get(path: str, **params) -> dict:
    """One catalogue request, throttled and retried.

    Energy-Charts rate-limits even though no limit is documented: seeding six
    zones back to back (two calls each) reliably drew a 429 on the ninth. It is
    a free public-good API, so pace the requests rather than hammering it.
    """
    qs = "&".join(f"{k}={v}" for k, v in params.items())
    req = urllib.request.Request(f"{API_BASE}/{path}?{qs}", headers={"User-Agent": USER_AGENT})

    delay = 5.0
    for attempt in range(1, 5):
        time.sleep(REQUEST_SPACING_S)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            print(f"    . rate-limited, waiting {delay:.0f}s")
            time.sleep(delay)
            delay *= 2
    raise RuntimeError("unreachable")


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def installed_capacity_kw(country: str) -> dict[str, float]:
    """Latest actually-installed capacity per type, in kW.

    Two traps: the series runs to 2030 with nulls for future years, so "last
    non-null" would silently return a projection; and the 'planned' entries peak
    in 2030 by design. Both are filtered on the current year.
    """
    try:
        payload = _get("installed_power", country=country, time_step="yearly")
    except Exception as e:  # noqa: BLE001 — a missing capacity feed is not fatal
        print(f"    ! installed_power unavailable for {country}: {e}")
        return {}

    this_year = date.today().year
    years = payload.get("time", [])
    out: dict[str, float] = {}
    for p in payload.get("production_types", []):
        name = p["name"]
        if any(s in name.lower() for s in CAPACITY_SKIP):
            continue
        latest = None
        for yr, v in zip(years, p.get("data", [])):
            if v is None:
                continue
            try:
                if int(yr) > this_year:
                    continue
            except ValueError:
                continue
            latest = v
        if latest is not None:
            out[name] = float(latest) * GW_TO_KW
    return out


def generation_types(country: str) -> list[str]:
    """Production types this zone actually publishes, aggregates removed."""
    payload = _get("public_power", country=country, start=date.today().isoformat(),
                   end=date.today().isoformat())
    return [
        p["name"] for p in payload.get("production_types", [])
        if is_generation(p["name"])
    ]


def _upsert_substation(name: str, region: str, capacity_kw: float, lat: float, lng: float) -> int:
    row = db.query_one("SELECT id FROM substation WHERE name = %s", (name,))
    if row:
        db.execute("UPDATE substation SET capacity_kw = %s WHERE id = %s", (capacity_kw, row["id"]))
        return row["id"]
    return db.query_one(
        "INSERT INTO substation (name, region, capacity_kw, lat, lng) "
        "VALUES (%s, %s, %s, %s, %s) RETURNING id",
        (name, region, capacity_kw, lat, lng),
    )["id"]


def _upsert_device(substation_id: int, device_type: str, label: str, rated_kw: float) -> int:
    row = db.query_one("SELECT id FROM device WHERE label = %s", (label,))
    if row:
        db.execute("UPDATE device SET rated_load_kw = %s WHERE id = %s", (rated_kw, row["id"]))
        return row["id"]
    return db.query_one(
        "INSERT INTO device (substation_id, device_type, label, rated_load_kw, status) "
        "VALUES (%s, %s, %s, %s, 'online') RETURNING id",
        (substation_id, device_type, label, rated_kw),
    )["id"]


def seed() -> None:
    # Frequency is a property of the synchronous area, so it gets its own zone
    # rather than being duplicated across the six.
    ce_id = _upsert_substation(CE_ZONE_NAME, "Synchronous area", 0.0, 50.1109, 8.6821)
    _upsert_device(ce_id, "grid", FREQ_LABEL, 0.0)
    print(f"{CE_ZONE_NAME}: frequency entity ready")

    total_devices = 0
    for country, bzn, region, lat, lng in ZONES:
        types = generation_types(country)
        capacity = installed_capacity_kw(country)

        rated: dict[str, float] = {}
        for t in types:
            key = CAPACITY_ALIAS.get(t, t)
            rated[t] = capacity.get(key, UNKNOWN_CAPACITY)

        zone_capacity = sum(rated.values())
        sub_id = _upsert_substation(bzn, region, zone_capacity, lat, lng)

        for t in types:
            _upsert_device(sub_id, "generation", f"{bzn.lower()}_{slug(t)}", rated[t])
        # Real total demand for the zone. A 'grid' entity, not generation.
        _upsert_device(sub_id, "grid", f"{bzn.lower()}_load", 0.0)

        known = sum(1 for t in types if rated[t] > 0)
        total_devices += len(types) + 1
        print(
            f"{bzn:6} {len(types):3} generation + 1 load | "
            f"capacity {zone_capacity / 1e6:8.1f} GW ({known}/{len(types)} types rated)"
        )

    print(f"\n{total_devices} live devices across {len(ZONES)} zones (+1 frequency entity)")
    print("Next: python -m app.poller --backfill-hours 24 --duration 300")


if __name__ == "__main__":
    db.pool.open()
    try:
        seed()
    except Exception as e:  # noqa: BLE001 — CLI entrypoint, a traceback helps nobody
        print(f"seed_live failed: {e}", file=sys.stderr)
        raise SystemExit(1)
