from datetime import date, datetime, timezone
from typing import Collection, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import User, Project, ProjectPlace, Place, UserPlace, Trip, TripProject, TripPlace, EntityType
from app.schemas import ProjectCreate, ProjectUpdate, SmartProjectRules
from app.services import visibility_service, notification_service, pin_service, visit_service


def _sync_project_places(db: Session, user: User, project: Project, place_ids: list[int]) -> None:
    """Sync a regular project's target places, preserving existing rows (and
    their `is_unmarked` / `added_at` metadata) for places that remain."""
    requested_ids = list(dict.fromkeys(place_ids))
    valid_place_ids = (
        {row[0] for row in db.query(Place.id).filter(Place.id.in_(requested_ids))}
        if requested_ids
        else set()
    )

    existing_rows = db.query(ProjectPlace).filter(ProjectPlace.project_id == project.id).all()
    existing_ids: set[int] = set()
    for pp in existing_rows:
        if pp.place_id not in valid_place_ids:
            db.delete(pp)
        else:
            existing_ids.add(pp.place_id)

    now = datetime.now(timezone.utc)
    for place_id in requested_ids:
        if place_id in valid_place_ids and place_id not in existing_ids:
            db.add(
                ProjectPlace(
                    project_id=project.id,
                    place_id=place_id,
                    added_by_id=user.id,
                    added_at=now,
                )
            )


def _sync_project_trips(db: Session, user: User, project: Project, trip_ids: list[int]) -> None:
    """Sync a regular project's linked trips within the editor's visibility.

    Requested ids are filtered to visible trips (preventing IDOR probing of
    private trips), and existing links to trips invisible to the editor are
    left untouched so editing a shared project never unlinks another user's
    private trip."""
    requested_ids = set(trip_ids)
    valid_trip_ids = (
        {
            row[0]
            for row in db.query(Trip.id).filter(
                Trip.id.in_(requested_ids),
                visibility_service._trip_is_visible_condition(user.id),
            )
        }
        if requested_ids
        else set()
    )

    visible_existing_rows = (
        db.query(TripProject)
        .join(Trip, Trip.id == TripProject.trip_id)
        .filter(
            TripProject.project_id == project.id,
            visibility_service._trip_is_visible_condition(user.id),
        )
        .all()
    )
    existing_visible_ids: set[int] = set()
    for tp in visible_existing_rows:
        if tp.trip_id not in valid_trip_ids:
            db.delete(tp)
        else:
            existing_visible_ids.add(tp.trip_id)

    for trip_id in valid_trip_ids - existing_visible_ids:
        db.add(TripProject(trip_id=trip_id, project_id=project.id))


def create_project(db: Session, user: User, data: ProjectCreate) -> Project:
    smart_rules = (
        (data.smart_rules or SmartProjectRules()).model_dump(mode="json")
        if data.is_smart
        else None
    )
    project = Project(
        name=data.name,
        description=data.description,
        visibility=data.visibility,
        map_mode=data.map_mode,
        is_smart=data.is_smart,
        smart_rules=smart_rules,
        creator_id=user.id,
    )
    db.add(project)
    db.flush()

    visibility_service.apply_user_links(db, project, data)

    if not data.is_smart:
        if data.place_ids:
            _sync_project_places(db, user, project, data.place_ids)
        if data.trip_ids:
            _sync_project_trips(db, user, project, data.trip_ids)

    db.commit()
    db.refresh(project)
    notification_service.notify_participants(
        db,
        user,
        notif_type="project_created",
        entity_type="project",
        entity_id=project.id,
        entity_name=project.name,
        participant_ids=[p.id for p in project.participants],
    )
    return project


def update_project(db: Session, user: User, project: Project, data: ProjectUpdate) -> Project:
    if data.name is not None:
        project.name = data.name
    if data.description is not None:
        project.description = data.description
    if data.visibility is not None:
        project.visibility = data.visibility
    if data.map_mode is not None:
        project.map_mode = data.map_mode
    if project.is_smart and data.smart_rules is not None:
        project.smart_rules = data.smart_rules.model_dump(mode="json")

    visibility_service.apply_user_links(db, project, data)

    if not project.is_smart:
        if data.place_ids is not None:
            _sync_project_places(db, user, project, data.place_ids)
        if data.trip_ids is not None:
            _sync_project_trips(db, user, project, data.trip_ids)

    project.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(project)
    notification_service.notify_participants(
        db,
        user,
        notif_type="project_updated",
        entity_type="project",
        entity_id=project.id,
        entity_name=project.name,
        participant_ids=[p.id for p in project.participants],
    )
    return project


def delete_project(db: Session, user: User, project: Project) -> None:
    pin_service.delete_pins_for_entity(db, EntityType.PROJECT, project.id)
    visit_service.delete_visits_for_entity(db, "project", project.id)
    db.delete(project)
    db.commit()


def get_project_progress(
    db: Session,
    user: User,
    project: Project,
    visited_place_ids: set[int] | None = None,
) -> dict:
    """Progress summary. Pass `visited_place_ids` (from
    `get_visited_place_ids_in_project`) to reuse a single computation.

    ``pp.is_unmarked`` deliberately excludes a place from progress even
    when a trip visits it (manual unvisit — see `toggle_place_unmarked`)."""
    if visited_place_ids is None:
        visited_place_ids = get_visited_place_ids_in_project(db, user, project.id)
    return _compute_progress(project, visited_place_ids)


def _compute_progress(project: Project, visited_place_ids: set[int]) -> dict:
    """Shared progress arithmetic, fed by the single- and batched paths."""
    if project.is_smart:
        return {
            "total_places": 0,
            "visited_places": 0,
            "progress_percent": 0.0,
            "is_completed": False,
        }
    total_places = len(project.places)
    visited_places = sum(
        1
        for pp in project.places
        if not pp.is_unmarked and pp.place_id in visited_place_ids
    )
    progress_percent = (visited_places / total_places * 100) if total_places > 0 else 0
    is_completed = total_places > 0 and visited_places == total_places
    return {
        "total_places": total_places,
        "visited_places": visited_places,
        "progress_percent": progress_percent,
        "is_completed": is_completed,
    }


def get_visited_place_ids_in_project(db: Session, user: User, project_id: int) -> set[int]:
    """Place IDs of the project that appear in any visible trip linked to
    the project OR that the user has personally marked (residence / frequent
    visits)."""
    result: set[int] = set()
    if visible_trip_ids := visibility_service.get_visible_trip_ids(db, user):
        visited = db.query(TripPlace.place_id).filter(
            TripPlace.trip_id.in_(visible_trip_ids),
            TripProject.project_id == project_id,
            TripProject.trip_id == TripPlace.trip_id,
        )
        result |= {row[0] for row in visited}

    marked = (
        db.query(ProjectPlace.place_id)
        .join(UserPlace, UserPlace.place_id == ProjectPlace.place_id)
        .filter(
            ProjectPlace.project_id == project_id,
            UserPlace.user_id == user.id,
        )
    )
    result |= {row[0] for row in marked}
    return result


def get_last_visit_dates_in_project(db: Session, user: User, project_id: int) -> "dict[int, date]":
    """Latest trip end_date per project place, across visible trips linked to
    the project. Feeds ProjectPlaceResponse.visited_at (which used to carry
    the date the place was ADDED to the project — a different thing)."""
    if not (visible_trip_ids := visibility_service.get_visible_trip_ids(db, user)):
        return {}
    rows = (
        db.query(TripPlace.place_id, func.max(Trip.end_date))
        .join(Trip, Trip.id == TripPlace.trip_id)
        .filter(
            TripPlace.trip_id.in_(visible_trip_ids),
            TripProject.project_id == project_id,
            TripProject.trip_id == TripPlace.trip_id,
        )
        .group_by(TripPlace.place_id)
        .all()
    )
    return {place_id: last for place_id, last in rows}


def get_progress_by_project(
    db: Session,
    user: User,
    projects: Collection["Project"],
) -> dict[int, dict]:
    """Progress for many projects at once.

    The visible-trip set is resolved once, then one query fetches every
    (project, place) visit pair — the per-project path ran 2 queries plus a
    lazy `project.places` load each, which multiplied fast on the stats page
    and project listings."""
    projects = list(projects)
    visited_map: dict[int, set[int]] = {p.id: set() for p in projects}
    project_ids = [p.id for p in projects]
    if project_ids:
        visible_trip_ids = visibility_service.get_visible_trip_ids(db, user)
        if visible_trip_ids:
            rows = db.query(TripProject.project_id, TripPlace.place_id).filter(
                TripProject.project_id.in_(project_ids),
                TripProject.trip_id == TripPlace.trip_id,
                TripProject.trip_id.in_(visible_trip_ids),
            )
            for project_id, place_id in rows:
                visited_map[project_id].add(place_id)
        marked_rows = (
            db.query(ProjectPlace.project_id, ProjectPlace.place_id)
            .join(UserPlace, UserPlace.place_id == ProjectPlace.place_id)
            .filter(
                ProjectPlace.project_id.in_(project_ids),
                UserPlace.user_id == user.id,
            )
        )
        for project_id, place_id in marked_rows:
            visited_map[project_id].add(place_id)
    return {p.id: _compute_progress(p, visited_map[p.id]) for p in projects}


def add_place_to_project(db: Session, user: User, project: Project, place: Place) -> ProjectPlace:
    existing = (
        db.query(ProjectPlace)
        .filter(ProjectPlace.project_id == project.id, ProjectPlace.place_id == place.id)
        .first()
    )
    if existing:
        return existing

    project_place = ProjectPlace(
        project_id=project.id,
        place_id=place.id,
        added_by_id=user.id,
        added_at=datetime.now(timezone.utc),
    )
    db.add(project_place)
    db.commit()
    db.refresh(project_place)
    return project_place


def remove_place_from_project(db: Session, user: User, project: Project, place_id: int) -> bool:
    project_place = (
        db.query(ProjectPlace)
        .filter(ProjectPlace.project_id == project.id, ProjectPlace.place_id == place_id)
        .first()
    )
    if not project_place:
        return False

    db.delete(project_place)
    db.commit()
    return True


def toggle_place_unmarked(db: Session, user: User, project: Project, place_id: int) -> Optional[ProjectPlace]:
    """Manually unmark/remark a target place as visited (spec: fixing a
    place marked visited by mistake, without deleting the trip)."""
    project_place = (
        db.query(ProjectPlace)
        .filter(ProjectPlace.project_id == project.id, ProjectPlace.place_id == place_id)
        .first()
    )
    if not project_place:
        return None
    project_place.is_unmarked = not project_place.is_unmarked
    project.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(project_place)
    return project_place


def can_user_edit_project(user: User, project: Project) -> bool:
    return visibility_service.can_user_edit_entity(user, project)
