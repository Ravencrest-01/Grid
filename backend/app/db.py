"""Connection pool + tiny query helpers. psycopg3 only — schema.sql is the DDL
source of truth, so there is nothing for an ORM to redefine."""

import sys
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings

SCHEMA_SQL = Path(__file__).resolve().parent.parent / "schema.sql"

# timezone=UTC is not cosmetic: date_trunc() on a timestamptz buckets in the *session*
# zone, so a Europe/Berlin connection would produce DST-shifted hourly buckets.
#
# check= tests a connection before handing it out and transparently replaces a
# dead one. Without it a connection broken while idle — the server restarting, a
# tunnel dropping, an idle timeout — is served to the next request and surfaces
# as a 500 that persists until the process is restarted. That matters more now
# that the live poller keeps the API up for hours at a time.
pool = ConnectionPool(
    settings.database_url,
    min_size=1,
    max_size=10,
    open=False,
    check=ConnectionPool.check_connection,
    kwargs={"options": "-c timezone=UTC"},
)


@contextmanager
def conn() -> Iterator[Any]:
    with pool.connection() as c:
        c.row_factory = dict_row
        yield c


def query(sql: str, params: Any = None) -> list[dict]:
    with conn() as c:
        return c.execute(sql, params).fetchall()


def query_one(sql: str, params: Any = None) -> dict | None:
    with conn() as c:
        return c.execute(sql, params).fetchone()


def execute(sql: str, params: Any = None) -> None:
    with conn() as c:
        c.execute(sql, params)


def execute_many(sql: str, rows: list[tuple]) -> None:
    with conn() as c:
        c.cursor().executemany(sql, rows)


def init(drop: bool = False) -> None:
    """Apply schema.sql. --drop recreates from clean."""
    with conn() as c:
        if drop:
            c.execute(
                "DROP TABLE IF EXISTS user_subscription, cost_record, app_user, tariff, "
                "alert, anomaly_score, reading, device, substation, alembic_version CASCADE"
            )
            print("dropped existing tables")
        c.execute(SCHEMA_SQL.read_text())
    print(f"schema applied to {settings.database_url.rsplit('@', 1)[-1]}")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args and args[0] == "init":
        pool.open()
        init(drop="--drop" in args)
    else:
        print("usage: python -m app.db init [--drop]")
