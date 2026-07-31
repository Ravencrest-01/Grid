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

-- Immutable time-series fact. (device_id, ts) is the natural key: one reading per
-- device per instant, which also makes a retried ingest batch idempotent.
CREATE TABLE IF NOT EXISTS reading (
    device_id       int NOT NULL REFERENCES device(id) ON DELETE CASCADE,
    ts              timestamptz NOT NULL,
    active_power_kw double precision NOT NULL,
    voltage_v       double precision NOT NULL,
    current_a       double precision NOT NULL,
    frequency_hz    double precision NOT NULL,
    power_factor    double precision NOT NULL,
    energy_kwh      double precision NOT NULL,
    PRIMARY KEY (device_id, ts)
);
CREATE INDEX IF NOT EXISTS reading_ts_idx ON reading (ts DESC);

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

CREATE TABLE IF NOT EXISTS cost_record (
    id            serial PRIMARY KEY,
    device_id     int REFERENCES device(id) ON DELETE CASCADE,
    substation_id int REFERENCES substation(id) ON DELETE CASCADE,
    tariff_id     int NOT NULL REFERENCES tariff(id) ON DELETE CASCADE,
    period_start  timestamptz NOT NULL,
    period_end    timestamptz NOT NULL,
    total_kwh     double precision NOT NULL,
    baseline_cost numeric(12, 4) NOT NULL,
    shifted_cost  numeric(12, 4) NOT NULL,
    savings       numeric(12, 4) NOT NULL,
    CHECK (device_id IS NOT NULL OR substation_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS cost_record_device_idx ON cost_record (device_id, period_start DESC);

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
