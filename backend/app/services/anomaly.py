import logging
from datetime import timezone

import numpy as np
from sklearn.ensemble import IsolationForest

from .. import db
from ..config import settings
from ..schemas import ReadingFrame
from .health import device_health

log = logging.getLogger(__name__)

MODEL_VERSION = "iforest-power-v0.2"
model = None

# In-memory rolling window per device (size 10)
WINDOWS: dict[int, list[ReadingFrame]] = {}

# Per-device shape learned at fit time: {device_id: {"scale": float, "hourly": [24]}}
PROFILES: dict[int, dict] = {}

FIT_DAYS = 7
MIN_SAMPLES_PER_DEVICE = 24   # below this a profile is noise, not a shape
EPS = 1e-6

FEATURE_SQL = f"""
SELECT device_id,
       extract(hour FROM ts AT TIME ZONE 'UTC')::int AS hour,
       active_power_kw
FROM reading
WHERE active_power_kw IS NOT NULL
  AND ts >= now() - INTERVAL '{FIT_DAYS} days'
ORDER BY device_id, ts
"""


def power_features(power: float, prev: float | None, hour: int, profile: dict) -> list[float]:
    """Three dimensionless features, from power alone.

    Dimensionless is the whole point: German solar peaks at 54,000,000 kW and
    geothermal runs at 13,000 kW, so raw power would let one device's normal
    look like another's catastrophe. Dividing by the device's own median puts
    every device on the same axis, which is what lets a single forest cover a
    grid of wildly different scales.

      level  how far from this device's typical output
      ramp   how fast it moved since the last sample
      tod    how far from what this device usually does at this hour

    `tod` is the one that earns its keep on real data: solar at 0 kW is normal
    at midnight and a total outage at noon, and only the hour distinguishes them.
    """
    scale = profile["scale"]
    typical = profile["hourly"][hour]
    return [
        power / scale,
        ((power - prev) / scale) if prev is not None else 0.0,
        (power - typical) / scale,
    ]


def init_model():
    """Fit on real history, per-device-normalised.

    Replaces a 5-metric forest that could not score live data at all: real feeds
    publish power and frequency but never voltage, current or power factor, so
    every live row had an incomplete vector and the detector abstained on all of
    them. Power is the one metric both populations share.
    """
    global model
    PROFILES.clear()
    model = IsolationForest(contamination=0.02, random_state=42)

    by_device: dict[int, list[tuple[int, float]]] = {}
    for r in db.query(FEATURE_SQL):
        by_device.setdefault(r["device_id"], []).append((r["hour"], r["active_power_kw"]))

    rows: list[list[float]] = []
    for device_id, samples in by_device.items():
        if len(samples) < MIN_SAMPLES_PER_DEVICE:
            continue
        powers = np.array([p for _, p in samples], dtype=float)
        scale = float(np.median(np.abs(powers)))
        if scale < EPS:
            continue  # a device that never produced has no shape to learn

        hourly = [0.0] * 24
        for h in range(24):
            at_h = powers[[i for i, (hh, _) in enumerate(samples) if hh == h]]
            hourly[h] = float(np.median(at_h)) if at_h.size else float(np.median(powers))

        profile = {"scale": scale, "hourly": hourly}
        PROFILES[device_id] = profile

        prev = None
        for hour, power in samples:
            rows.append(power_features(power, prev, hour, profile))
            prev = power

    if not rows:
        model.fit(np.zeros((10, 3)))
        log.warning("No history. Fitted IsolationForest on dummy zeros.")
        return
    model.fit(np.array(rows))
    log.info("Fitted %s on %d rows across %d devices.", MODEL_VERSION, len(rows), len(PROFILES))

def _detector_iforest_batch(frames: list[ReadingFrame]) -> np.ndarray:
    """Score frames whose device has a learned profile.

    A device with no profile — never seen at fit time, or never produced — scores
    0.0 and is carried by the rules. That is abstention, not a verdict of normal;
    it is the honest answer when there is no shape to compare against.
    """
    out = np.zeros(len(frames))
    if model is None or not frames:
        return out

    idx, rows = [], []
    for i, f in enumerate(frames):
        power = f.metrics.active_power_kw
        profile = PROFILES.get(f.device_id)
        if power is None or profile is None:
            continue
        window = WINDOWS.get(f.device_id) or []
        prev = next(
            (
                w.metrics.active_power_kw
                for w in reversed(window[:-1])
                if w.metrics.active_power_kw is not None
            ),
            None,
        )
        idx.append(i)
        rows.append(power_features(power, prev, f.ts.astimezone(timezone.utc).hour, profile))

    if not rows:
        return out
    out[idx] = (model.decision_function(np.array(rows)) < 0).astype(int)
    return out


def _detector_zscore(window: list[ReadingFrame]) -> float:
    # Frames without a power reading carry no signal for this detector; drop them
    # rather than substituting a value that would look like a step change.
    powers = [f.metrics.active_power_kw for f in window if f.metrics.active_power_kw is not None]
    if len(powers) < 3:
        return 0.0
    alpha = 0.3  # roughly equivalent to 10-period span
    ewma = powers[0]
    ewmvar = 0.0
    for p in powers[1:-1]:
        delta = p - ewma
        ewma += alpha * delta
        ewmvar = (1 - alpha) * (ewmvar + alpha * delta**2)
    std = np.sqrt(ewmvar) + 1e-6
    z = abs(powers[-1] - ewma) / std
    # 3σ band normalisation
    return np.clip(z / 3.0, 0.0, 1.0)

def score_batch(frames: list[ReadingFrame], rule_scores: list[float], rated_loads: list[float], statuses: list[str]) -> list[tuple[float, bool]]:
    """Score a batch of readings, record it to DB, return list of (score, is_anomaly)."""
    if not frames:
        return []

    # Update windows, then score. Windows are appended first so the forest's
    # ramp feature can see the previous sample for this device.
    zscores = []
    for f in frames:
        device_id = f.device_id
        if device_id not in WINDOWS:
            WINDOWS[device_id] = []
        window = WINDOWS[device_id]
        window.append(f)
        if len(window) > 10:
            window.pop(0)

        zscores.append(_detector_zscore(window))

    # Batch evaluate isolation forest
    iforest_scores = _detector_iforest_batch(frames)

    # 4. Final blend
    results = []
    for i, f in enumerate(frames):
        # Extract features for blending
        m = f.metrics
        status = device_health(statuses[i], m.active_power_kw, rated_loads[i], 0, 0)
        f.status = status
        
        # We blend the zscore of voltage & frequency, plus the iforest score, plus the explicit rule score
        # Using weights: 0.35 baseline (zscore), 0.40 model, 0.25 explicit rules
        blend = (
            0.35 * zscores[i] +
            0.40 * float(iforest_scores[i]) +
            0.25 * rule_scores[i]
        )
        
        # B1: Anomaly if blend is high enough, OR if any critical rule fired (rule_score == 1.0)
        is_anomaly = bool(blend >= settings.anomaly_threshold) or (rule_scores[i] == 1.0)
        f.score = float(blend)
        results.append((float(blend), bool(is_anomaly)))

    return results
