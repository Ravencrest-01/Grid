import asyncio
import logging
from dataclasses import dataclass, field
from fastapi import WebSocket

from ..schemas import ReadingFrame

log = logging.getLogger(__name__)

@dataclass
class Client:
    ws: WebSocket
    subs: set[int] = field(default_factory=set)
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(maxsize=300))

# ponytail: In-memory pub/sub. A multi-instance API requires Redis pub/sub.
CONNECTIONS: dict[WebSocket, Client] = {}

async def register(ws: WebSocket) -> Client:
    client = Client(ws=ws)
    CONNECTIONS[ws] = client
    return client

def unregister(ws: WebSocket):
    CONNECTIONS.pop(ws, None)

def subscribe(ws: WebSocket, substation_id: int):
    if ws in CONNECTIONS:
        CONNECTIONS[ws].subs.add(substation_id)

def unsubscribe(ws: WebSocket, substation_id: int):
    if ws in CONNECTIONS:
        CONNECTIONS[ws].subs.discard(substation_id)

def broadcast(frame: ReadingFrame, substation_id: int):
    """
    Push a frame to all clients subscribed to its substation.
    Drops the oldest frame if the client's queue is full.
    """
    for client in CONNECTIONS.values():
        if substation_id in client.subs:
            try:
                client.queue.put_nowait(frame)
            except asyncio.QueueFull:
                # Back-pressure: drop the oldest frame
                try:
                    client.queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
                client.queue.put_nowait(frame)

async def heartbeat_loop():
    """Send a ping to all active clients every 15s."""
    while True:
        try:
            await asyncio.sleep(15)
            # We copy the values to avoid RuntimeError if dictionary changes size during iteration
            for client in list(CONNECTIONS.values()):
                try:
                    await client.ws.send_json({"type": "heartbeat"})
                except Exception:
                    # The client is disconnected; it will be unregistered by the ws endpoint
                    pass
        except asyncio.CancelledError:
            break
        except Exception as e:
            log.error(f"Heartbeat error: {e}")
