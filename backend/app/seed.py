"""Reference data: 6 substations, 120 devices, 4 tariffs, 1 user.

    python -m app.seed [--force]

Idempotent — re-running without --force leaves existing rows alone.
--force truncates reference data (and the readings that hang off it).
"""

import random
import sys
from datetime import date, timedelta

from . import db

# Geo spread roughly over the Rhine-Main area; drives the topology map.
SUBSTATIONS = [
    ("Nordwest",     "Frankfurt",    50.1509, 8.6106),
    ("Ostend",       "Frankfurt",    50.1183, 8.7091),
    ("Sudpark",      "Offenbach",    50.0955, 8.7761),
    ("Industriehof", "Hoechst",      50.0989, 8.5342),
    ("Riedberg",     "Kalbach",      50.1721, 8.6284),
    ("Hafen",        "Ruesselsheim", 49.9906, 8.4192),
]

# Substations are sized below the sum of connected rated load, because not every
# meter peaks at once. Calibration knob: raising it makes the topology map greener,
# lowering it pushes nodes into warning. 0.8 puts a typical evening around 55-65%.
DIVERSITY_FACTOR = 0.8

# (type, share of the 120 devices, rated_load_kw range)
DEVICE_MIX = [
    ("residential", 0.55, (8.0, 25.0)),
    ("commercial",  0.30, (40.0, 160.0)),
    ("industrial",  0.15, (200.0, 750.0)),
]

TARIFFS = [
    # name, region, rate/kWh, peak_start, peak_end, multiplier, currency
    ("Standard LV",      "Frankfurt",    0.3200, "17:00", "21:00", 1.450, "EUR"),
    ("Commercial Flex",  "Frankfurt",    0.2650, "08:00", "20:00", 1.300, "EUR"),
    ("Industrial HT",    "Hoechst",      0.1980, "06:00", "22:00", 1.220, "EUR"),
    ("Night Saver",      "Ruesselsheim", 0.2900, "16:00", "20:00", 1.800, "EUR"),
]


def seed(force: bool = False) -> None:
    rng = random.Random(20260731)  # fixed seed: reruns produce the same grid

    with db.conn() as c:
        if force:
            c.execute(
                "TRUNCATE substation, device, reading, anomaly_score, alert, "
                "tariff, cost_record, app_user, user_subscription RESTART IDENTITY CASCADE"
            )
            print("truncated reference data")

        if c.execute("SELECT count(*) AS n FROM substation").fetchone()["n"]:
            print("already seeded — pass --force to rebuild")
            return

        sub_ids = []
        for name, region, lat, lng in SUBSTATIONS:
            row = c.execute(
                "INSERT INTO substation (name, region, capacity_kw, lat, lng) "
                "VALUES (%s, %s, 0, %s, %s) RETURNING id",
                (name, region, lat, lng),
            ).fetchone()
            sub_ids.append(row["id"])

        # 120 devices dealt round-robin across substations so every node has a mix.
        plan = []
        for dtype, share, (lo, hi) in DEVICE_MIX:
            plan += [(dtype, lo, hi)] * round(120 * share)
        rng.shuffle(plan)

        today = date.today()
        for i, (dtype, lo, hi) in enumerate(plan, start=1):
            sub_id = sub_ids[i % len(sub_ids)]
            c.execute(
                "INSERT INTO device (substation_id, device_type, label, rated_load_kw, "
                "install_date, status) VALUES (%s, %s, %s, %s, %s, %s)",
                (
                    sub_id,
                    dtype,
                    f"dev_{i:03d}",
                    round(rng.uniform(lo, hi), 1),
                    today - timedelta(days=rng.randint(90, 2200)),
                    "online" if rng.random() > 0.02 else "maintenance",
                ),
            )

        # Size each substation against the load actually dealt to it.
        c.execute(
            "UPDATE substation s SET capacity_kw = round((%s * agg.rated)::numeric, -1) "
            "FROM (SELECT substation_id, sum(rated_load_kw) AS rated FROM device "
            "      GROUP BY 1) agg WHERE agg.substation_id = s.id",
            (DIVERSITY_FACTOR,),
        )

        for t in TARIFFS:
            c.execute(
                "INSERT INTO tariff (name, region, rate_per_kwh, peak_start, peak_end, "
                "peak_multiplier, currency) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                t,
            )

        user = c.execute(
            "INSERT INTO app_user (email, name, role) VALUES (%s, %s, %s) RETURNING id",
            ("ritiksingh1859@gmail.com", "Ritik Kumar", "operator"),
        ).fetchone()
        c.cursor().executemany(
            "INSERT INTO user_subscription (user_id, substation_id) VALUES (%s, %s)",
            [(user["id"], s) for s in sub_ids],
        )

    counts = db.query_one(
        "SELECT (SELECT count(*) FROM substation) AS substations, "
        "(SELECT count(*) FROM device) AS devices, (SELECT count(*) FROM tariff) AS tariffs"
    )
    print(f"seeded {counts}")


if __name__ == "__main__":
    db.pool.open()
    seed(force="--force" in sys.argv)
