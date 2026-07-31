import asyncio
import logging
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..services import hub

log = logging.getLogger(__name__)
router = APIRouter()

@router.websocket("/ws/telemetry")
async def ws_telemetry(websocket: WebSocket):
    await websocket.accept()
    client = await hub.register(websocket)

    async def send_frames():
        try:
            while True:
                msg = await client.queue.get()
                await websocket.send_json(msg)
        except asyncio.CancelledError:
            pass
        except Exception as e:
            log.error(f"WebSocket sender error: {e}")
            await websocket.close()

    sender_task = asyncio.create_task(send_frames())

    try:
        while True:
            data = await websocket.receive_json()
            action = data.get("action")
            substation_ids = data.get("substation_ids")

            if action == "subscribe" and isinstance(substation_ids, list):
                hub.subscribe(websocket, substation_ids)
            elif action == "unsubscribe" and isinstance(substation_ids, list):
                hub.unsubscribe(websocket, substation_ids)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        sender_task.cancel()
        hub.unregister(websocket)
