# GridSight — Switching to Live Data

Replacing the synthetic simulator with real European grid measurements, without changing the
ingest contract or the frontend.

Companion to [`BACKEND_PLAN.md`](BACKEND_PLAN.md) and [`CODE_STRUCTURE.md`](CODE_STRUCTURE.md).
Where this document and the doc's §02 "synthetic simulator" disagree, this one wins.

---

## 1. The constraint that shapes everything

**No public API exposes per-meter telemetry.** There is no feed anywhere of 120 individual
smart meters reporting voltage, current and power factor every five seconds. That data exists only
inside a DSO's own head-end system.

What *is* public, and what this plan uses:

| Source | Resolution | Key | Verified |
|---|---|---|---|
| [Energy-Charts](https://api.energy-charts.info) (Fraunhofer ISE) | 1 s – 15 min | **none** | yes, live, this session |

Everything below was measured against the live API, not read off documentation.

| Endpoint | Returns | Measured |
|---|---|---|
| `/frequency` | grid frequency, Hz | **86,341 points/day at 1 s**, range 49.922–50.0885 Hz |
| `/public_power` | net generation per type, MW | 96 points/day at 15 min (DE/FR/NL/AT); **24 at 60 min (BE/CH)** |
| `/price` | day-ahead spot, EUR/MWh | 96 points/day; DE-LU spanned **€1.38 – €221.71** in one day |
| `/installed_power` | installed capacity, GW | yearly; includes projections to 2030 with `null` future values |
| `/cbpf` | cross-border physical flows, GW | signed per neighbour (import/export) at 15 min |

Licence is **CC BY 4.0**, sourced from Bundesnetzagentur | SMARD.de. Attribution is a licence
obligation — see §9.

---

## 2. The domain remap

| Today | Becomes | Count |
|---|---|---|
| `substation` (6, invented) | **bidding zone** — DE-LU, FR, NL, BE, AT, CH | 6 |
| `device` (120, invented) | **production type** within a zone (Solar, Wind onshore, Lignite, Gas, Nuclear…) | **~93** |
| `device.rated_load_kw` | installed capacity for that type, from `/installed_power` | real |
| `substation.capacity_kw` (derived, DIVERSITY_FACTOR) | sum of installed capacity in the zone | real |
| `tariff` (4, invented) | day-ahead spot price series per zone, from `/price` | real |

Measured type counts per zone: DE 14, FR 19, NL 14, BE 18, AT 16, CH 12 = **93 devices** — close
enough to today's 120 that the topology map keeps its shape and density.

**`DIVERSITY_FACTOR` retires.** It existed to make invented capacities produce a topology that
wasn't permanently green. Real installed capacity is the real denominator, so utilisation is now a
measurement rather than a tuning knob. Expect the map to look different, and do not tune it back —
if Solar sits at 4% at night that is the correct answer.

### The one genuinely shared signal

DE, FR, NL, BE, AT and CH are all in the **Continental Europe synchronous area**, so they share one
frequency. There is one real frequency series, not six. That makes `FREQ_DEVIATION` a **grid-wide**
condition rather than a per-device one — a real improvement in fidelity, and a change to how the
alert is raised (§6).

---

## 3. Architecture — what does *not* change

This is the reason the switch is tractable:

```
  simulator.py  ──POST /api/ingest──┐
                                    ├──> ingest → anomaly → alerts → hub → WS → frontend
  poller.py     ──POST /api/ingest──┘         (all unchanged)
```

`services/ingest.py`, `anomaly.py`, `alerts.py`, `hub.py`, `routers/ws.py` and **the entire
frontend** stay as they are. Only the producer changes. Keep `X-Ingest-Token` on the poller so the
gateway keeps one authenticated entrypoint.

New file: `backend/app/poller.py`, a sibling of `simulator.py`, run the same way
(`python -m app.poller`). The simulator stays as the offline fallback and the deterministic test
fixture — **tests must never depend on a network call.**

---

## 4. Metrics: what dies, what replaces it

`voltage_v`, `current_a`, `power_factor` have no public source. They are dropped, not faked.

| Metric | Was | Becomes | Source |
|---|---|---|---|
| `active_power_kw` | simulated | **real generation, MW** | `/public_power` |
| `frequency_hz` | simulated | **real, 1 s** | `/frequency` |
| `voltage_v` | simulated | *dropped* | — |
| `current_a` | simulated | *dropped* | — |
| `power_factor` | simulated | *dropped* | — |
| — | — | **capacity utilisation %** | `public_power ÷ installed_power` |
| — | — | **day-ahead price, EUR/MWh** | `/price` |
| — | — | **cross-border flow, GW** | `/cbpf` |
| — | — | **renewable share %** | `/ren_share_forecast` |

Schema: keep the three columns, make them nullable, stop writing them. Cheaper than a migration
and reversible if a real DSO feed ever appears. `LiveCharts` stays small multiples — same rule, new
series. The metric→colour slot mapping in `DESIGN.md` must be rewritten, keeping the principle that
**colour follows the entity, never its rank**.

### Units

National data is MW/GW; the schema is kW. Convert **at the poller boundary** and store kW, so
nothing downstream learns a second unit. `lib/format.ts` already rolls kW→MW→GW for display. Total
German generation is ~50 GW against today's simulated 10.4 MW, so every axis and KPI will jump
four orders of magnitude — verify the formatters, don't assume.

---

## 5. Polling cadence — and the honesty rule

Upstream is **poll-only; there is no push**. Cadence must match how often the data actually
changes:

| Feed | Upstream cadence | Poll every | Notes |
|---|---|---|---|
| `/frequency` | 1 s | 30 s, fetch trailing window | returns a **whole-day array (86k points)** — never re-fetch the day; slice by `start`/`end` |
| `/public_power` | 15 min (60 min BE/CH) | 5 min | publication lags real time; expect trailing `null`s |
| `/price` | day-ahead, published ~13:00 for tomorrow | 1 h | |
| `/installed_power` | yearly | at startup | pick the latest **non-null** year — future years are projections |
| `/cbpf` | 15 min | 5 min | |

> **Do not interpolate power to fake a smooth live feed.** Upsampling 15-minute data to 5-second
> frames to make the chart move is exactly the simulated data this switch exists to remove. Power
> steps every 15 minutes; let it step. Frequency at 1 s is what gives the dashboard its live feel,
> and it is genuinely real.

**Staleness must be visible.** Real feeds lag and sometimes stall. Every panel needs an "as of"
timestamp, and the existing `FLATLINE` machinery should treat a stalled upstream as what it is —
the `batch_max_ts` comparison from the earlier fix already does the right thing here.

Heterogeneous resolution (BE/CH hourly vs the rest 15-min) must be handled explicitly. Bucket to
the **coarsest** resolution in a comparison, or label the difference; do not silently align them.

---

## 6. Anomaly engine and alerts

The engine is calibrated against simulated data with injected faults — 42,120 readings, 360
flagged, zero false positives. **That calibration does not transfer.** Real generation has genuine
diurnal swings, negative prices, and curtailment events that look like anomalies because in a
sense they are.

- Refit IsolationForest on a real backfill window (§8 batch 2) and record a new `model_version`.
- Re-measure the false-positive rate before trusting any alert. The old number is meaningless now.
- `OVERLOAD_PCT=100` / `WARNING_PCT=85` now mean *utilisation against real installed capacity*,
  which is a sane reading — but a type at >100% of installed capacity is a data error, not an
  overload. Handle it as such.

Alert remap:

| Type | Fate |
|---|---|
| `OVERLOAD` | keep — utilisation vs installed capacity |
| `FREQ_DEVIATION` | keep, now **grid-wide** and driven by real 1 s frequency. Real thresholds: ±50 mHz is normal operation, ±200 mHz is a genuine incident |
| `FLATLINE` | keep — now means "upstream stopped publishing", which is a real and useful thing to know |
| `VOLTAGE_SAG` | **retire** — no voltage feed |
| `PF_LOW` | **retire** — no power-factor feed |

Retiring two of five alert types shrinks the demo's variety. Candidate replacements from real data:
**negative price**, **renewable share above/below threshold**, **import/export reversal** on a
cross-border link.

---

## 7. The cost layer gets genuinely better

Today: 4 invented tariffs with invented peak windows. After: the real day-ahead curve, which on the
day I sampled ran **€1.38 to €221.71 within 24 hours in DE-LU**.

- `cost = Σ(kWh_in_interval × spot_price_at_that_interval)` — no more peak/off-peak multiplier
  fiction, and the existing partial-hour kWh fix (`max(energy) - min(energy)`) still applies.
- The demand-response simulation becomes real: shifting load out of the €221 hour into the €1.38
  hour is an actual saving an actual operator would chase.
- **The `tariff.timezone` fix still matters.** Prices are published per bidding-zone local time;
  the UTC-comparison bug that was two hours wrong all summer will return here if the poller is
  careless.
- Keep the 4 seeded tariffs for the simulator fallback path.

---

## 8. Batches

Each ends with a runnable check and a stop for review.

### Batch 1 — Poller skeleton, one zone, one metric ✅ done

**"No schema change yet" was wrong.** `ReadingIn` required all five metrics and every metric column
was `NOT NULL`, so a frequency-only feed could not be posted without writing 0.0 into voltage and
power factor — which trips `VOLTAGE_SAG` and `PF_LOW` on every single sample. Nullability is not
deferrable; it is the precondition for ingesting any real feed.

Delivered:

| File | Change |
|---|---|
| `schema.sql` | metric columns nullable (+ idempotent `DROP NOT NULL` for existing DBs); `device_type` CHECK widened with `'grid'` |
| `schemas.py` | `Metrics`/`ReadingIn` metrics `float \| None`; `DeviceType` gains `'grid'` |
| `services/ingest.py` | `_clamp` skips absent metrics |
| `services/health.py` | `FREQ_WARNING_HZ` / `FREQ_CRITICAL_HZ` per the CE standard |
| `services/alerts.py` | every rule guarded on `is not None`; frequency now two-band |
| `services/anomaly.py` | z-score ignores frames without power; IsolationForest scores only complete vectors |
| `db.py` | `check=ConnectionPool.check_connection` |
| `app/seed_live.py` | new — idempotent, additive |
| `app/poller.py` | new |
| `tests/test_poller.py` | new — 8 tests, no network |

**Measured:** 1238 real samples ingested, 49.9575–50.0233 Hz, **all four other metrics NULL**,
0 clamped, 0 rejected. 19/19 tests pass. WS delivers the frame with `"frequency_hz": 49.55,
"voltage_v": null` and a critical `FREQ_DEVIATION` alert on a forced excursion.

Three things only running it revealed:

- **Upstream lag is ~127 s.** `/frequency` publishes about two minutes behind real time, so a
  "live" window often legitimately returns nothing. The poller says so rather than looking hung.
- **The upstream returns intermittent 404s.** One occurred during a 100 s run; the next tick
  recovered. Retry-and-continue is required, not optional.
- **The pool served a dead connection** after the DB link dropped, producing a 500 that persisted
  until restart. `check=` fixes it and matters much more now the API stays up for hours.

Two ordering traps for later batches: `/api/devices` is `ORDER BY label`, so `ce_frequency` sorts
ahead of `dev_001` and `devices[0]` is no longer a metered device (the test fixture now filters
`device_type != 'grid'`); and the test suite writes into the dev database, so it leaves residue on
whichever device it picks.

### Batch 2 — Zones, types, capacity ✅ done

**72 devices, not 93.** The earlier estimate counted everything `/public_power` returns; a third of
those entries are not generation. 66 generation types + 6 zone `Load` entities + 1 CE frequency.

Delivered: `seed_live.py` builds zones, types and capacity from the live catalogue (no hardcoded
type list); `poller.py` gains `/public_power` for all six zones; `--power-days N` backfills.

**Measured:** 13,846 real readings, 0 clamped, 0 rejected. Capacity matches reality — DE-LU
284.5 GW, FR 148.6 GW. DE-LU solar traces a textbook diurnal curve: 0.00 GW overnight, 54.3 GW peak
at midday, back to 0 by 20h UTC. 25/25 tests pass.

Five things only running it revealed:

- **The ingest clamp would have destroyed every live reading.** `active_power_kw` was capped at
  10,000 kW for a 230 V meter; real zone Load peaks at **62,723,000 kW**. Everything would have
  been flattened to 10 MW and reported 100% clamped. Ceiling is now grid-scale.
- **`Load` is not generation, and neither are five other entries.** `Renewable share of load` is a
  *percentage*. Filtering by an explicit list was not enough: naming differs per zone, so DE's
  `Hydro pumped storage consumption` was excluded while FR's `Battery Consumption` was not — 248
  negative values got through and the clamp silently rewrote them to 0. Now matched on the word
  `consumption`, not on a hardcoded name.
- **Unknown capacity as 0.0 made every reading a critical overload.** Several types publish
  generation with no `/installed_power` entry. The OVERLOAD rule compared against `0 × 100%`:
  **8,408 false criticals, 24.34% of readings flagged.** Guarded on `rated_load_kw > 0` —
  "no capacity" now means "no utilisation claim". Flagged rate fell to **1.34%**.
- **Energy-Charts rate-limits, undocumented.** Roughly the ninth rapid catalogue call draws a 429.
  Seeding and polling are now spaced and retry with backoff.
- **Deleting a device wedged ingest.** `sweep_flatlines` walks the in-process `LATEST` cache, which
  outlives a delete, so it raised an alert whose INSERT violated the foreign key — and every
  subsequent batch failed until restart. Missing devices are now evicted from the cache and skipped.

### Batch 2a — making the dashboard tell the truth ✅ done

The numbers on screen were wrong in three independent ways. Fixed in order of visibility.

**Generation is supply, not demand.** `/api/summary` summed every device's power, adding each zone's
output to its consumption: **283 GW reported against a real 131 GW**. The same sum drove every
substation's `load_pct`, which feeds `substation_health` — so *the topology colours were wrong too*.
Load sums now exclude `generation`, and total load matches the six zone `Load` entities exactly.

**`capacity_kw` means different things either side of the switch.** For a simulator substation it
rates connected meter load; for a bidding zone it rates installed generation. Colouring a zone by
demand-against-generation-capacity is not a utilisation at all, so the rollup now colours by
whichever quantity the capacity actually rates.

**OVERLOAD does not apply to generation.** It is a demand-side fault — load exceeding what a feeder
is rated to carry. A plant at 100% of nameplate is doing its job. Applying it to production types
produced 170 criticals on `nl_biomass` and 39 "warnings" for plant running normally.

**The flatline storm came back, from a new direction.** The `batch_max_ts` fix cured it for the
simulator, which posts every device in one batch. The poller posts **one batch per zone**, so DE's
batch judged the other five zones stale — 53 spurious FLATLINEs. The sweep is now scoped to the
substations a batch actually touched.

Measured across the same two days of real data:

| | before | after |
|---|---|---|
| readings flagged anomalous | 24.34% | **0.00%** |
| alerts raised | 9,042 | **4** |
| nodes warning / critical | 39 / 1 | **5 / 0** |
| reported total load | 283 GW | **131 GW** |

### Open after batch 2

| Item | Detail |
|---|---|
| `nl_biomass` capacity is understated | generates 97% of stated capacity on average, **peaking at 126%**. No longer raises alerts (OVERLOAD is off for generation), but any utilisation figure shown for it is wrong. Needs a capacity-credibility check at seed time |
| ~~IsolationForest inactive~~ | **done — see batch 2b** |

### Batch 2b — the anomaly engine, refitted on power ✅ done

The old forest was fit on 5-metric vectors. Live readings carry one metric, so it abstained on
every row: the advertised 0.35/0.40/0.25 ensemble was really 0.35/0/0.25.

**New feature space, from power alone — and dimensionless.** That second property is the load-
bearing one: German solar peaks at 54,000,000 kW while geothermal runs at 13,000 kW, so on raw
power one device's ordinary variation dwarfs another's total failure. Dividing by each device's own
median puts all 67 on the same axis, which is what lets a single forest cover the whole grid.

| Feature | Meaning |
|---|---|
| `level` | distance from this device's typical output |
| `ramp` | how fast it moved since the last sample |
| `tod` | distance from what this device usually does **at this hour** |

`tod` is the one that earns its keep: solar at 0 kW is correct at midnight and a total outage at
noon, and only the hour tells them apart.

`init_model()` learns a per-device profile (robust median scale + 24 hourly medians) over 7 days
and fits on the normalised features. Devices with fewer than 24 samples, or that never produced,
get no profile and the detector **abstains** rather than guessing.

**Measured on real data:**

| | |
|---|---|
| profiles learned | **67 devices** |
| flagged | **0.96%** (123 of 12,806), up from 0.00% |
| what it fires on | `at_fossil_gas`, `de-lu_hydro_pumped_storage`, `fr_battery`, `be_wind_offshore` — peaking plant, storage and gusty wind, i.e. the genuinely volatile ones |
| **injected solar outage** (0 kW when 36.2 GW is typical at that hour) | **score 0.750, anomaly=True** |
| control (typical output, same hour) | **score 0.045, anomaly=False** |

A 16x separation between a real outage and normal operation, on live data, with no injected
faults to grade itself against. Learned profiles are sane on inspection too — run-of-river's hourly
curve is nearly flat (1.21–1.46 GW), which is what baseload hydro should look like.

### Batch 3 — Metric swap ✅ done

**The fix was not a new hardcoded list.** Swapping five fixed metrics for three fixed ones would
break again the moment a device reported a different set. `LiveCharts` now renders **only the
metrics present in the data**, which is correct for every population at once: a generation type
shows power, the frequency entity shows frequency, a simulator meter still shows all five.

| Change | Why |
|---|---|
| `types/api.ts` `Metrics`/`Bucket` → `number \| null` | mirrors the backend; a metric is null when the source does not measure it |
| `LiveCharts` filters to present metrics, `EmptyState` when none | three panels reading *"No data available"* forever looks like a broken dashboard, not a source that never had the metric |
| **Capacity Utilisation** added | a real metric derived from power ÷ rating, so it costs no extra request. Null where no capacity is published — 0 means unknown, not zero |
| `RingBuffer<{ val: number \| null }>` | a null sample is kept, not dropped: index `i` must mean the same instant across all five buffers |
| `ChartsContainer` averages only reporting devices | `?? 0` folded "not measured" into the mean as a real zero |
| `NodeDrawer` tiles are conditional | rendering `0 V` for a national feed states a measurement never taken |
| `KpiContainer` skips null power | same arithmetic, but no longer claims a device measured zero |

### Two bugs this uncovered

- **`/readings` returned 422 for every live device.** The backend's `Bucket` schema still required
  non-null floats, so `avg()` over a column the source never measures — correctly NULL — failed
  validation. **The historical charts could not have worked since batch 1**; it surfaced only when
  the endpoint was finally exercised end to end.
- **A naive `from` timestamp crashed `/readings` with a 500.** Comparing it against an aware
  default raises `TypeError`. The frontend always sends `Z`-suffixed times so it never hit this, but
  a bad request should never look like a server fault. Naive input is now read as UTC.

**Verified against the live API:** `de-lu_solar` returns 200 with 42 points, `active_power_kw`
measured and V/A/PF null → two charts. `ce_frequency` returns 200 with `frequency_hz` measured →
one chart. 29/29 backend tests, `npm run check` green on all four gates.

### Batch 4 — Cost on real prices ✅ done

New `price` table (`substation_id`, `ts`, `eur_mwh`), a token-guarded `POST /api/prices`, and
`poller --price-days N`. `simulate_cost` prefers the published curve and falls back to a tariff only
where no prices exist, so the simulator keeps working.

**There is no peak *window* any more.** There is a price for every hour and the expensive hours are
wherever they fall; "peak" is simply the dearer half of the period, split at the median. Demand
response moves consumption out of the dearest hours into the cheapest observed — the decision an
operator actually faces.

**Energy had to be re-derived.** `bucket_kwh` still prefers a cumulative register when the source
has one (immune to gaps, the original B2 fix), but a grid feed publishes instantaneous power and no
register, so an hourly bucket's average kW *is* its kWh.

**Measured on the real market:** 1,632 prices across five zones. DE-LU spanned **−0.10 to
352.36 EUR/MWh** — negative prices are real, from renewable oversupply.

| DE-LU demand, 2 days | |
|---|---|
| energy | 2.21 TWh @ avg **€128.95/MWh** |
| shift 0% | saving **€0** — the spec's own check |
| shift 15% | €27,146,203 (9.52%) |
| shift 50% | €90,487,343 (31.72%) |

Six hand-computed tests pin the arithmetic (10 kWh @ €200/MWh + 10 kWh @ €20/MWh → baseline €2.20,
50% shift saves €0.90). 35/35 tests pass.

### Three bugs found by running it

- **`cost_record` overflowed on the first real simulation.** `numeric(12,4)` caps at 10⁸ — a
  household bill. A zone's two-day cost is hundreds of millions of euros. Widened to `numeric(20,4)`,
  and `tariff_id` is now nullable because a zone priced on the curve has no tariff.
- **The cost simulation double-counted, exactly as `/api/summary` did.** It summed the zone's `Load`
  entity *and* every generation type: 4.38 TWh against a real 2.21. You pay for consumption, not for
  your own output. Now demand-only.
- **The `price` table existed on Supabase but not locally**, so the test suite went red after the
  migration. Both databases need `python -m app.db init` — the local one via the
  `LOCAL_DATABASE_URL` override.

### Batch 5 — Resilience and honesty ✅ done

**Staleness is now visible.** The dashboard carried 7-hour-old numbers with no indication they were
not current — the worst failure mode for an operator screen, because nothing looks wrong. A banner
above the KPI strip reads the summary's `as_of` and shows either *"Data as of 2 min ago"* or
*"Stale — upstream has not published since 7h ago"* past 30 minutes (generation publishes every 15,
so 30 means the feed has stopped). Icon **and** label, never colour alone.

**Attribution shipped.** CC BY 4.0 obliges credit, so the footer names Energy-Charts (Fraunhofer
ISE), the licence, and Bundesnetzagentur | SMARD.de. This is a licence term, not a courtesy.

**Retry generalised.** Only the frequency feed had backoff; power and price did not, which is why
BE's price fetch died on a 429 and was silently skipped. `with_retry` now wraps all three.

**The cost simulator was unreachable.** Batch 4 made the backend price on the real curve
(`tariff_id=0`), but the UI still demanded a tariff selection and the seeded tariff table is empty
on Supabase — so it showed *"No tariffs available"* and refused to run. It now prices on the
published curve by default and explains that no fixed tariff applies.

**Verified end to end through the Vite proxy:** DE-LU, 24 h, 15% shift → baseline €116,704,297,
saving €5,053,073 (4.33%), `tariff_id=0`. 35/35 backend tests, `npm run check` green.

### Still open

| Item | Detail |
|---|---|
| Continuous poller | still run by hand. Wants a supervised long-running process before this is a live dashboard rather than a snapshot |
| Simulator fallback switch | the simulator still works, but nothing automatically falls back to it when the upstream is down |
| `nl_biomass` capacity | understated; utilisation shown for it is wrong |
| Credential rotation | the DB password and `sb_secret_` key were pasted in chat |

---

## 8a. Supabase as the database

### Connect through the pooler, not the direct host

`db.<ref>.supabase.co` resolves to **IPv6 only** — no A record. The Supavisor pooler hosts
(`aws-N-<region>.pooler.supabase.com`) resolve to IPv4 and are the reliable path.

```
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require
```

**Use session mode (port 5432), not transaction mode (6543)**, for two reasons specific to this
codebase:

- `db.py` pins the connection with `options="-c timezone=UTC"`. That is a session-level setting and
  it is not cosmetic — `date_trunc()` on a `timestamptz` buckets in the *session* zone, which is
  the DST bug already fixed once here.
- psycopg3 auto-prepares a statement after a few executions, which Supavisor's transaction pooling
  does not support. If transaction mode is ever required, `prepare_threshold=None` is mandatory.

The Supabase publishable/secret keys reach the REST and Auth APIs only. They cannot open a Postgres
connection; the database password is a separate credential.

### Write volume is the binding constraint

Measured on the real database, not estimated: **151 bytes per `reading` row and 114 per
`anomaly_score` row = 265 bytes per reading.** At 1 Hz that is 86,400 rows/day ≈ **23 MB/day**,
which fills a 500 MB free tier in about three weeks.

Two changes, both shipped:

1. **No `anomaly_score` rows for `'grid'` entities.** With one metric, both statistical detectors
   abstain and the score is 0.0 for every row — measured across 1126 real samples: 0 flagged, max
   score 0.0. That is 43% of the feed's storage carrying no information. The score still rides the
   live WebSocket frame; only the history is skipped.
2. **Downsample frequency to one sample per 10 s**, keeping **the sample furthest from nominal**
   rather than the mean. Averaging is precisely what erases a 200 mHz dip lasting two seconds —
   the same error as smoothing a chart through its data points. Keeping the extreme preserves every
   value the alert rules act on and never stores a number that was not measured.

Measured together: **1732 raw samples → 174 stored**, a 10× reduction, so ~2.3 MB/day.

**Known consequence:** the stored series is not evenly spaced — observed gaps of 1–19 s, because
adjacent windows can place their extremes at opposite ends. It is a worst-case envelope, correct
for alerting and for charting, and the wrong input for computing a mean frequency.

### Row-level security is not optional here

**Creating tables with `schema.sql` leaves them wide open.** Supabase grants the `public` schema to
the `anon` and `authenticated` roles, and the dashboard compensates by enabling RLS when *it*
creates a table. Raw SQL gets the grants without the RLS. Measured immediately after the first
migration:

```
reading   anon   DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE   rls=OFF
```

…on all nine tables. The publishable key is designed to ship inside frontend JavaScript, so that
combination makes a public key an admin credential over PostgREST — including `DELETE` and
`TRUNCATE`. Confirmed by request: `GET /rest/v1/reading` returned live rows.

`backend/supabase_rls.sql` closes it — enables RLS on all nine tables, revokes the anon and
authenticated grants (belt and braces, so one accidental permissive policy cannot re-open writes),
revokes sequence access, and changes default privileges so future tables do not inherit the
exposure. Idempotent.

**The backend is unaffected** because it connects as `postgres`, which bypasses RLS. Verified after
applying: REST reads and a `DELETE` both return **401 / 42501**, while `/health` stays `db: ok` and
the poller keeps ingesting.

Re-run it after any migration that adds a table.

### Migration shape

Fresh start: create the schema on Supabase and let the poller fill it. The 558k simulated readings
stay local — half a free tier spent on data the switch just declared fiction, whose anomaly
calibration is void anyway.

Keep the local database for tests. The 19 backend tests hit a real database, and pointing them at
Supabase would make the suite slow, networked, and destructive to real history.

## 9. Attribution — a licence obligation

CC BY 4.0 requires credit. The dashboard must carry, visibly:

> Data: [Energy-Charts](https://energy-charts.info), Fraunhofer ISE — CC BY 4.0.
> Source: Bundesnetzagentur | SMARD.de

Also set a descriptive `User-Agent` on every request. This is a free, unauthenticated, public-good
API; polling it politely is the price of using it.

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| **The demo now depends on someone else's uptime** | Simulator fallback stays; cache last-good; staleness is labelled, never hidden |
| **Anomaly engine cries wolf on real data** | Refit and re-measure in batch 2 before trusting any alert; the old calibration is void |
| Upstream schema drift (production-type names change) | Match types by name into a mapping table; log unknown types rather than dropping them |
| 86k-point frequency payloads | Always window with `start`/`end`; never re-fetch the day |
| Publication lag reads as FLATLINE | Compare against `batch_max_ts`, not wall clock — the existing fix already does this |
| Four-orders-of-magnitude unit jump | Convert once at the poller boundary; verify every formatter and axis |
| Losing 2 of 5 alert types thins the demo | Add real-data alert types (negative price, renewable share, flow reversal) |
| **This stops being "IoT device monitoring"** | It becomes national grid monitoring. That is a genuinely more honest product, but the README, the spec framing and the portfolio pitch all need rewriting to match |

---

## 11. What is lost, stated plainly

Worth being clear-eyed, because the spec sold something else:

- **Device-level monitoring is gone.** No per-meter drill-down, because that data is not public.
- **Three of five metrics disappear**, and with them two alert types.
- **The anomaly engine's headline number** (360/360 on `dev_014`, zero false positives) becomes
  meaningless — it measured performance against faults we injected ourselves. Real-data
  performance is unknown until batch 2 measures it, and will be worse.

What is gained: every number on the screen is a real measurement of a real grid, the cost layer
models real money, and the frequency chart is a genuine 1-second view of Continental Europe's
stability. For a portfolio piece, "this is live European grid data" beats "this is a convincing
simulation" — provided the docs stop claiming the latter.
