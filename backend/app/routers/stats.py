from collections import Counter

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth import get_current_user
from app.models import User, Place, UserPlace, PlaceType, TripPlace, Trip, trip_participants
from app.schemas import StatsResponse, StatsSummary, ProjectStat, PlaceRanking, RegionStat, PlaceTypeStat
from app.services import visibility_service, project_service

router = APIRouter(prefix="/api/stats", tags=["stats"])


@router.get("/", response_model=StatsResponse)
def get_stats(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    # One aggregate query for every (trip, place) link the user may see —
    # this endpoint used to traverse trip.places per trip and re-run the
    # visibility check per project.
    place_ids: set[int] = set()
    place_occurrences: Counter[int] = Counter()
    region_counter: Counter[str] = Counter()
    place_type_counter: Counter[PlaceType] = Counter()

    trip_ids = visibility_service.get_visible_trip_ids(db, user)
    companion_names: set[str] = set()
    if trip_ids:
        link_rows = (
            db.query(TripPlace.place_id, Place.hierarchy, Place.place_type)
            .join(Place, Place.id == TripPlace.place_id)
            .filter(TripPlace.trip_id.in_(trip_ids))
            .all()
        )
        for place_id, hierarchy, place_type in link_rows:
            place_ids.add(place_id)
            place_occurrences[place_id] += 1
            place_type_counter[place_type] += 1
            region = (hierarchy or {}).get("region")
            if region:
                region_counter[region] += 1

        # Companheires: distinct users sharing the trips (the owner excluded)
        # plus free-text companion names (comma-separated list).
        participant_rows = (
            db.query(trip_participants.c.user_id)
            .where(
                trip_participants.c.trip_id.in_(trip_ids),
                trip_participants.c.user_id != user.id,
            )
            .distinct()
            .all()
        )
        for (participant_id,) in participant_rows:
            companion_names.add(f"user:{participant_id}")
        text_companions = (
            db.query(Trip.companions_text)
            .filter(
                Trip.id.in_(trip_ids),
                Trip.companions_text.isnot(None),
                Trip.companions_text != "",
            )
            .all()
        )
        for (companions_text,) in text_companions:
            for name in str(companions_text).split(","):
                name = name.strip()
                if name:
                    companion_names.add(f"text:{name.lower()}")

    # Places personally marked as residence or frequent visits also count as
    # visited (added when not already represented via a trip).
    marked_rows = (
        db.query(UserPlace.place_id, Place.hierarchy, Place.place_type)
        .join(Place, Place.id == UserPlace.place_id)
        .filter(UserPlace.user_id == user.id)
        .all()
    )
    for place_id, hierarchy, place_type in marked_rows:
        if place_id not in place_ids:
            place_ids.add(place_id)
            place_type_counter[place_type] += 1
            region = (hierarchy or {}).get("region")
            if region:
                region_counter[region] += 1

    # Project progress in two aggregate queries instead of per-project.
    # Smart projects have no fixed goals, so they stay out of goal/completion stats.
    projects = [p for p in visibility_service.get_visible_projects(db, user) if not p.is_smart]
    progress_by_project = project_service.get_progress_by_project(db, user, projects)

    active_projects = completed_projects = 0
    project_stats = []
    for p in projects:
        progress = progress_by_project[p.id]
        if progress["is_completed"]:
            completed_projects += 1
        else:
            active_projects += 1
        project_stats.append(ProjectStat(
            project_id=p.id,
            project_name=p.name,
            progress_percent=progress["progress_percent"],
            visited_places=progress["visited_places"],
            total_places=progress["total_places"],
        ))

    region_stats = [RegionStat(region=r, count=c) for r, c in region_counter.most_common()]
    # Visit occurrences per place type, across EVERY visible visited place —
    # the stats page donut used to derive this from the top-10 most visited
    # list, silently ignoring the rest.
    place_type_stats = [PlaceTypeStat(place_type=pt, count=c) for pt, c in place_type_counter.most_common()]

    # Most visited places: top 10 occurrences, with place rows fetched in
    # a single query for just those 10 IDs.
    most_visited = []
    top_places = place_occurrences.most_common(10)
    places_by_id = {
        p.id: p for p in db.query(Place).filter(Place.id.in_([pid for pid, _ in top_places]))
    } if top_places else {}
    for place_id, count in top_places:
        place = places_by_id.get(place_id)
        if place:
            most_visited.append(PlaceRanking(
                place_id=place.id,
                place_name=place.name,
                place_type=place.place_type,
                visit_count=count,
            ))

    return StatsResponse(
        summary=StatsSummary(
            trip_count=len(trip_ids),
            place_count=len(place_ids),
            active_projects=active_projects,
            completed_projects=completed_projects,
            companion_count=len(companion_names),
        ),
        project_stats=project_stats,
        region_stats=region_stats,
        place_type_stats=place_type_stats,
        most_visited=most_visited,
    )
