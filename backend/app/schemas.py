"""Request/response models. The gateway's trust boundary lives in ReadingIn."""

from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, Field

DeviceType = Literal["residential", "commercial", "industrial"]
DeviceStatus = Literal["online", "offline", "maintenance"]
NodeHealth = Literal["normal", "warning", "critical", "offline"]


class Metrics(BaseModel):
    active_power_kw: float
    voltage_v: float
    current_a: float
    frequency_hz: float
    power_factor: float


class ReadingIn(BaseModel):
    """One raw reading off the wire. Structurally-bad input is rejected here (422);
    physically-impossible-but-parseable values are clamped in services.ingest."""

    device_id: int
    ts: datetime
    active_power_kw: float
    voltage_v: float
    current_a: float
    frequency_hz: float
    power_factor: float
    energy_kwh: float


class IngestResult(BaseModel):
    accepted: int
    clamped: int
    rejected: int


class ReadingFrame(BaseModel):
    """Doc §12 sample payload. Same shape over REST and WebSocket."""

    device_id: int
    ts: datetime
    metrics: Metrics
    score: float | None = None
    status: NodeHealth = "normal"


class Bucket(BaseModel):
    ts: datetime
    active_power_kw: float
    voltage_v: float
    current_a: float
    frequency_hz: float
    power_factor: float
    peak_power_kw: float
    energy_kwh: float
    n: int


class ReadingSeries(BaseModel):
    device_id: int
    bucket: Literal["raw", "minute", "hour"]
    from_: datetime = Field(serialization_alias="from")
    to: datetime
    points: list[Bucket]


class Substation(BaseModel):
    id: int
    name: str
    region: str
    capacity_kw: float
    lat: float | None = None
    lng: float | None = None
    device_count: int = 0
    online_count: int = 0
    load_kw: float = 0.0
    load_pct: float = 0.0
    open_alerts: int = 0
    health: NodeHealth = "normal"


class Device(BaseModel):
    id: int
    substation_id: int
    device_type: DeviceType
    label: str
    rated_load_kw: float
    install_date: date | None = None
    status: DeviceStatus


class SubstationDetail(Substation):
    devices: list[Device] = []


class Summary(BaseModel):
    total_load_kw: float
    peak_load_kw_today: float
    active_alerts: int
    devices_total: int
    devices_online: int
    nodes_by_health: dict[str, int]
    substations: int
    as_of: datetime | None = None


class Tariff(BaseModel):
    id: int
    name: str
    region: str
    rate_per_kwh: float
    peak_start: time
    peak_end: time
    peak_multiplier: float
    currency: str
    timezone: str


class Alert(BaseModel):
    id: int
    device_id: int
    alert_type: str
    severity: str
    message: str
    triggered_at: datetime
    resolved_at: datetime | None = None
    status: str


class AnomalyScore(BaseModel):
    device_id: int
    ts: datetime
    score: float
    model_version: str
    is_anomaly: bool


class CostSimulation(BaseModel):
    device_id: int | None = None
    substation_id: int | None = None
    tariff_id: int
    total_kwh: float
    peak_kwh: float
    offpeak_kwh: float
    baseline_cost: float
    shifted_cost: float
    savings: float
    savings_pct: float
    peak_kwh_moved: float
    shift_pct: float
    currency: str
