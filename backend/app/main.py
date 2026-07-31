from contextlib import asynccontextmanager
import asyncio

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import db
from .config import settings
from .routers.api import router as api_router
from .routers.ws import router as ws_router
from .services import hub


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.pool.open()
    
    # Initialize ML models for Batch 4
    from .services import anomaly
    anomaly.init_model()

    heartbeat_task = asyncio.create_task(hub.heartbeat_loop())
    yield
    heartbeat_task.cancel()
    db.pool.close()


app = FastAPI(title="GridSight API", version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(api_router)
app.include_router(ws_router)


@app.get("/health")
def health() -> dict:
    row = db.query_one(
        "SELECT (SELECT count(*) FROM substation) AS substations, "
        "(SELECT count(*) FROM device) AS devices, "
        "(SELECT count(*) FROM reading) AS readings, "
        "(SELECT count(*) FROM tariff) AS tariffs"
    )
    return {"status": "ok", "db": "ok", "counts": row}
