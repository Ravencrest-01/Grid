import asyncio
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from fastapi import WebSocket

from ..config import settings
from ..schemas import ReadingFrame

log = logging.getLogger(__name__)

@dataclass
class Client:
    ws: WebSocket
    loop: asyncio.AbstractEventLoop
    subs: set[int] = field(default_factory=set)
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=settings.client_queue_max))

# ponytail: In-memory pub/sub. A multi-instance API requires Redis pub/sub.
CONNECTIONS: dict[WebSocket, Client] = {}

async def register(ws: WebSocket) -> Client:
    client = Client(
        ws=ws,
        loop=asyncio.get_running_loop(),
        queue=asyncio.Queue(maxsize=settings.client_queue_max)
    )
    CONNECTIONS[ws] = client
    return client

def unregister(ws: WebSocket):
    CONNECTIONS.pop(ws, None)

def subscribe(ws: WebSocket, substation_ids: list[int]):
    if ws in CONNECTIONS:
        CONNECTIONS[ws].subs.update(substation_ids)

def unsubscribe(ws: WebSocket, substation_ids: list[int]):
    if ws in CONNECTIONS:
        CONNECTIONS[ws].subs.difference_update(substation_ids)

def broadcast(frame: ReadingFrame, substation_id: int):
    """
    Push a frame to all clients subscribed to its substation.
    Drops the oldest frame if the client's queue is full.
    Thread-safe since it's called from AnyIO worker thread.
    """
    msg = {"type": "reading", "data": frame.model_dump(mode="json")}
    for client in list(CONNECTIONS.values()):
        if substation_id in client.subs:
            def _push(c=client, m=msg):
                try:
                    c.queue.put_nowait(m)
                except asyncio.QueueFull:
                    # Back-pressure: drop the oldest frame
                    try:
                        c.queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                    c.queue.put_nowait(m)
            client.loop.call_soon_threadsafe(_push)

def broadcast_alert(alert_row: tuple, substation_id: int):
    # alert_row: (device_id, alert_type, severity, msg, ts, 'open')
    data = {
        "device_id": alert_row[0],
        "type": alert_row[1],
        "severity": alert_row[2],
        "message": alert_row[3],
    }
    msg = {"type": "alert", "data": data}
    for client in list(CONNECTIONS.values()):
        if substation_id in client.subs:
            def _push(c=client, m=msg):
                try:
                    c.queue.put_nowait(m)
                except asyncio.QueueFull:
                    pass
            client.loop.call_soon_threadsafe(_push)

async def heartbeat_loop():
    """Send a ping to all active clients through their queue."""
    while True:
        try:
            await asyncio.sleep(settings.heartbeat_s)
            msg = {
                "type": "heartbeat",
                "data": {"ts": datetime.now(timezone.utc).isoformat()}
            }
            for client in list(CONNECTIONS.values()):
                try:
                    client.queue.put_nowait(msg)
                except asyncio.QueueFull:
                    pass
        except asyncio.CancelledError:
            break
        except Exception as e:
            log.error(f"Heartbeat error: {e}")
