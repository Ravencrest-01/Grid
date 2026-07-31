import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app

@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c

@pytest.fixture(scope="session")
def device(client):
    res = client.get("/api/devices")
    assert res.status_code == 200, res.text
    devices = res.json()
    assert len(devices) > 0, "No devices in the database. Did you run the seed script?"
    return devices[0]
