# GridSight — Backend Code Structure

Companion to [BACKEND_PLAN.md](BACKEND_PLAN.md). Every file below is listed with the batch that creates it, its job, and its size ceiling. Nothing gets created "for later".

---

## Tree

```
Grid/
├── Documentation/GridSight_Documentation.pdf   # spec, read-only
├── docs/
│   ├── BACKEND_PLAN.md
│   └── CODE_STRUCTURE.md                       # this file
├── .env.example                                # committed
├── .env                                        # gitignored, you copy + fill
└── backend/
    ├── requirements.txt
    ├── schema.sql                              # b1  DDL for all 9 tables + indexes
    ├── app/
    │   ├── __init__.py
    │   ├── config.py                           # b1 ✅ pydantic-settings, reads ../.env
    │   ├── db.py                               # b1 ✅ pool + query helpers + init() CLI
    │   ├── schemas.py                          # b1 ✅ Pydantic in/out models
    │   ├── seed.py                             # b1 ✅ python -m app.seed [--force]
    │   ├── main.py                             # b1 ✅ app, CORS, lifespan, /health
    │   ├── simulator.py                        # b2 ✅ worker: python -m app.simulator
    │   ├── routers/
    │   │   ├── api.py                          # b2 ✅ REST routes (+ /api/ingest)
    │   │   └── ws.py                           # b3    /ws/telemetry
    │   └── services/
    │       ├── ingest.py                       # b2 ✅ validate · clamp · fan-out · latest cache
    │       ├── readings.py                     # b2 ✅ bucket selection + history queries
    │       ├── health.py                       # b2 ✅ load thresholds -> node colour
    │       ├── hub.py                          # b3    connection registry, routing, back-pressure
    │       ├── anomaly.py                      # b4    features + 3 detectors + ensemble
    │       ├── alerts.py                       # b4    typed alerts, de-dup cooldown, lifecycle
    │       └── cost.py                         # b5    tariff application + DR simulation
    └── tests/
        ├── test_smoke.py                       # b1→ ✅ grows one case per batch
        └── test_cost.py                        # b5    hand-computed cost assertions
```

22 files at the end. `routers/api.py` splits into `grid.py` / `ops.py` / `money.py` only if it passes ~300 lines.

> **No ORM.** The plan originally listed `models.py` with SQLAlchemy. Dropped during batch 1:
> with `schema.sql` as the DDL source of truth, ORM models are a second definition of the
> same nine tables, and every query here is either a bulk insert or an aggregate the ORM
> doesn't help with. psycopg3 is needed as the driver either way, so SQLAlchemy was a
> dependency earning nothing. Add it back if the query layer ever wants relationship loading.

---

## Module contracts

### `config.py` — b1
`Settings(BaseSettings)`: `database_url`, `cors_origins`, `ingest_token`, `anomaly_threshold` (τ, default 0.6), `alert_cooldown_s` (300), `heartbeat_s` (15), `ring_buffer_n` (300). Single `settings` instance, `@lru_cache`-free — module-level is enough.

### `db.py` — b1
psycopg3 `ConnectionPool` (blocking) + four helpers: `query`, `query_one`, `execute`, `execute_many`. Route handlers stay `def`, not `async def`, so FastAPI runs them in its threadpool — no async-DB ceremony for ~120 writes/s. The WS path is `async def` and touches no DB directly; it reads the in-process cache and receives fan-out from ingest.

Connections are pinned to `timezone=UTC`. Not cosmetic: `date_trunc()` on a `timestamptz` buckets in the *session* zone, so the dev machine's `Europe/Berlin` connection would have produced DST-shifted hourly buckets.

`python -m app.db init [--drop]` executes `schema.sql`.

### `schema.sql` — b1
The nine tables of the ER diagram (§04). Two deviations, both deliberate:

- `reading` and `anomaly_score` are keyed on `(device_id, ts)` instead of a surrogate `id`. It's the natural key, it doubles as the hot index the doc's hypertable would need, and it makes a retried ingest batch idempotent via `ON CONFLICT DO NOTHING`.
- `alert_type`, `severity`, `status`, `device_type` are `CHECK` constraints rather than app-level enums — the DB is the cheapest place to enforce them.

### `schemas.py` — b1
Pydantic models for request/response. `ReadingIn` carries the validation the gateway owes us (§03): ranges per metric, `energy_kwh >= 0`, ts not in the future. `ReadingFrame` is the appendix payload (§12) — the exact same object goes over the WS and comes back from `/latest`.

### `seed.py` — b1
6 substations (regions + lat/lng for the topology map), 120 devices dealt round-robin as 55% residential / 30% commercial / 15% industrial with realistic `rated_load_kw`, 4 tariffs with peak windows, 1 app_user subscribed to everything. Fixed RNG seed, so re-seeding produces the same grid. Idempotent; `--force` truncates first.

Substation `capacity_kw` is **derived**, not hardcoded: `DIVERSITY_FACTOR × sum(connected rated_load_kw)`, at 0.8. Real substations are sized below the sum of connected load because not every meter peaks at once — and hardcoded capacities left every node sitting at 15% load, i.e. a topology map that is permanently green and shows nothing. At 0.8 a typical evening lands at 35–65%, so the colour actually carries information. Raise it to make the map greener, lower it to push nodes toward warning.

### `services/health.py` — b2
`OVERLOAD_PCT` / `WARNING_PCT` and the two functions that turn load + open alerts into a node colour. One home for these numbers so "overloaded" means the same thing to the topology view and to batch 4's OVERLOAD rule.

### `simulator.py` — b2
Per-device load curve = base(device_type) × diurnal(hour) × noise, with voltage/current/PF/Hz derived so they stay physically consistent (`current = kW·1000 / (V·PF)`). Batches readings and POSTs to `/api/ingest`.

Flags: `--backfill-minutes N` (fast historical fill), `--duration N` (live stream), `--rate` (per-device Hz), `--fault device_id:type` to force an anomaly on demand for demos.

Calibration knobs live at the top of the file as named constants, not magic numbers — the load curve is a model of a physical thing and will need tuning against how the charts actually look.

### `services/ingest.py` — b2
The gateway of §02. One function: validate → clamp → (a) persist, (b) update latest cache, (c) hand to anomaly (b4) → (d) publish to hub (b3). Write path and live path are separate awaits, so a slow DB can't stall the broadcast — the doc's core design principle.

### `services/readings.py` — b2
`bucket_for(window)`: ≤1h → raw, ≤24h → 1 min, else 1 hour (§03). Query builds `date_trunc(bucket, ts)` + `avg()` per metric, `max()` for peak load.

### `services/hub.py` — b3
`connections: dict[WebSocket, set[substation_id]]`. Broadcast walks subscribers only. Each client gets an `asyncio.Queue(maxsize=N)`; on full, drop the oldest frame rather than blocking the loop (§03 back-pressure). Heartbeat task every 15s.

### `services/anomaly.py` — b4
`features(device_id)` off a rolling in-memory window per device. Three detectors returning [0,1], blended at 0.35 / 0.40 / 0.25. IsolationForest fit at startup on the seeded backfill; `model_version` string recorded on every row so scores stay reproducible.

### `services/alerts.py` — b4
Rule → typed alert mapping for the 5 types. Cooldown dict suppresses repeats for 5 min; re-arms once the condition clears. Lifecycle open → acknowledged → resolved.

### `services/cost.py` — b5
Hourly kWh buckets → peak/off-peak split by the tariff window → `cost = kWh_off × rate + kWh_peak × rate × mult`. DR sim moves `shift_pct` of peak kWh to off-peak and returns the delta.

### `tests/` — every batch
One `test_smoke.py` that grows: batch N appends the check listed in the plan. `pytest`, no fixtures beyond a session-scoped TestClient, no factories, no mocks of our own code.

---

## Conventions

- **Timestamps** are timezone-aware UTC everywhere — DB (`timestamptz`), API, WS frames.
- **IDs** are ints for dimensions; devices also carry the human `label` (`dev_014`) the doc's payload uses.
- **Errors** — 422 from Pydantic for bad input, 404 for missing entity, 503 if the DB is down. No custom exception hierarchy.
- **`ponytail:` comments** mark every deliberate shortcut with its ceiling and upgrade path. `docs/BACKEND_PLAN.md §3` is the index of them.
- **No frontend files** until the backend batches are done.
