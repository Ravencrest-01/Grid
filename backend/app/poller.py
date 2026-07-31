"""Live grid data poller (docs/LIVE_DATA_PLAN.md).

    python -m app.poller --duration 300
    python -m app.poller --backfill-minutes 60 --duration 600

The sibling of simulator.py: it produces readings and POSTs them to /api/ingest,
which is the same path a real meter feed takes. Everything downstream — anomaly
scoring, alerts, the hub, the WebSocket, the frontend — is unchanged.

Batch 1 covers the frequency feed only. Source is the Energy-Charts API
(Fraunhofer ISE), which needs no key and publishes Continental Europe grid
frequency at 1-second resolution. Licence CC BY 4.0, data from
Bundesnetzagentur | SMARD.de — attribution is a licence obligation, see §9.

Frequency is a property of the synchronous area, not of any one country: DE, FR,
NL, BE, AT and CH all share it. So this writes one series against the single
zone-level entity created by seed_live.py, rather than copying the same number
onto 93 devices.
"""

import argparse
import functools
import time
from datetime import datetime, timedelta, timezone

import httpx

from .config import settings
# One definition of what counts as an entity: the seed creates devices from these
# rules, the poller must map readings onto them by exactly the same rules.
from .seed_live import LOAD_TYPE, MW_TO_KW, ZONES, is_generation, slug

# --- source ------------------------------------------------------------------
API_BASE = "https://api.energy-charts.info"
# A public good with no auth and no rate limit published. Identify ourselves and
# poll no faster than the data actually changes.
USER_AGENT = "GridSight/0.1 (portfolio project; +https://energy.ravencrest.space)"
ATTRIBUTION = "Energy-Charts (Fraunhofer ISE), CC BY 4.0 — Bundesnetzagentur | SMARD.de"

# stdout is block-buffered when redirected, which makes a long-running poller
# look hung. Every line here is progress output, so flush all of it.
log = functools.partial(print, flush=True)

# The upstream publishes 1 Hz, but /frequency returns a whole day per call
# (~86k points measured). Always window it, and never re-fetch the day.
POLL_INTERVAL_S = 30
FETCH_WINDOW_S = 90        # overlap the poll interval so a slow response loses nothing
REQUEST_TIMEOUT_S = 30

# Storage: 1 Hz costs ~23 MB/day measured (265 bytes per reading across the
# reading and anomaly_score tables), which fills a 500 MB Supabase free tier in
# about three weeks. Keep one sample per window instead.
DOWNSAMPLE_S = 10
FREQ_NOMINAL_HZ = 50.0

# Generation publishes every 15 min (60 in BE/CH), so polling faster only burns
# the rate limit. Measured: the catalogue 429s at roughly the ninth rapid call.
POWER_INTERVAL_S = 300
ZONE_SPACING_S = 1.5
# -----------------------------------------------------------------------------


class UpstreamError(RuntimeError):
    """The upstream said no. Callers decide whether to back off or fall back."""


def fetch_frequency(
    client: httpx.Client, start: datetime, end: datetime, country: str = "de"
) -> list[tuple[datetime, float]]:
    """Real grid frequency as [(ts, hz)], oldest first.

    Returns [] rather than raising when the window simply holds no data yet —
    publication lags real time, so an empty tail is normal, not an error.
    """
    r = client.get(
        f"{API_BASE}/frequency",
        params={
            "country": country,
            "start": start.strftime("%Y-%m-%dT%H:%M"),
            "end": end.strftime("%Y-%m-%dT%H:%M"),
        },
        timeout=REQUEST_TIMEOUT_S,
    )
    if r.status_code != 200:
        raise UpstreamError(f"{r.status_code} from /frequency")

    payload = r.json()
    seconds = payload.get("unix_seconds") or []
    values = payload.get("data") or []

    out: list[tuple[datetime, float]] = []
    for sec, hz in zip(seconds, values):
        if hz is None:  # published but not yet measured
            continue
        out.append((datetime.fromtimestamp(sec, tz=timezone.utc), float(hz)))
    return out


def fetch_public_power(
    client: httpx.Client, country: str, start: datetime, end: datetime
) -> dict[str, list[tuple[datetime, float]]]:
    """Real generation per production type, in kW, keyed by upstream type name.

    Upstream publishes MW; converting here means nothing downstream has to learn
    a second unit. Resolution varies by zone — 15 min for DE/FR/NL/AT, 60 min for
    BE/CH — so callers must not assume a fixed step.
    """
    r = client.get(
        f"{API_BASE}/public_power",
        params={
            "country": country,
            "start": start.strftime("%Y-%m-%d"),
            "end": end.strftime("%Y-%m-%d"),
        },
        timeout=REQUEST_TIMEOUT_S,
    )
    if r.status_code != 200:
        raise UpstreamError(f"{r.status_code} from /public_power({country})")

    payload = r.json()
    stamps = [datetime.fromtimestamp(s, tz=timezone.utc) for s in payload.get("unix_seconds") or []]

    series: dict[str, list[tuple[datetime, float]]] = {}
    for p in payload.get("production_types", []):
        name = p["name"]
        if name != LOAD_TYPE and not is_generation(name):
            continue  # aggregates, flows and consumption are not entities
        points = [
            (ts, float(v) * MW_TO_KW)
            for ts, v in zip(stamps, p.get("data") or [])
            if v is not None  # published but not yet measured
        ]
        if points:
            series[name] = points
    return series


def fetch_price(
    client: httpx.Client, bzn: str, start: datetime, end: datetime
) -> list[tuple[datetime, float]]:
    """Day-ahead spot price for a bidding zone, EUR/MWh.

    Published per zone in local time and at differing resolution — 15 min for
    DE-LU/FR/NL/AT, 60 min for BE/CH — so callers must not assume a step.
    """
    r = client.get(
        f"{API_BASE}/price",
        params={"bzn": bzn, "start": start.strftime("%Y-%m-%d"), "end": end.strftime("%Y-%m-%d")},
        timeout=REQUEST_TIMEOUT_S,
    )
    if r.status_code != 200:
        raise UpstreamError(f"{r.status_code} from /price({bzn})")

    payload = r.json()
    stamps = payload.get("unix_seconds") or []
    values = payload.get("price") or []
    return [
        (datetime.fromtimestamp(sec, tz=timezone.utc), float(v))
        for sec, v in zip(stamps, values)
        if v is not None
    ]


def poll_prices(client: httpx.Client, api: str, zone_ids: dict[str, int], days: int) -> int:
    """One pass over all six zones' price curves."""
    end = datetime.now(timezone.utc) + timedelta(days=1)   # day-ahead is published forward
    start = end - timedelta(days=days + 1)
    accepted = 0

    for _, bzn, *_ in ZONES:
        substation_id = zone_ids.get(bzn)
        if substation_id is None:
            log(f"[poller] ! no zone {bzn!r}; run app.seed_live")
            continue
        time.sleep(ZONE_SPACING_S)
        try:
            points = with_retry(fetch_price, client, bzn, start, end)
        except (UpstreamError, httpx.HTTPError) as e:
            log(f"[poller] {bzn}: price unavailable ({e}); skipping")
            continue
        if not points:
            continue
        payload = [
            {"substation_id": substation_id, "ts": ts.isoformat(), "eur_mwh": v}
            for ts, v in points
        ]
        r = client.post(
            f"{api}/api/prices", json=payload,
            headers={"X-Ingest-Token": settings.ingest_token}, timeout=REQUEST_TIMEOUT_S,
        )
        r.raise_for_status()
        result = r.json()
        accepted += result.get("accepted", 0)
        prices = [v for _, v in points]
        log(
            f"[poller] {bzn:6} {len(points):4} prices "
            f"EUR {min(prices):7.2f}..{max(prices):7.2f}/MWh -> accepted {result.get('accepted')}"
        )
    return accepted


def power_readings(
    labels: dict[str, int], bzn: str, series: dict[str, list[tuple[datetime, float]]]
) -> list[dict]:
    """Map per-type series onto ingest payloads for the seeded devices.

    Only active_power_kw is set. A generation total has no voltage, current or
    power factor, so those stay absent rather than zero.
    """
    out: list[dict] = []
    for name, points in series.items():
        label = f"{bzn.lower()}_load" if name == LOAD_TYPE else f"{bzn.lower()}_{slug(name)}"
        device_id = labels.get(label)
        if device_id is None:
            # A type appeared upstream that the seed has not created. Say so —
            # dropping it silently is how a feed quietly loses a fuel source.
            log(f"[poller] ! no device for {label!r}; run app.seed_live")
            continue
        out.extend(
            {"device_id": device_id, "ts": ts.isoformat(), "active_power_kw": kw}
            for ts, kw in points
        )
    return out


def downsample(
    samples: list[tuple[datetime, float]], window_s: int = DOWNSAMPLE_S
) -> list[tuple[datetime, float]]:
    """One sample per window: the one furthest from nominal.

    Deliberately NOT the mean. The whole reason to watch frequency is the
    excursion, and averaging is exactly what smooths an excursion away — a
    200 mHz dip lasting two seconds vanishes into a 10-second mean. Keeping the
    extreme preserves every value the alert rules care about while cutting
    stored rows tenfold, and it never invents a number that was not measured.

    The cost is honest and worth stating: the series becomes worst-case per
    window rather than a faithful waveform, so it is not the right input for
    computing an average frequency.
    """
    if window_s <= 1:
        return samples

    buckets: dict[int, tuple[datetime, float]] = {}
    for ts, hz in samples:
        key = int(ts.timestamp()) // window_s
        best = buckets.get(key)
        if best is None or abs(hz - FREQ_NOMINAL_HZ) > abs(best[1] - FREQ_NOMINAL_HZ):
            buckets[key] = (ts, hz)
    return [buckets[k] for k in sorted(buckets)]


def with_retry(fn, *args, attempts: int = 4, **kwargs):
    """Call an upstream fetch with exponential backoff.

    Two failure modes seen in practice, both transient: intermittent 404s with
    identical parameters that succeed on retry, and 429s once roughly nine calls
    land in quick succession. A free public API is allowed to wobble; a backfill
    that dies on it is not.
    """
    delay = 2.0
    for attempt in range(1, attempts + 1):
        try:
            return fn(*args, **kwargs)
        except (UpstreamError, httpx.HTTPError) as e:
            if attempt == attempts:
                raise
            log(f"[poller] {e}; retry {attempt}/{attempts - 1} in {delay:.0f}s")
            time.sleep(delay)
            delay *= 2
    return None


def fetch_frequency_retrying(
    client: httpx.Client, start: datetime, end: datetime, attempts: int = 4
) -> list[tuple[datetime, float]]:
    return with_retry(fetch_frequency, client, start, end, attempts=attempts)


def to_readings(device_id: int, samples: list[tuple[datetime, float]]) -> list[dict]:
    """Map upstream samples onto the ingest payload.

    Only frequency is set. The other four metrics are omitted entirely rather
    than zero-filled: absent means NULL all the way to the database, so no rule
    fires on a metric this source does not measure.
    """
    return [
        {"device_id": device_id, "ts": ts.isoformat(), "frequency_hz": hz}
        for ts, hz in samples
    ]


def post_batch(client: httpx.Client, api: str, readings: list[dict]) -> dict:
    if not readings:
        return {"accepted": 0, "clamped": 0, "rejected": 0}
    r = client.post(
        f"{api}/api/ingest",
        json=readings,
        headers={"X-Ingest-Token": settings.ingest_token},
        timeout=REQUEST_TIMEOUT_S,
    )
    r.raise_for_status()
    return r.json()


def device_labels(client: httpx.Client, api: str) -> dict[str, int]:
    """label -> id for every seeded device, fetched once."""
    r = client.get(f"{api}/api/devices", timeout=REQUEST_TIMEOUT_S)
    r.raise_for_status()
    return {d["label"]: int(d["id"]) for d in r.json()}


def resolve_device_id(client: httpx.Client, api: str, label: str) -> int:
    """Find one seeded entity by its label."""
    device_id = device_labels(client, api).get(label)
    if device_id is None:
        raise SystemExit(f"No device labelled {label!r}. Run: python -m app.seed_live")
    return device_id


def poll_power(client: httpx.Client, api: str, labels: dict[str, int], days: int) -> int:
    """One pass over all six zones. Returns readings accepted."""
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=days)
    accepted = 0

    for country, bzn, *_ in ZONES:
        time.sleep(ZONE_SPACING_S)  # the catalogue rate-limits
        try:
            series = with_retry(fetch_public_power, client, country, start, end)
        except (UpstreamError, httpx.HTTPError) as e:
            log(f"[poller] {bzn}: upstream unavailable ({e}); skipping this pass")
            continue

        payload = power_readings(labels, bzn, series)
        if not payload:
            continue
        result = post_batch(client, api, payload)
        accepted += result.get("accepted", 0)
        log(
            f"[poller] {bzn:6} {len(series):2} types, {len(payload):5} readings "
            f"-> accepted {result.get('accepted')}, clamped {result.get('clamped')}, "
            f"rejected {result.get('rejected')}"
        )
    return accepted


def zone_ids(client: httpx.Client, api: str) -> dict[str, int]:
    """bidding zone name -> substation id."""
    r = client.get(f"{api}/api/substations", timeout=REQUEST_TIMEOUT_S)
    r.raise_for_status()
    return {s["name"]: int(s["id"]) for s in r.json()}


def run(
    api: str, label: str, duration: int, backfill_minutes: int,
    power_days: int, price_days: int,
) -> None:
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(headers=headers) as client:
        labels = device_labels(client, api)
        device_id = labels.get(label)
        if device_id is None:
            raise SystemExit(f"No device labelled {label!r}. Run: python -m app.seed_live")
        log(f"[poller] {label} -> device_id={device_id}")
        log(f"[poller] {len(labels)} devices known")
        log(f"[poller] source: {ATTRIBUTION}")

        if power_days:
            total = poll_power(client, api, labels, power_days)
            log(f"[poller] generation backfill {power_days}d: {total} readings accepted")

        if price_days:
            total = poll_prices(client, api, zone_ids(client, api), price_days)
            log(f"[poller] price backfill {price_days}d: {total} prices accepted")

        seen_through: datetime | None = None
        last_power = time.monotonic()

        if backfill_minutes:
            now = datetime.now(timezone.utc)
            start = now - timedelta(minutes=backfill_minutes)
            raw = fetch_frequency_retrying(client, start, now)
            samples = downsample(raw)
            result = post_batch(client, api, to_readings(device_id, samples))
            if samples:
                seen_through = samples[-1][0]
            log(
                f"[poller] backfill {backfill_minutes}m: {len(raw)} raw "
                f"-> {len(samples)} stored -> {result}"
            )

        if duration <= 0:
            return

        deadline = time.monotonic() + duration
        while time.monotonic() < deadline:
            now = datetime.now(timezone.utc)
            start = seen_through or (now - timedelta(seconds=FETCH_WINDOW_S))
            try:
                samples = fetch_frequency(client, start, now)
            except (UpstreamError, httpx.HTTPError) as e:
                # Upstream wobble is expected on a free public API. Skip this
                # tick; the next window overlaps and picks up what we missed.
                log(f"[poller] upstream unavailable ({e}); retrying next tick")
                time.sleep(POLL_INTERVAL_S)
                continue

            fresh = [s for s in samples if seen_through is None or s[0] > seen_through]
            # Downsample after the freshness filter, so a window is only ever
            # reduced once and a partial window is not re-emitted next tick.
            reduced = downsample(fresh)
            if reduced:
                result = post_batch(client, api, to_readings(device_id, reduced))
                seen_through = reduced[-1][0]
                hz = [h for _, h in reduced]
                log(
                    f"[poller] {len(fresh)} raw -> {len(reduced)} stored "
                    f"{min(hz):.3f}-{max(hz):.3f}Hz -> {result}"
                )
            else:
                log("[poller] no new samples (upstream lags real time)")

            # Generation moves every 15 minutes; poll it on its own clock rather
            # than on the frequency loop's.
            if time.monotonic() - last_power >= POWER_INTERVAL_S:
                poll_power(client, api, labels, days=1)
                last_power = time.monotonic()

            time.sleep(POLL_INTERVAL_S)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--api", default="http://127.0.0.1:8000")
    p.add_argument("--label", default="ce_frequency", help="seeded device label")
    p.add_argument("--duration", type=int, default=300, help="seconds to stream; 0 = backfill only")
    p.add_argument("--backfill-minutes", type=int, default=0, help="frequency history")
    p.add_argument("--power-days", type=int, default=0, help="generation history, all 6 zones")
    p.add_argument("--price-days", type=int, default=0, help="day-ahead price history, all 6 zones")
    args = p.parse_args()
    run(args.api, args.label, args.duration, args.backfill_minutes,
        args.power_days, args.price_days)


if __name__ == "__main__":
    main()
