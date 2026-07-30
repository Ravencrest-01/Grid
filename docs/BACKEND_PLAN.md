# GridSight — Backend Plan

Source of truth: `Documentation/GridSight_Documentation.pdf` (v1.0, 22 pages).
This plan covers **backend only** (roadmap phases 2, 3, 5, 6 — phase 1 schema/simulator is rebuilt here too since the code was removed).

---

## 1. What we're building

A FastAPI app that:

1. **Ingests** meter readings, validates/clamps them, persists them, and fans them out live.
2. **Serves** the 11 REST endpoints + 1 WebSocket endpoint from doc §05.
3. **Scores** each reading with the 3-detector ensemble (§06) and raises typed, de-duplicated alerts.
4. **Prices** consumption against tariffs and runs demand-response simulations (§08).

A separate **simulator worker** process emits readings for ~120 devices across 6 substations and POSTs them to the ingest endpoint — matching the doc's deployment topology (Render API container + Render worker), so nothing has to change when it's deployed for real.

---

## 2. Environment reality vs. the doc

The doc targets TimescaleDB + Redis. Neither is available on this machine. The doc itself sanctions the fallbacks (§09 "Managed-service fallback"), so:

| Doc says | We build | Why | Upgrade path |
|---|---|---|---|
| TimescaleDB hypertable | Plain Postgres 16 table + `(device_id, ts DESC)` index | No Docker/Timescale locally | `SELECT create_hypertable('reading','ts')` — schema is unchanged |
| Continuous aggregates | `date_trunc()` bucketing in the query, bucket auto-picked by window size | Same reason | Swap the query to hit the CAGG view |
| Redis latest-value cache | In-process `dict[device_id] -> reading`, written by ingest | Redis not installed | Drop in Redis when >1 API instance |
| Redis pub/sub fan-out | In-process `asyncio` broadcast in HubService | Same | Same |
| MQTT device feed | Simulator → `POST /api/ingest` (batched, token-guarded) | No brokers, and HTTP is what the worker/API split needs anyway | Add an MQTT consumer that calls the same `IngestService` |

**Ceiling of these shortcuts:** correct for exactly one API process. The moment there are two, the latest-value cache goes stale for half the clients and WS subscribers only see frames ingested by their own instance. Every one of them is marked with a `ponytail:` comment naming the fix.

Existing DB (`gridsight`/`gridsight` @ `localhost:5433`) holds tables from the deleted build. **Batch 1 drops and recreates them** — it's dev seed data, nothing to preserve.

---

## 3. Deliberate simplifications (say the word and I build the full version)

| Doc / convention | Simplification | Add it when |
|---|---|---|
| Alembic migrations | Single idempotent `schema.sql` applied by `python -m app.db init` | The schema has to change without dropping data — i.e. first real deploy |
| Per-endpoint router modules | One `routers/api.py` for all 11 REST routes + `routers/ws.py` | `api.py` passes ~300 lines |
| 6 named service classes (§05) | 6 **modules of functions**, no classes; `readings`/`alerts` logic starts inline and is extracted on the second caller | A service grows state that isn't a module-level cache |
| Auth / `app_user` login | `app_user` + `user_subscription` tables exist and are seeded, but there is **no login**. WS subscribes by substation id, unauthenticated | The dashboard needs per-user saved views |
| Ingest auth | One shared-secret header (`X-Ingest-Token`) | Real meters, real keys |
| Alert de-dup store | In-memory dict of `(device_id, alert_type) -> last_raised`, 5 min cooldown (§05 describes exactly this) | Multi-instance API |
| Trained/persisted IsolationForest | Fit on the seeded backfill window at startup, held in memory, `model_version` recorded on every score | You need reproducible A/B across restarts → pickle to disk |

---

## 4. API contract (verbatim from doc §05, plus one internal route)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/summary` | total load, active alerts, node counts by status |
| GET | `/api/substations` | with rolled-up health |
| GET | `/api/substations/{id}` | with its devices |
| GET | `/api/devices` | filters: `substation_id`, `status` |
| GET | `/api/devices/{id}/latest` | from the in-process cache, DB fallback |
| GET | `/api/devices/{id}/readings` | params `from`, `to`, `bucket` (`auto` default) |
| GET | `/api/anomalies` | `device_id` + window |
| GET | `/api/alerts` | filters `status`, `severity` |
| POST | `/api/alerts/{id}/resolve` | → `resolved` |
| GET | `/api/tariffs` | |
| POST | `/api/cost/simulate` | in: `device_id`\|`substation_id`, `tariff_id`, `shift_pct`, `period` · out: `baseline_cost`, `shifted_cost`, `savings`, `savings_pct`, `peak_kwh_moved` |
| WS | `/ws/telemetry` | `subscribe`/`unsubscribe` in; `reading`/`alert`/`heartbeat`(15s) out |
| POST | `/api/ingest` | **not in the doc** — the gateway entrypoint the worker posts batches to |

Reading frame shape is the appendix payload (§12) exactly: `{device_id, ts, metrics{5 fields}, score, status}`.

---

## 5. Build batches

Each batch ends with a runnable check and a stop for your approval.

### Batch 1 — Foundation
Project skeleton, config, DB schema (8 tables + `user_subscription`), ORM models, seed data (6 substations, 120 devices, 4 tariffs), FastAPI app that boots with `/health`.
**Check:** `python -m app.db init && python -m app.seed`, then `GET /health` returns db-ok + row counts.

### Batch 2 — Ingest + history (roadmap phase 2)
`POST /api/ingest` with validation + clamping + dual-path dispatch. Simulator worker (realistic load curves, 6 metrics, backfill mode). Read endpoints: `summary`, `substations`, `substations/{id}`, `devices`, `devices/{id}/latest`, `devices/{id}/readings` with auto-bucketing.
**Check:** backfill 30 min → `readings?bucket=auto` returns sane buckets; `latest` matches the newest row.

### Batch 3 — Live pipeline (roadmap phase 3)
HubService: connection registry, per-substation routing, 15s heartbeat, back-pressure via bounded per-client queue that drops oldest (§03). `/ws/telemetry`.
**Check:** script opens a socket, subscribes to one substation, asserts it only receives that substation's frames, and that a stalled client doesn't block the others.

### Batch 4 — Anomaly engine (roadmap phase 5)
Feature extraction (rolling mean, slope, z-score, PF drift), the three detectors at weights 0.35 / 0.40 / 0.25, weighted score → threshold τ, 5 typed alerts (OVERLOAD, VOLTAGE_SAG, FREQ_DEVIATION, PF_LOW, FLATLINE), de-dup cooldown, alert lifecycle + `/api/anomalies`, `/api/alerts`, resolve.
**Check:** inject a 130%-rated-load reading → exactly one OVERLOAD alert, second injection inside cooldown raises none.

### Batch 5 — Cost layer (roadmap phase 6)
Hourly kWh bucketing, peak/off-peak split, `cost = kWh_off × rate + kWh_peak × rate × multiplier`, demand-response shift simulation, `cost_record` materialisation, `/api/tariffs` + `/api/cost/simulate`.
**Check:** a known kWh profile against a known tariff hits a hand-computed cost; `shift_pct=0` ⇒ savings 0.

---

## 6. Dependencies

`fastapi`, `uvicorn[standard]`, `psycopg[binary,pool]`, `pydantic-settings`, `httpx` (simulator client + tests), `pytest`. Batch 4 adds `numpy` + `scikit-learn`.

No SQLAlchemy (see [CODE_STRUCTURE.md](CODE_STRUCTURE.md) — `schema.sql` already defines the tables), no Redis client, no Alembic, no Celery, no MQTT lib until the fallbacks above stop holding.

---

## 8. Running it

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp ../.env.example ../.env

.venv/bin/python -m app.db init --drop     # apply schema.sql
.venv/bin/python -m app.seed --force       # 6 substations, 120 devices, 4 tariffs
.venv/bin/uvicorn app.main:app --reload    # API on :8000

# in another shell — 30 min of history, then live, with two faults forced
.venv/bin/python -m app.simulator --backfill-minutes 30 --interval 5 \
    --duration 600 --fault dev_014:OVERLOAD --fault dev_007:VOLTAGE_SAG

.venv/bin/python -m pytest tests -q
```

---

## 7. Open questions for you

1. **Alembic** — skip it for `schema.sql` as planned, or set it up now?
2. **UCI dataset replayer** (§02) — the doc lists it alongside the synthetic simulator. Build the synthetic one only, or both? (Synthetic alone produces a convincing demo; the replayer is a second data source with a download step.)
3. **Batch size** — stop after each batch as listed, or run 1+2 together since batch 1 is pure scaffolding?
