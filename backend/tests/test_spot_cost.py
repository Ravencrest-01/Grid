"""Spot-price cost arithmetic, checked by hand.

No network, no database — the maths is pure, so it is pinned here rather than
inferred from whatever the market happened to do.
"""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.services import cost


def _bucket(hour, kw=None, kwh=None):
    return SimpleNamespace(
        ts=datetime(2026, 7, 30, hour, tzinfo=timezone.utc),
        active_power_kw=kw,
        energy_kwh=kwh,
    )


def test_bucket_kwh_prefers_the_register():
    """A meter's cumulative register is immune to gaps; use it when present."""
    assert cost.bucket_kwh(_bucket(0, kw=100.0, kwh=42.0)) == 42.0


def test_bucket_kwh_integrates_power_when_there_is_no_register():
    """A grid feed publishes instantaneous power: kW averaged over 1 h is kWh."""
    assert cost.bucket_kwh(_bucket(0, kw=100.0)) == 100.0


def test_bucket_kwh_is_zero_when_nothing_is_measured():
    assert cost.bucket_kwh(_bucket(0)) == 0.0


def test_spot_cost_is_hand_computable(monkeypatch):
    """10 kWh at EUR 200/MWh + 10 kWh at EUR 20/MWh.

      baseline = 10 x 0.20 + 10 x 0.02      = EUR 2.20
      shifting 50% of the dear hour to the cheap price:
      saving   = 10 x 0.5 x (0.20 - 0.02)   = EUR 0.90
      shifted  = 2.20 - 0.90                = EUR 1.30
    """
    curve = {
        datetime(2026, 7, 30, 10, tzinfo=timezone.utc): 0.20,   # EUR/kWh
        datetime(2026, 7, 30, 11, tzinfo=timezone.utc): 0.02,
    }
    monkeypatch.setattr(cost, "spot_curve", lambda *a, **k: curve)
    series = [SimpleNamespace(points=[_bucket(10, kw=10.0), _bucket(11, kw=10.0)])]

    sim = cost.simulate_on_spot(
        substation_id=1, series_res=series, shift_pct=0.5,
        frm=datetime(2026, 7, 30, tzinfo=timezone.utc),
        to=datetime(2026, 7, 31, tzinfo=timezone.utc),
        device_id=None,
    )

    assert sim.total_kwh == 20.0
    assert sim.baseline_cost == 2.20
    assert sim.savings == 0.90
    assert sim.shifted_cost == 1.30
    assert sim.peak_kwh == 10.0        # the dearer half
    assert sim.peak_kwh_moved == 5.0


def test_zero_shift_saves_nothing(monkeypatch):
    """The spec's own check: shift_pct=0 must mean savings 0."""
    curve = {datetime(2026, 7, 30, 10, tzinfo=timezone.utc): 0.20}
    monkeypatch.setattr(cost, "spot_curve", lambda *a, **k: curve)
    series = [SimpleNamespace(points=[_bucket(10, kw=10.0)])]

    sim = cost.simulate_on_spot(1, series, 0.0, datetime(2026, 7, 30, tzinfo=timezone.utc),
                                datetime(2026, 7, 31, tzinfo=timezone.utc), None)
    assert sim.savings == 0.0
    assert sim.baseline_cost == sim.shifted_cost


def test_no_prices_means_no_spot_result(monkeypatch):
    """Falls through to the tariff path rather than inventing a price."""
    monkeypatch.setattr(cost, "spot_curve", lambda *a, **k: {})
    series = [SimpleNamespace(points=[_bucket(10, kw=10.0)])]
    assert cost.simulate_on_spot(1, series, 0.5, datetime(2026, 7, 30, tzinfo=timezone.utc),
                                 datetime(2026, 7, 31, tzinfo=timezone.utc), None) is None
