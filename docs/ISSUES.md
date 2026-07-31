# GridSight — Open Issues

Re-verified 2026-07-31 after the second fix pass. Everything below was reproduced against a live
server on the dev database.

**Status: 22 of 22 previously-reported issues closed. Both regressions fixed. 2 minor items remain,
neither blocking.**

The backend is in good shape. Batches 1–5 hold together end to end.

---

## Verified this pass

### Regressions — both fixed

| # | Was | Now |
|---|---|---|
| **R1** | partial batch → `HTTP 500`, `KeyError: 2` | **200**, and the absent device correctly got its FLATLINE alert. `DEVICE_SUBSTATION_CACHE` with a DB fallback is the right shape — it never misses, and it warms itself from `known` on every batch |
| **R2** | clean backfill raised **117** spurious FLATLINE alerts | **zero**. Comparing against `batch_max_ts` instead of wall clock is exactly right, and it keeps the sweep correct for live traffic too |

### Previously open

| # | Was | Now |
|---|---|---|
| **B1** | 4-fault reading scored 0.4808, `is_anomaly=False` | **0.6500, `is_anomaly=True`**. The critical-rule override plus computing the z-score at the correct point in the window sequence both landed |
| **H4** | `ORDER BY random()` scanned the full day | `ORDER BY ts DESC LIMIT 50000` — index-backed |
| **N1** | `original_cost` passed but silently dropped | gone |
| **N3** | energy register re-randomised each run | **resumes**: saved 53040.38 → next run's first reading 53040.39 |
| **N4** | status hardcoded `"online"` | real device status threaded through `score_batch` |
| **M4b** | FLATLINE window hardcoded | `FLATLINE_MINUTES` in `health.py` with the other thresholds |
| **L4** | invalid `severity` returned `[]` | **422** |
| **L6** | import wedged mid-file | at the top |

Also still holding from the previous pass: **B2** (partial hours — 10.0 kWh / €3.20, exact),
**B3** (15:30 UTC → peak), **B4** (backfill 4.8 s), **H1**, **H2**, **H3**, **H5**, **M1**, **M2**,
**M3**, **M5**, **M6**, **L1**, **L2**, **L3**.

### Regression sweep — no breakage

- WebSocket isolation, unsubscribe, and queue sizing: **3/3 pass**, queue now honours `client_queue_max`.
- Stalled-client back-pressure: healthy peer received **200 frames** and stayed live (15 ms) through a 900-frame flood.
- Live delivery latency: **20.6 ms**.
- Test suite: **11 passed**, three consecutive runs, no ordering dependence.
- Full integration backfill with four injected faults: **0 tracebacks, 0 HTTP 500s**.

### Anomaly calibration — measured clean

42,120 readings, one injected OVERLOAD on `dev_014`:

- **360 flagged (0.85%) — all 360 are `dev_014`**, i.e. 100% of its readings.
- **Zero false positives** across the other 119 devices.
- 6 OVERLOAD alerts = one per 5-minute cooldown window across 30 minutes. Correct.

Cost arithmetic re-checked: €46.40 baseline, €39.20 shifted at 50%, €7.20 savings, 15.52%,
50 kWh moved. Exact.

---

## Remaining — minor

### 1. A meter that never reports is invisible to the flatline sweep
`services/alerts.py:70`

`sweep_flatlines` iterates `LATEST`, which only ever contains devices that have sent at least one
reading. A device seeded `online` that has been dead since process start never enters the cache and
is never swept.

**Evidence:** the integration run injected `dev_033:FLATLINE`. It produced 0 readings and **0
FLATLINE alerts**. The "reported, then stopped" case works correctly (verified separately — device 2
was flagged while absent from the batch).

Doc §06 says "meter stopped reporting", so this is arguably out of scope. But after an API restart
every device is in this state, so nothing is flatline-detectable until it reports once. If you want
it covered, seed `LATEST` from the DB's last-known reading per device at startup — the
`LATEST_PER_DEVICE` lateral query in `routers/api.py` already does exactly that lookup.

### 2. `.simulator_state.json` is not ignored
`app/.simulator_state.json`

A runtime artifact now lives in the source tree and isn't in `.gitignore`. Add it.

### Nitpick

`services/anomaly.py:99` — `rule_scores[i] == 1.0` is exact float equality on the override. It works
because `evaluate` assigns the literal `1.0`, but `>= 1.0` is one character and can't drift.

---

## Test coverage

11 tests, stable across repeated runs. Worth adding, since each of these was a real bug that shipped
silently and is now correct:

- partial-hour kWh (B2) and peak-window timezone (B3) — both were expensive arithmetic errors,
- a partial ingest batch that triggers the flatline sweep (R1 + R2 in one test),
- alert frames arriving over the WebSocket (H2) and `status` populated on a live frame (H3).

The WS isolation / back-pressure checks I ran are worth folding in too — note that both of my
scratch tests failed on this pass purely because they still used the old singular `substation_id`
subscribe key, which is a good argument for keeping protocol assertions inside the repo's suite
rather than in ad-hoc scripts.
