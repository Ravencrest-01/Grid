"""Test bootstrap.

DATABASE_URL now points at Supabase, and this suite is destructive: it INSERTs
readings and alerts against whichever device it picks, and leaves them there.
Run against real history and it silently pollutes it.

So the local database is selected here, before app.config is imported — a real
environment variable beats the .env file in pydantic-settings, and Settings() is
built at import time. Set LOCAL_DATABASE_URL in .env to point this somewhere else.
"""

import os
from pathlib import Path

from dotenv import dotenv_values

_ENV = dotenv_values(Path(__file__).resolve().parents[2] / ".env")
if not os.environ.get("DATABASE_URL") and _ENV.get("LOCAL_DATABASE_URL"):
    os.environ["DATABASE_URL"] = _ENV["LOCAL_DATABASE_URL"]

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402

_REMOTE_MARKERS = ("supabase.com", "amazonaws.com", "rds.")


def pytest_sessionstart(session):
    """Refuse to run against anything that looks hosted."""
    url = settings.database_url
    if any(m in url for m in _REMOTE_MARKERS) and os.environ.get("ALLOW_REMOTE_TESTS") != "1":
        host = url.split("@")[-1].split("/")[0]
        raise pytest.UsageError(
            f"Refusing to run the test suite against a remote database ({host}).\n"
            "These tests write readings and alerts. Set LOCAL_DATABASE_URL in .env, "
            "or export ALLOW_REMOTE_TESTS=1 if you really mean it."
        )

@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c

@pytest.fixture(scope="session")
def device(client):
    """A metered device — one with a rated load and all five metrics.

    Not simply devices[0]: /api/devices is ordered by label, and the live-data
    'grid' entities sort ahead of dev_001. Those carry a property of the
    synchronous area, have no rated load, and would make every load-based
    assertion below vacuous.
    """
    res = client.get("/api/devices")
    assert res.status_code == 200, res.text
    devices = [d for d in res.json() if d["device_type"] != "grid"]
    assert len(devices) > 0, "No metered devices. Did you run the seed script?"
    return devices[0]
