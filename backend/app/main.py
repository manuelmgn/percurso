import asyncio
import math
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request, HTTPException, Depends
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from app.config import settings
from app.database import engine, Base, db_session
from app.auth import get_current_user
from app.services import user_service, immich_service, visit_service
from app.routers import auth, me, users, places, projects, trips, trip_photos, activities, images, tiles, search, stats, admin, milestones, pins, notifications, push, immich

# Import all models so they are registered with SQLAlchemy before create_all
from app.models import User, Session, Place, UserPlace, Project, ProjectPlace, Trip, TripPlace, TripProject, Activity, Milestone, Pin, Notification, PushSubscription, Photo, SavedCompanion, EntityVisitDaily, EntityVisitScore  # noqa: F401


def _apply_lightweight_migrations():
    """Add columns/indexes introduced after the schema was first created.

    The project uses create_all instead of Alembic, so existing databases
    need new schema pieces added by hand. Every entry below must be
    idempotent: column/index existence is checked before touching anything."""
    from sqlalchemy import inspect, text

    inspector = inspect(engine)

    _ADDED_COLUMNS = {
        "projects": {
            "is_smart": "BOOLEAN NOT NULL DEFAULT 0",
            "smart_rules": "JSON",
        },
        "project_places": {"is_unmarked": "BOOLEAN NOT NULL DEFAULT 0"},
        "trip_place_relations": {"position": "INTEGER", "visit_dates": "JSON"},
        "trips": {
            "title": "VARCHAR(255)",
            # Plain INTEGER on purpose: SQLite cannot attach the FK to an
            # ALTER-added column, so the service layer clears dangling
            # covers (see the photos router and the Trip model comment).
            "cover_photo_id": "INTEGER",
            "cover_immich_asset_id": "VARCHAR(64)",
            "external_links": "JSON",
            "immich_album_id": "VARCHAR(64)",
            "immich_owner_id": "INTEGER",
        },
        "photos": {
            "position": "INTEGER",
            "taken_at": "DATETIME",
            "lat": "FLOAT",
            "lon": "FLOAT",
        },
        "users": {
            "theme": "VARCHAR(6) NOT NULL DEFAULT 'system'",
            "yearly_trip_goal": "INTEGER",
            "immich_api_key": "TEXT",
            "default_trip_mode": "VARCHAR(16) NOT NULL DEFAULT 'manual'",
        },
        "sessions": {"csrf_token": "VARCHAR(64)"},
    }

    # Indexes absent from the original schema; create_all only builds them on
    # new databases, so older ones need them synced by hand. Maps table name
    # to (index name, SQL definition).
    _ADDED_INDEXES = {
        "notifications": ("ix_notifications_user_read", "CREATE INDEX ix_notifications_user_read ON notifications (user_id, is_read)"),
    }

    with engine.begin() as conn:
        for table, columns in _ADDED_COLUMNS.items():
            if not inspector.has_table(table):
                continue
            existing = {c["name"] for c in inspector.get_columns(table)}
            for column, ddl in columns.items():
                if column not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))

    # Backfill photos.position for rows predating the column, preserving the
    # order the gallery used to show (created_at, id) per trip. Idempotent:
    # only NULL positions are touched, and new uploads always get an explicit
    # position, so a second run is a no-op.
    inspector = inspect(engine)
    if inspector.has_table("photos") and "position" in {c["name"] for c in inspector.get_columns("photos")}:
        with engine.begin() as conn:
            rows = conn.execute(
                text(
                    "SELECT id, trip_id FROM photos WHERE position IS NULL "
                    "ORDER BY trip_id, created_at, id"
                )
            ).fetchall()
            next_by_trip: dict[int, int] = {}
            for photo_id, trip_id in rows:
                if trip_id not in next_by_trip:
                    max_pos = conn.execute(
                        text("SELECT COALESCE(MAX(position), -1) FROM photos WHERE trip_id = :t"),
                        {"t": trip_id},
                    ).scalar()
                    next_by_trip[trip_id] = int(max_pos) + 1
                conn.execute(
                    text("UPDATE photos SET position = :p WHERE id = :id"),
                    {"p": next_by_trip[trip_id], "id": photo_id},
                )
                next_by_trip[trip_id] += 1

    # Backfill trip_place_relations.position the same way, preserving the
    # previous implicit order (added_at, id) per trip. Idempotent: only NULL
    # positions are touched and new rows always get an explicit position.
    inspector = inspect(engine)
    if inspector.has_table("trip_place_relations") and "position" in {
        c["name"] for c in inspector.get_columns("trip_place_relations")
    }:
        with engine.begin() as conn:
            rows = conn.execute(
                text(
                    "SELECT id, trip_id FROM trip_place_relations WHERE position IS NULL "
                    "ORDER BY trip_id, added_at, id"
                )
            ).fetchall()
            next_stop: dict[int, int] = {}
            for row_id, trip_id in rows:
                if trip_id not in next_stop:
                    max_pos = conn.execute(
                        text("SELECT COALESCE(MAX(position), -1) FROM trip_place_relations WHERE trip_id = :t"),
                        {"t": trip_id},
                    ).scalar()
                    next_stop[trip_id] = int(max_pos) + 1
                conn.execute(
                    text("UPDATE trip_place_relations SET position = :p WHERE id = :id"),
                    {"p": next_stop[trip_id], "id": row_id},
                )
                next_stop[trip_id] += 1

    # A fresh inspector: the one above may have cached column info from
    # before the ALTER statements ran.
    inspector = inspect(engine)
    for table, (index_name, ddl) in _ADDED_INDEXES.items():
        if not inspector.has_table(table):
            continue
        if index_name in [idx["name"] for idx in inspector.get_indexes(table)]:
            continue
        with engine.begin() as conn:
            conn.execute(text(ddl))

    # One-time backfill of user_companions from existing trips' companions_text
    # (only when the table is still empty so explicitly deleted entries never
    # get resurrected on restart).
    if inspector.has_table("user_companions") and inspector.has_table("trips"):
        from datetime import datetime, timezone
        with engine.begin() as conn:
            existing_count = conn.execute(text("SELECT COUNT(*) FROM user_companions")).scalar() or 0
            if existing_count == 0:
                trip_rows = conn.execute(
                    text(
                        "SELECT creator_id, companions_text FROM trips "
                        "WHERE companions_text IS NOT NULL AND companions_text != ''"
                    )
                ).fetchall()
                seen: set[tuple[int, str]] = set()
                now = datetime.now(timezone.utc)
                for creator_id, raw_text in trip_rows:
                    for part in str(raw_text).split(","):
                        name = part.strip()[:100]
                        if not name:
                            continue
                        norm = name.casefold()
                        key = (creator_id, norm)
                        if key in seen:
                            continue
                        seen.add(key)
                        conn.execute(
                            text(
                                "INSERT INTO user_companions (user_id, name, normalized_name, created_at) "
                                "VALUES (:uid, :name, :norm, :now)"
                            ),
                            {"uid": creator_id, "name": name, "norm": norm, "now": now},
                        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _apply_lightweight_migrations()
    with db_session() as db:
        user_service.seed_default_admin(db)
        visit_service.recalculate_recent_scores(db)
        visit_service.recalculate_archive_scores(db)
    scheduler_task = asyncio.create_task(visit_service.run_visit_score_scheduler())
    try:
        yield
    finally:
        scheduler_task.cancel()
        with suppress(asyncio.CancelledError):
            await scheduler_task
        await immich_service.close_client()


app = FastAPI(
    title="Percursos",
    description="Private travel and places tracker",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts_list)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    # HSTS only makes sense once session cookies are Secure (i.e. production).
    if settings.session_cookie_secure_resolved:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response

@app.exception_handler(OverflowError)
async def overflow_error_handler(request: Request, exc: OverflowError):
    # SQLite binds integers as int64; an id beyond that range (path or body)
    # raises OverflowError at bind time. Surface it as a clean 422 instead
    # of an unhandled 500.
    return JSONResponse(status_code=422, content={"detail": "Identificador fora do intervalo suportado"})


def _json_safe(value):
    """Replace non-finite floats with their string form so the 422 body is
    serialisable (a NaN in the rejected input otherwise crashes the default
    RequestValidationError handler with a 500)."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    return value


@app.exception_handler(RequestValidationError)
async def request_validation_error_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(_json_safe(exc.errors()))})


app.include_router(auth.router)
app.include_router(me.router)
app.include_router(users.router)
app.include_router(places.router)
app.include_router(projects.router)
app.include_router(trips.router)
app.include_router(trip_photos.router)
app.include_router(activities.router)
app.include_router(images.router)
app.include_router(tiles.router)
app.include_router(search.router)
app.include_router(stats.router)
app.include_router(milestones.router)
app.include_router(admin.router)
app.include_router(pins.router)
app.include_router(notifications.router)
app.include_router(push.router)
app.include_router(immich.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}


# Uploaded files (avatars, trip photos, images embedded in notes) are private
# user content: require a session (the <img> tags send the session cookie,
# same-origin) and forbid shared caches. Filenames are UUIDs, so immutable is
# still safe.
@app.api_route("/uploads/{filename}", methods=["GET", "HEAD"])
def serve_upload(filename: str, _user: User = Depends(get_current_user)):
    if "/" in filename or ".." in filename:
        raise HTTPException(status_code=404, detail="Not found")
    file_path = settings.uploads_dir / filename
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(file_path, headers={"Cache-Control": "private, max-age=31536000, immutable"})


app.mount("/tile-cache", StaticFiles(directory=settings.tile_cache_dir), name="tile-cache")


# Serve the React SPA for all non-API routes
if settings.frontend_dist.exists():
    app.mount("/assets", StaticFiles(directory=settings.frontend_dist / "assets"), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str, request: Request):
        if full_path.startswith("api/") or full_path.startswith("uploads/") or full_path.startswith("tile-cache/"):
            raise HTTPException(status_code=404, detail="Not found")

        # Serve static files from frontend/dist if they exist (e.g. fonts, icons, favicon.ico)
        if full_path:
            target_file = (settings.frontend_dist / full_path).resolve()
            try:
                if target_file.is_file() and target_file.is_relative_to(settings.frontend_dist.resolve()):
                    return FileResponse(target_file)
            except (ValueError, OSError):
                pass

        index_file = settings.frontend_dist / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
        raise HTTPException(status_code=404, detail="Frontend not built")
