"""Device simulator worker (doc §02 edge layer).

    python -m app.simulator --backfill-minutes 30 --duration 60
    python -m app.simulator --duration 300 --fault dev_014:OVERLOAD

Emits physically consistent readings for every seeded device and POSTs them to
/api/ingest, which is the same path a real meter feed would take.

The numbers below are calibration knobs, not magic: a real grid's load curve is
tuned against what the charts actually look like, so keep them named and at the top.
"""

import argparse
import math
import random
import time
import json
import os
from datetime import datetime, timedelta, timezone

import httpx

from .config import settings

# --- calibration knobs -------------------------------------------------------
NOMINAL_V = 230.0          # EU LV line voltage
NOMINAL_HZ = 50.0
V_NOISE = 0.012            # +/- 1.2% jitter on voltage
V_SAG_PER_LOAD = 0.035     # voltage droops up to 3.5% at full rated load
HZ_NOISE = 0.03            # grid frequency stays in a tight band
PHASE_FACTOR = 1.0         # 1.0 = single-phase model; sqrt(3) for 3-phase LV
LOAD_NOISE = 0.08          # per-tick load jitter
BASE_UTILISATION = {       # fraction of rated load at the daily average
    "residential": 0.42,
    "commercial": 0.55,
    "industrial": 0.68,
}
PF_RANGE = {
    "residential": (0.92, 0.97),
    "commercial": (0.90, 0.95),
    "industrial": (0.85, 0.92),
}
# Multiplier on base load per hour of day. Residential double-peaks morning and
# evening; commercial plateaus in office hours; industrial runs nearly flat.
DIURNAL = {
    "residential": [.45,.38,.34,.32,.34,.45,.72,1.05,1.10,.85,.72,.70,
                    .74,.72,.70,.75,.95,1.30,1.55,1.50,1.30,1.05,.80,.58],
    "commercial":  [.30,.28,.27,.27,.30,.42,.70,1.05,1.35,1.45,1.48,1.45,
                    1.40,1.45,1.48,1.42,1.30,1.05,.72,.55,.45,.40,.36,.32],
    "industrial":  [.82,.80,.80,.80,.84,.95,1.10,1.20,1.25,1.26,1.25,1.20,
                    1.12,1.22,1.26,1.25,1.20,1.10,1.00,.95,.92,.90,.86,.84],
}
FAULTS = ("OVERLOAD", "VOLTAGE_SAG", "FREQ_DEVIATION", "PF_LOW", "FLATLINE")
# -----------------------------------------------------------------------------


class DeviceSim:
    def __init__(self, device: dict, rng: random.Random):
        self.id = device["id"]
        self.label = device["label"]
        self.type = device["device_type"]
        self.rated = device["rated_load_kw"]
        self.online = device["status"] == "online"
        self.rng = rng
        self.energy = device.get("energy", rng.uniform(1_000, 90_000))  # load from state or randomize
        self.phase = rng.uniform(0, 2 * math.pi)  # de-synchronise identical devices
        self.fault: str | None = None

    def reading(self, ts: datetime, dt_hours: float) -> dict | None:
        if not self.online or self.fault == "FLATLINE":
            return None

        hour = ts.hour + ts.minute / 60.0
        curve = DIURNAL[self.type]
        lo, hi = curve[int(hour) % 24], curve[(int(hour) + 1) % 24]
        shape = lo + (hi - lo) * (hour % 1.0)                     # smooth across the hour
        wobble = 1 + 0.05 * math.sin(self.phase + hour * 0.9)     # per-device drift
        noise = 1 + self.rng.gauss(0, LOAD_NOISE)

        kw = self.rated * BASE_UTILISATION[self.type] * shape * wobble * noise
        if self.fault == "OVERLOAD":
            kw = self.rated * self.rng.uniform(1.15, 1.4)
        kw = max(kw, self.rated * 0.02)

        load_frac = min(kw / self.rated, 1.5)
        volts = NOMINAL_V * (1 - V_SAG_PER_LOAD * load_frac + self.rng.gauss(0, V_NOISE))
        if self.fault == "VOLTAGE_SAG":
            volts = self.rng.uniform(198, 214)

        pf = self.rng.uniform(*PF_RANGE[self.type])
        if self.fault == "PF_LOW":
            pf = self.rng.uniform(0.55, 0.72)

        hz = NOMINAL_HZ + self.rng.gauss(0, HZ_NOISE)
        if self.fault == "FREQ_DEVIATION":
            hz = NOMINAL_HZ + self.rng.choice([-1, 1]) * self.rng.uniform(0.25, 0.6)

        amps = kw * 1000.0 / (volts * pf * PHASE_FACTOR)
        self.energy += kw * dt_hours

        return {
            "device_id": self.id,
            "ts": ts.isoformat(),
            "active_power_kw": round(kw, 3),
            "voltage_v": round(volts, 2),
            "current_a": round(amps, 2),
            "frequency_hz": round(hz, 3),
            "power_factor": round(pf, 3),
            "energy_kwh": round(self.energy, 3),
        }


def post(client: httpx.Client, url: str, batch: list[dict]) -> None:
    if not batch:
        return
    r = client.post(url + "/api/ingest", json=batch,
                    headers={"X-Ingest-Token": settings.ingest_token}, timeout=30)
    r.raise_for_status()
    body = r.json()
    if body["rejected"]:
        print(f"  ! {body['rejected']} readings rejected")


def main() -> None:
    p = argparse.ArgumentParser(description="GridSight device simulator")
    p.add_argument("--api", default="http://127.0.0.1:8000")
    p.add_argument("--interval", type=float, default=1.0, help="seconds between readings")
    p.add_argument("--backfill-minutes", type=int, default=0)
    p.add_argument("--duration", type=int, default=0, help="seconds of live streaming")
    p.add_argument("--devices", type=int, default=0, help="cap device count (0 = all)")
    p.add_argument("--fault", action="append", default=[],
                   help=f"label:TYPE, TYPE in {','.join(FAULTS)}")
    args = p.parse_args()

    rng = random.Random()
    with httpx.Client() as client:
        devices = client.get(f"{args.api}/api/devices", timeout=30).json()
        if not devices:
            raise SystemExit("no devices — run `python -m app.seed` first")
        if args.devices:
            devices = devices[: args.devices]
            
        # N3: Load previous energy state
        state_file = os.path.join(os.path.dirname(__file__), ".simulator_state.json")
        try:
            with open(state_file, "r") as f:
                state = json.load(f)
        except (FileNotFoundError, json.JSONDecodeError):
            state = {}
            
        for d in devices:
            if str(d["id"]) in state:
                d["energy"] = state[str(d["id"])]
                
        sims = {d["label"]: DeviceSim(d, rng) for d in devices}

        for spec in args.fault:
            label, _, kind = spec.partition(":")
            if label not in sims or kind not in FAULTS:
                raise SystemExit(f"bad --fault {spec!r}; labels are dev_001.. types {FAULTS}")
            sims[label].fault = kind
            print(f"fault injected: {label} -> {kind}")

        sim_list = list(sims.values())
        dt_hours = args.interval / 3600.0

        if args.backfill_minutes:
            now = datetime.now(timezone.utc).replace(microsecond=0)
            start = now - timedelta(minutes=args.backfill_minutes)
            ticks = int(args.backfill_minutes * 60 / args.interval)
            print(f"backfilling {args.backfill_minutes} min "
                  f"({ticks} ticks x {len(sim_list)} devices)...")
            batch: list[dict] = []
            for i in range(ticks):
                ts = start + timedelta(seconds=i * args.interval)
                batch += [r for s in sim_list if (r := s.reading(ts, dt_hours))]
                if len(batch) >= 2000:
                    post(client, args.api, batch)
                    batch = []
            post(client, args.api, batch)
            print("backfill done")

        if args.duration:
            print(f"streaming {len(sim_list)} devices for {args.duration}s "
                  f"every {args.interval}s (ctrl-c to stop)")
            deadline = time.monotonic() + args.duration
            try:
                while time.monotonic() < deadline:
                    tick = time.monotonic()
                    ts = datetime.now(timezone.utc).replace(microsecond=0)
                    post(client, args.api,
                         [r for s in sim_list if (r := s.reading(ts, dt_hours))])
                    time.sleep(max(0.0, args.interval - (time.monotonic() - tick)))
            except KeyboardInterrupt:
                print("\nstopped")

    if not args.backfill_minutes and not args.duration:
        print("nothing to do — pass --backfill-minutes and/or --duration")

    # Save energy state
    if sim_list:
        state = {str(s.id): s.energy for s in sim_list}
        with open(state_file, "w") as f:
            json.dump(state, f)


if __name__ == "__main__":
    main()
