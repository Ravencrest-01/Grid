-- GridSight schema. Doc §04 ER diagram.
-- Applied by: python -m app.db init [--drop]
--
-- ponytail: plain Postgres, not TimescaleDB (unavailable locally). `reading` and
-- `anomaly_score` are ordinary tables with a (device_id, ts) key that doubles as the
-- hot index. To upgrade: SELECT create_hypertable('reading', 'ts', migrate_data => true);
-- the column layout needs no change.

CREATE TABLE IF NOT EXISTS substation (
    id           serial PRIMARY KEY,
    name         text   NOT NULL UNIQUE,
    region       text   NOT NULL,
    capacity_kw  double precision NOT NULL,
    lat          double precision,
    lng          double precision
);

CREATE TABLE IF NOT EXISTS device (
    id             serial PRIMARY KEY,
    substation_id  int  NOT NULL REFERENCES substation(id) ON DELETE CASCADE,
    device_type    text NOT NULL CHECK (device_type IN ('residential', 'commercial', 'industrial')),
    label          text NOT NULL UNIQUE,
    rated_load_kw  double precision NOT NULL,
    install_date   date,
    status         text NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'offline', 'maintenance'))
);
CREATE INDEX IF NOT EXISTS device_substation_idx ON device (substation_id);

-- Live-data entity kinds, alongside the simulator's three meter kinds:
--   'grid'       zone-level property, not a meter — CE frequency, zone Load
--   'generation' one production type in one bidding zone — Solar in DE-LU
ALTER TABLE device DROP CONSTRAINT IF EXISTS device_device_type_check;
ALTER TABLE device ADD CONSTRAINT device_device_type_check
    CHECK (device_type IN ('residential', 'commercial', 'industrial', 'grid', 'generation'));

-- Immutable time-series fact. (device_id, ts) is the natural key: one reading per
-- device per instant, which also makes a retried ingest batch idempotent.
-- Metric columns are nullable because a real feed does not carry all five.
-- Public grid data publishes power and frequency; voltage, current and power
-- factor exist only inside a DSO's own head-end. Writing 0.0 for an absent
-- metric would trip VOLTAGE_SAG / PF_LOW and poison the anomaly features, so
-- absent means NULL. See docs/LIVE_DATA_PLAN.md §4.
CREATE TABLE IF NOT EXISTS reading (
    device_id       int NOT NULL REFERENCES device(id) ON DELETE CASCADE,
    ts              timestamptz NOT NULL,
    active_power_kw double precision,
    voltage_v       double precision,
    current_a       double precision,
    frequency_hz    double precision,
    power_factor    double precision,
    energy_kwh      double precision,
    PRIMARY KEY (device_id, ts)
);
CREATE INDEX IF NOT EXISTS reading_ts_idx ON reading (ts DESC);

-- CREATE TABLE IF NOT EXISTS leaves an existing table alone, so relax the
-- constraint explicitly for databases seeded before the live-data switch.
-- DROP NOT NULL is idempotent.
ALTER TABLE reading ALTER COLUMN active_power_kw DROP NOT NULL;
ALTER TABLE reading ALTER COLUMN voltage_v       DROP NOT NULL;
ALTER TABLE reading ALTER COLUMN current_a       DROP NOT NULL;
ALTER TABLE reading ALTER COLUMN frequency_hz    DROP NOT NULL;
ALTER TABLE reading ALTER COLUMN power_factor    DROP NOT NULL;
ALTER TABLE reading ALTER COLUMN energy_kwh      DROP NOT NULL;

CREATE TABLE IF NOT EXISTS anomaly_score (
    device_id     int NOT NULL REFERENCES device(id) ON DELETE CASCADE,
    ts            timestamptz NOT NULL,
    score         double precision NOT NULL,
    model_version text NOT NULL,
    is_anomaly    boolean NOT NULL,
    PRIMARY KEY (device_id, ts)
);

CREATE TABLE IF NOT EXISTS alert (
    id           serial PRIMARY KEY,
    device_id    int  NOT NULL REFERENCES device(id) ON DELETE CASCADE,
    alert_type   text NOT NULL CHECK (alert_type IN ('OVERLOAD', 'VOLTAGE_SAG', 'FREQ_DEVIATION', 'PF_LOW', 'FLATLINE')),
    severity     text NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    message      text NOT NULL,
    triggered_at timestamptz NOT NULL DEFAULT now(),
    resolved_at  timestamptz,
    status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved'))
);
CREATE INDEX IF NOT EXISTS alert_status_idx ON alert (status, triggered_at DESC);
CREATE INDEX IF NOT EXISTS alert_device_idx  ON alert (device_id, triggered_at DESC);

CREATE TABLE IF NOT EXISTS tariff (
    id              serial PRIMARY KEY,
    name            text NOT NULL UNIQUE,
    region          text NOT NULL,
    rate_per_kwh    numeric(10, 4) NOT NULL,
    peak_start      time NOT NULL,
    peak_end        time NOT NULL,
    peak_multiplier numeric(5, 3) NOT NULL,
    currency        text NOT NULL DEFAULT 'EUR',
    timezone        text NOT NULL DEFAULT 'Europe/Berlin'
);

-- Real day-ahead spot prices per bidding zone. A tariff row is a fixed rate with
-- a peak window; this is the actual curve, and it moves — DE-LU spanned
-- EUR 1.38 to EUR 221.71 within one day. Keyed (substation_id, ts) so a retried
-- poll is idempotent, same reasoning as reading.
CREATE TABLE IF NOT EXISTS price (
    substation_id int NOT NULL REFERENCES substation(id) ON DELETE CASCADE,
    ts            timestamptz NOT NULL,
    eur_mwh       double precision NOT NULL,
    PRIMARY KEY (substation_id, ts)
);
CREATE INDEX IF NOT EXISTS price_ts_idx ON price (ts DESC);

CREATE TABLE IF NOT EXISTS cost_record (
    id            serial PRIMARY KEY,
    device_id     int REFERENCES device(id) ON DELETE CASCADE,
    substation_id int REFERENCES substation(id) ON DELETE CASCADE,
    -- Nullable: a zone priced on the published day-ahead curve has no tariff.
    tariff_id     int REFERENCES tariff(id) ON DELETE CASCADE,
    period_start  timestamptz NOT NULL,
    period_end    timestamptz NOT NULL,
    total_kwh     double precision NOT NULL,
    -- numeric(12,4) caps at 10^8, which is a household bill. A bidding zone's
    -- two-day energy is ~2.9e9 kWh and costs hundreds of millions of euros, so
    -- the old width overflowed on the first real simulation.
    baseline_cost numeric(20, 4) NOT NULL,
    shifted_cost  numeric(20, 4) NOT NULL,
    savings       numeric(20, 4) NOT NULL,
    CHECK (device_id IS NOT NULL OR substation_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS cost_record_device_idx ON cost_record (device_id, period_start DESC);

-- Widen and relax for databases created before grid-scale pricing. Idempotent.
ALTER TABLE cost_record ALTER COLUMN baseline_cost TYPE numeric(20, 4);
ALTER TABLE cost_record ALTER COLUMN shifted_cost  TYPE numeric(20, 4);
ALTER TABLE cost_record ALTER COLUMN savings       TYPE numeric(20, 4);
ALTER TABLE cost_record ALTER COLUMN tariff_id     DROP NOT NULL;

CREATE TABLE IF NOT EXISTS app_user (
    id         serial PRIMARY KEY,
    email      text NOT NULL UNIQUE,
    name       text NOT NULL,
    role       text NOT NULL DEFAULT 'operator' CHECK (role IN ('operator', 'manager', 'engineer', 'admin')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_subscription (
    user_id       int NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    substation_id int NOT NULL REFERENCES substation(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, substation_id)
);
