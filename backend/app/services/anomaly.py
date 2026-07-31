import logging
import numpy as np
from sklearn.ensemble import IsolationForest

from .. import db
from ..config import settings
from ..schemas import ReadingFrame
from .health import device_health

log = logging.getLogger(__name__)

MODEL_VERSION = "iforest-v0.1"
model = None

# In-memory rolling window per device (size 10)
WINDOWS: dict[int, list[ReadingFrame]] = {}

def init_model():
    global model
    query = """
        SELECT active_power_kw, voltage_v, current_a, frequency_hz, power_factor 
        FROM reading 
        WHERE ts >= NOW() - INTERVAL '1 day' 
        ORDER BY ts DESC 
        LIMIT 50000
    """
    rows = db.query(query)
    model = IsolationForest(contamination=0.05, random_state=42)
    if not rows:
        # Dummy fit if db is empty
        model.fit(np.zeros((10, 5)))
        log.warning("No backfill data. Fitted IsolationForest on dummy zeros.")
    else:
        data = np.array([[r["active_power_kw"], r["voltage_v"], r["current_a"], r["frequency_hz"], r["power_factor"]] for r in rows])
        model.fit(data)
        log.info(f"Fitted IsolationForest on {len(data)} backfill rows.")

def _detector_iforest_batch(metrics_list: list[list[float]]) -> np.ndarray:
    if model is None or not metrics_list:
        return np.zeros(len(metrics_list))
    scores = model.decision_function(np.array(metrics_list))
    # normalize loosely to [0, 1] where 1 is highly anomalous
    return (scores < 0).astype(int)  # IsolationForest returns < 0 for anomalies

def _detector_zscore(window: list[ReadingFrame]) -> float:
    if len(window) < 3:
        return 0.0
    powers = [f.metrics.active_power_kw for f in window]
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

    # Update windows and collect metrics
    metrics_list = []
    zscores = []
    for f in frames:
        device_id = f.device_id
        if device_id not in WINDOWS:
            WINDOWS[device_id] = []
        window = WINDOWS[device_id]
        window.append(f)
        if len(window) > 10:
            window.pop(0)

        m = f.metrics
        metrics_list.append([m.active_power_kw, m.voltage_v, m.current_a, m.frequency_hz, m.power_factor])
        zscores.append(_detector_zscore(window))

    # Batch evaluate isolation forest
    iforest_scores = _detector_iforest_batch(metrics_list)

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
