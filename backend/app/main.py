from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .auth import verify_ws_token
from .config import CORS_ORIGINS, DEBUG, FRONTEND_DIST_DIR, UPLOADS_DIR
from .database import Base, SessionLocal, engine
from .migrations import run_safe_migrations
from .models import Alert, Vehicle
from .routers import (
    admin_router,
    alerts_router,
    audio_router,
    auth_router,
    checkposts_router,
    config_router,
    dashboard_router,
    documents_router,
    evidence_router,
    incidents_router,
    inspections_router,
    ocr_router,
    push_router,
    reports_router,
    seizures_router,
    tracking_router,
    vehicles_router,
    workflow_router,
)
from .seed import seed_database
from .serializers import build_checkposts_snapshot, serialize_alert, serialize_vehicle
from .simulator import ConnectionManager, TrackingSimulator

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("checkpoint360")

manager = ConnectionManager()
simulator = TrackingSimulator(manager)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create any new tables & safely migrate existing tables without losing data
    Base.metadata.create_all(bind=engine)
    applied = run_safe_migrations(engine)
    if applied:
        logger.info("Applied %d safe DB migrations: %s", len(applied), ", ".join(applied))

    db = SessionLocal()
    try:
        seed_database(db)
        config_router.ensure_default_configs(db)
        checkposts_router.ensure_default_assignments(db)
    finally:
        db.close()

    app.state.manager = manager
    app.state.simulator = simulator
    simulator.start_loop()
    # Pre-warm local RapidOCR ONNX model in background thread (zero cold-start lag!)
    from .fast_ocr import prewarm_ocr_engine
    prewarm_ocr_engine()
    logger.info("CHECKPOINT 360 backend ready — live tracking & Field Operations active.")
    yield
    await simulator.stop_loop()
    logger.info("CHECKPOINT 360 backend shut down.")


app = FastAPI(
    title="CHECKPOINT 360 API",
    description="Digital Election Check Post & GIS Live Vehicle Tracking Command Center — Shivamogga District (Hackathon Demo)",
    version="1.2.0",
    debug=DEBUG,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials="*" not in CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")

app.include_router(auth_router.router)
app.include_router(dashboard_router.router)
app.include_router(vehicles_router.router)
app.include_router(workflow_router.router)
app.include_router(push_router.router)
app.include_router(tracking_router.router)
app.include_router(checkposts_router.router)
app.include_router(alerts_router.router)
app.include_router(inspections_router.router)
app.include_router(evidence_router.router)
app.include_router(ocr_router.router)
app.include_router(documents_router.router)
app.include_router(audio_router.router)
app.include_router(incidents_router.router)
app.include_router(reports_router.router)
app.include_router(admin_router.router)
app.include_router(seizures_router.router)
app.include_router(config_router.router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "CHECKPOINT 360",
        "version": "1.2.0",
        "simulation": simulator.status(),
    }


@app.websocket("/ws/tracking")
async def ws_tracking(websocket: WebSocket, token: str | None = Query(default=None)):
    if not verify_ws_token(token):
        await websocket.close(code=4401)
        return

    await manager.connect(websocket)
    db = SessionLocal()
    try:
        vehicles = db.query(Vehicle).order_by(Vehicle.id).all()
        alerts = db.query(Alert).order_by(Alert.created_at.desc()).limit(40).all()
        initial_payload = {
            "type": "state_sync",
            "simulation": simulator.status(),
            "vehicles": [serialize_vehicle(v) for v in vehicles],
            "check_posts": build_checkposts_snapshot(db),
            "alerts": [serialize_alert(a) for a in alerts],
        }
    finally:
        db.close()

    try:
        await websocket.send_json(initial_payload)
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"type": "pong", "simulation": simulator.status()})
    except WebSocketDisconnect:
        await manager.disconnect(websocket)
    except Exception:
        await manager.disconnect(websocket)


# Serve built React frontend in production (single-service deployment)
if FRONTEND_DIST_DIR.is_dir():
    _dist_root = FRONTEND_DIST_DIR.resolve()
    _assets_dir = _dist_root / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith(("api/", "ws/", "uploads/")) or full_path in ("api", "ws", "uploads"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (_dist_root / full_path).resolve()
        if full_path and candidate.is_file() and _dist_root in candidate.parents:
            return FileResponse(str(candidate))
        index_file = _dist_root / "index.html"
        if index_file.is_file():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend build not found")
