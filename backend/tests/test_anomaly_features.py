"""The power-only feature space (docs/LIVE_DATA_PLAN.md).

No network, no database. These pin the property that makes one forest usable
across a grid whose devices differ by four orders of magnitude.
"""

from app.services.anomaly import power_features

SOLAR = {"scale": 20_000_000.0, "hourly": [0.0] * 6 + [30_000_000.0] * 12 + [0.0] * 6}
GEO = {"scale": 13_000.0, "hourly": [13_000.0] * 24}


def test_features_are_scale_free():
    """A device at twice its own median looks the same whatever its size.

    Without this a single forest cannot span solar at 54 GW and geothermal at
    13 MW — the large device's ordinary variation would dwarf the small one's
    total failure.
    """
    solar = power_features(40_000_000.0, None, 12, SOLAR)
    geo = power_features(26_000.0, None, 12, GEO)
    assert solar[0] == geo[0] == 2.0


def test_time_of_day_separates_normal_zero_from_outage():
    """Solar at 0 kW is correct at midnight and a total outage at noon."""
    midnight = power_features(0.0, None, 2, SOLAR)
    noon = power_features(0.0, None, 12, SOLAR)

    assert midnight[2] == 0.0            # exactly what this hour expects
    assert noon[2] == -1.5               # a whole 1.5 medians below normal
    assert abs(noon[2]) > abs(midnight[2])


def test_ramp_is_zero_without_a_previous_sample():
    """First sample for a device has no ramp; it must not fake one."""
    assert power_features(10_000_000.0, None, 12, SOLAR)[1] == 0.0
    assert power_features(10_000_000.0, 5_000_000.0, 12, SOLAR)[1] == 0.25
