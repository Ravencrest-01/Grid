import asyncio
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from ..services import hub

router = APIRouter()

@router.websocket("/ws/telemetry")
async def ws_telemetry(websocket: WebSocket):
    await websocket.accept()
    client = await hub.register(websocket)

    async def send_frames():
        while True:
            try:
                frame = await client.queue.get()
                # Use model_dump(mode="json") to properly serialize datetimes
                await websocket.send_json({
                    "type": "reading",
                    "data": frame.model_dump(mode="json")
                })
            except asyncio.CancelledError:
                break
            except Exception:
                break

    sender_task = asyncio.create_task(send_frames())

    try:
        while True:
            data = await websocket.receive_json()
            action = data.get("action")
            substation_id = data.get("substation_id")

            if action == "subscribe" and isinstance(substation_id, int):
                hub.subscribe(websocket, substation_id)
            elif action == "unsubscribe" and isinstance(substation_id, int):
                hub.unsubscribe(websocket, substation_id)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        sender_task.cancel()
        hub.unregister(websocket)
