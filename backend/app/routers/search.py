from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth import get_current_user
from app.models import User, Place
from app.schemas import SearchResult, PlaceResponse
from app.serializers import to_trip_list_responses, to_project_list_responses
from app.services import visibility_service, place_service, visit_service

router = APIRouter(prefix="/api/search", tags=["search"])

FEATURED_LIMIT = 6


@router.get("/featured", response_model=SearchResult)
def featured(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Top places, trips, and projects for this user by time-decayed visit score."""
    ranked_place_ids = visit_service.get_featured_entity_ids(db, user.id, "place")
    ranked_trip_ids = visit_service.get_featured_entity_ids(db, user.id, "trip")
    ranked_project_ids = visit_service.get_featured_entity_ids(db, user.id, "project")

    # Places: enforce visibility and preserve score order.
    featured_places: list[Place] = []
    if ranked_place_ids:
        visible_place_ids = place_service.get_visible_place_ids(db, user)
        eligible_place_ids = [pid for pid in ranked_place_ids if pid in visible_place_ids][:FEATURED_LIMIT]
        if eligible_place_ids:
            by_id = {
                p.id: p
                for p in db.query(Place).filter(Place.id.in_(eligible_place_ids)).all()
            }
            featured_places = [by_id[pid] for pid in eligible_place_ids if pid in by_id]

    # Trips: filter through visibility_service and preserve score order.
    featured_trips = []
    if ranked_trip_ids:
        visible_trips_by_id = {t.id: t for t in visibility_service.get_visible_trips(db, user)}
        ordered_trips = [visible_trips_by_id[tid] for tid in ranked_trip_ids if tid in visible_trips_by_id][:FEATURED_LIMIT]
        featured_trips = to_trip_list_responses(db, user, ordered_trips)

    # Projects: filter through visibility_service and preserve score order.
    featured_projects = []
    if ranked_project_ids:
        visible_projects_by_id = {p.id: p for p in visibility_service.get_visible_projects(db, user)}
        ordered_projects = [visible_projects_by_id[pid] for pid in ranked_project_ids if pid in visible_projects_by_id][:FEATURED_LIMIT]
        featured_projects = to_project_list_responses(db, user, ordered_projects)

    return SearchResult(
        places=[PlaceResponse.model_validate(p) for p in featured_places],
        trips=featured_trips,
        projects=featured_projects,
    )


@router.get("/", response_model=SearchResult)
def search(
    q: str = Query(..., min_length=2),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    query = q.lower()

    # Search trips (title, notes and any visited place's name)
    matching_trips = [
        t
        for t in visibility_service.get_visible_trips(db, user)
        if query in (t.title or "").lower()
        or query in (t.notes or "").lower()
        or any(query in tp.place.name.lower() for tp in t.places)
    ]

    # Search projects (name or description)
    matching_projects = [
        p for p in visibility_service.get_visible_projects(db, user)
        if query in p.name.lower()
        or (p.description and query in p.description.lower())
    ]

    # Search places — only those the user can actually see (visited in a
    # visible trip or targeted by a visible project).
    visible_place_ids = place_service.get_visible_place_ids(db, user)
    matching_places = (
        db.query(Place)
        .filter(
            Place.id.in_(visible_place_ids),
            Place.name.ilike(f"%{place_service.escape_like(q)}%", escape="\\"),
        )
        .limit(20)
        .all()
    ) if visible_place_ids else []

    return SearchResult(
        trips=to_trip_list_responses(db, user, matching_trips[:10]),
        projects=to_project_list_responses(db, user, matching_projects[:10]),
        places=[PlaceResponse.model_validate(p) for p in matching_places],
    )
