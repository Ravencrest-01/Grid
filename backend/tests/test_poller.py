"""Poller mapping and the frequency rule.

No network. The upstream payload shape is pinned as a fixture so a change in
Energy-Charts' response surfaces here rather than as silently missing data.
"""

from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app import poller
from app.schemas import Metrics, ReadingFrame
from app.services import alerts
from app.services.health import FREQ_CRITICAL_HZ, FREQ_WARNING_HZ

# Shape captured from a real GET /frequency response.
UPSTREAM = {
    "unix_seconds": [1785369600, 1785369601, 1785369602, 1785369603],
    "data": [50.0119, 50.0087, None, 49.9982],
    "deprecated": False,
}


def _client(payload, status=200):
    return httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(status, json=payload))
    )


def test_fetch_frequency_parses_and_drops_unmeasured():
    with _client(UPSTREAM) as c:
        out = poller.fetch_frequency(
            c, datetime(2026, 7, 30, tzinfo=timezone.utc), datetime(2026, 7, 30, tzinfo=timezone.utc)
        )

    # The None sample is published-but-not-measured and must not become a value.
    assert len(out) == 3
    assert [hz for _, hz in out] == [50.0119, 50.0087, 49.9982]
    assert all(ts.tzinfo is not None for ts, _ in out)
    assert out[0][0] < out[-1][0]  # oldest first


def test_fetch_frequency_raises_on_upstream_error():
    with _client({}, status=503) as c:
        with pytest.raises(poller.UpstreamError):
            poller.fetch_frequency(
                c, datetime(2026, 7, 30, tzinfo=timezone.utc), datetime(2026, 7, 30, tzinfo=timezone.utc)
            )


def test_fetch_retries_through_a_transient_404(monkeypatch):
    """Observed in the wild: identical params 404 once, then succeed."""
    monkeypatch.setattr(poller.time, "sleep", lambda _: None)
    calls = {"n": 0}

    def flaky(request):
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(404, json={})
        return httpx.Response(200, json=UPSTREAM)

    with httpx.Client(transport=httpx.MockTransport(flaky)) as c:
        out = poller.fetch_frequency_retrying(
            c, datetime(2026, 7, 30, tzinfo=timezone.utc), datetime(2026, 7, 30, tzinfo=timezone.utc)
        )

    assert calls["n"] == 2
    assert len(out) == 3


def test_fetch_gives_up_after_exhausting_attempts(monkeypatch):
    monkeypatch.setattr(poller.time, "sleep", lambda _: None)
    with _client({}, status=404) as c:
        with pytest.raises(poller.UpstreamError):
            poller.fetch_frequency_retrying(
                c, datetime(2026, 7, 30, tzinfo=timezone.utc), datetime(2026, 7, 30, tzinfo=timezone.utc), attempts=3
            )


def test_to_readings_omits_metrics_the_source_does_not_measure():
    samples = [(datetime(2026, 7, 30, 12, 0, tzinfo=timezone.utc), 50.01)]
    payload = poller.to_readings(device_id=7, samples=samples)

    assert payload[0]["device_id"] == 7
    assert payload[0]["frequency_hz"] == 50.01
    # Absent, not zero — a zero here would fire VOLTAGE_SAG and PF_LOW.
    for absent in ("voltage_v", "current_a", "power_factor", "active_power_kw"):
        assert absent not in payload[0]


def test_downsample_keeps_the_excursion_not_the_average():
    """The excursion is the entire signal — a mean would erase it."""
    base = datetime(2026, 7, 30, 12, 0, tzinfo=timezone.utc)
    # A 10 s window that is calm apart from one deep dip.
    samples = [(base.replace(second=s), 50.001) for s in range(10)]
    samples[4] = (base.replace(second=4), 49.780)  # 220 mHz dip, one second long

    out = poller.downsample(samples, window_s=10)

    assert len(out) == 1
    ts, hz = out[0]
    assert hz == 49.780, "the dip must survive downsampling"
    assert ts == base.replace(second=4), "and keep its real timestamp"


def test_downsample_reduces_volume_and_invents_nothing():
    base = datetime(2026, 7, 30, 12, 0, tzinfo=timezone.utc)
    samples = [
        (base + timedelta(seconds=s), 50.0 + (s % 7) * 0.001) for s in range(600)
    ]
    out = poller.downsample(samples, window_s=10)

    assert len(out) == 60  # 10 minutes at 1 Hz -> one per 10 s window
    original = {(ts, hz) for ts, hz in samples}
    assert all(s in original for s in out), "every stored point was measured"
    assert [s[0] for s in out] == sorted(s[0] for s in out)


def _frame(hz):
    return ReadingFrame(
        device_id=9001,
        ts=datetime.now(timezone.utc),
        metrics=Metrics(frequency_hz=hz),
    )


@pytest.mark.parametrize(
    "hz, expected",
    [
        (50.0, None),                              # nominal
        (50.0 + FREQ_WARNING_HZ / 2, None),        # inside the standard band
        (50.0 + FREQ_WARNING_HZ * 2, "warning"),   # outside +/-50 mHz
        (50.0 - FREQ_CRITICAL_HZ * 2, "critical"), # outside +/-200 mHz
    ],
)
def test_frequency_bands(hz, expected):
    alerts.COOLDOWN.clear()
    _, raised = alerts.evaluate(_frame(hz), rated_load_kw=0.0)

    freq = [a for a in raised if a[1] == "FREQ_DEVIATION"]
    if expected is None:
        assert freq == []
    else:
        assert len(freq) == 1
        assert freq[0][2] == expected


def test_unknown_capacity_raises_no_overload():
    """rated_load_kw = 0 means capacity unknown, not capacity zero.

    Several real production types publish generation with no matching entry in
    /installed_power. Treating 0 as a threshold made every reading a critical
    overload: 8408 false criticals over two days of real data.
    """
    alerts.COOLDOWN.clear()
    frame = ReadingFrame(
        device_id=9002,
        ts=datetime.now(timezone.utc),
        metrics=Metrics(active_power_kw=1_470_000.0),  # 1.47 GW, real run-of-river
    )
    score, raised = alerts.evaluate(frame, rated_load_kw=0.0)

    assert [a[1] for a in raised] == []
    assert score == 0.0


def test_known_capacity_still_overloads():
    alerts.COOLDOWN.clear()
    frame = ReadingFrame(
        device_id=9003,
        ts=datetime.now(timezone.utc),
        metrics=Metrics(active_power_kw=130.0),
    )
    _, raised = alerts.evaluate(frame, rated_load_kw=100.0)

    assert [(a[1], a[2]) for a in raised] == [("OVERLOAD", "critical")]


def test_generation_at_full_output_is_not_an_overload():
    """A plant at 100% of nameplate is doing its job, not failing.

    OVERLOAD is a demand-side fault. Applying it to production types produced
    170 criticals on nl_biomass (whose published capacity is understated) and 39
    warnings for plant running normally.
    """
    alerts.COOLDOWN.clear()
    frame = ReadingFrame(
        device_id=9004,
        ts=datetime.now(timezone.utc),
        metrics=Metrics(active_power_kw=530_000.0),  # 0.53 GW against 0.42 GW rated
    )
    _, raised = alerts.evaluate(frame, rated_load_kw=420_000.0, device_type="generation")
    assert [a[1] for a in raised] == []

    # …while a metered feeder at the same ratio still raises.
    alerts.COOLDOWN.clear()
    _, raised = alerts.evaluate(frame, rated_load_kw=420_000.0, device_type="industrial")
    assert [(a[1], a[2]) for a in raised] == [("OVERLOAD", "critical")]


def test_absent_metrics_raise_no_alerts():
    """The whole point of NULL: a source that only measures frequency must not
    trip the voltage or power-factor rules."""
    alerts.COOLDOWN.clear()
    _, raised = alerts.evaluate(_frame(50.0), rated_load_kw=100.0)

    assert [a[1] for a in raised] == []
