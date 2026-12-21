"""Per-user entity visit tracking and two-tier time-decayed scoring.

Buckets (by age in days relative to ref_date):
- Recent (recalculated daily at 06:00 + updated live on each visit):
  - 0..29 days  -> 3.0 pts / visit
- Archive (recalculated weekly on Mondays at 06:00):
  - 30..89 days  -> 2.0 pts / visit  (60-day window)
  - 90..364 days -> 1.0 pt  / visit  (~8-month window up to 12 months)
  - 365..729 days -> 0.1 pts / visit (previous year)
  - >= 730 days  -> pruned during the weekly archive pass
"""
import asyncio
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import db_session
from app.models.visit import EntityVisitDaily, EntityVisitScore

logger = logging.getLogger(__name__)

WEIGHT_30D = 3.0
WEIGHT_90D = 2.0
WEIGHT_12M = 1.0
WEIGHT_PREV_YEAR = 0.1

RECENT_DAYS = 30
MEDIUM_DAYS = 90
YEAR_DAYS = 365
MAX_ARCHIVE_DAYS = 730

SCHEDULER_HOUR = 6
WEEKLY_RECALC_WEEKDAY = 0  # Monday


def record_visit(
    db: Session,
    user_id: int,
    entity_type: str,
    entity_id: int,
    *,
    visit_date: Optional[date] = None,
) -> None:
    """Record one view of an entity by a user and bump its live recent score."""
    today = visit_date or date.today()
    now = datetime.now(timezone.utc)

    # 1. Upsert daily counter (savepoint guards against concurrent first views).
    daily = (
        db.query(EntityVisitDaily)
        .filter(
            EntityVisitDaily.user_id == user_id,
            EntityVisitDaily.entity_type == entity_type,
            EntityVisitDaily.entity_id == entity_id,
            EntityVisitDaily.visit_date == today,
        )
        .first()
    )
    if daily:
        daily.visit_count += 1
    else:
        try:
            with db.begin_nested():
                db.add(
                    EntityVisitDaily(
                        user_id=user_id,
                        entity_type=entity_type,
                        entity_id=entity_id,
                        visit_date=today,
                        visit_count=1,
                    )
                )
        except IntegrityError:
            daily = (
                db.query(EntityVisitDaily)
                .filter(
                    EntityVisitDaily.user_id == user_id,
                    EntityVisitDaily.entity_type == entity_type,
                    EntityVisitDaily.entity_id == entity_id,
                    EntityVisitDaily.visit_date == today,
                )
                .first()
            )
            if daily:
                daily.visit_count += 1

    # 2. Bump live recent_score so the visit appears in Featured immediately.
    score_row = (
        db.query(EntityVisitScore)
        .filter(
            EntityVisitScore.user_id == user_id,
            EntityVisitScore.entity_type == entity_type,
            EntityVisitScore.entity_id == entity_id,
        )
        .first()
    )
    if score_row:
        score_row.recent_score = round(score_row.recent_score + WEIGHT_30D, 4)
        score_row.total_score = round(score_row.recent_score + score_row.archive_score, 4)
        score_row.updated_at = now
    else:
        try:
            with db.begin_nested():
                db.add(
                    EntityVisitScore(
                        user_id=user_id,
                        entity_type=entity_type,
                        entity_id=entity_id,
                        recent_score=WEIGHT_30D,
                        archive_score=0.0,
                        total_score=WEIGHT_30D,
                        updated_at=now,
                    )
                )
        except IntegrityError:
            score_row = (
                db.query(EntityVisitScore)
                .filter(
                    EntityVisitScore.user_id == user_id,
                    EntityVisitScore.entity_type == entity_type,
                    EntityVisitScore.entity_id == entity_id,
                )
                .first()
            )
            if score_row:
                score_row.recent_score = round(score_row.recent_score + WEIGHT_30D, 4)
                score_row.total_score = round(score_row.recent_score + score_row.archive_score, 4)
                score_row.updated_at = now

    db.commit()


def recalculate_recent_scores(db: Session, ref_date: Optional[date] = None) -> None:
    """Recalculate recent_score (last 30 days, 3 pts/visit) for all users."""
    today = ref_date or date.today()
    cutoff_30 = today - timedelta(days=RECENT_DAYS)
    now = datetime.now(timezone.utc)

    rows = (
        db.query(
            EntityVisitDaily.user_id,
            EntityVisitDaily.entity_type,
            EntityVisitDaily.entity_id,
            func.sum(EntityVisitDaily.visit_count),
        )
        .filter(
            EntityVisitDaily.visit_date > cutoff_30,
            EntityVisitDaily.visit_date <= today,
        )
        .group_by(
            EntityVisitDaily.user_id,
            EntityVisitDaily.entity_type,
            EntityVisitDaily.entity_id,
        )
        .all()
    )
    recent_map: dict[tuple[int, str, int], float] = {
        (uid, etype, eid): round(float(total) * WEIGHT_30D, 4)
        for uid, etype, eid, total in rows
    }

    existing_rows = db.query(EntityVisitScore).all()
    seen_keys: set[tuple[int, str, int]] = set()
    for row in existing_rows:
        key = (row.user_id, row.entity_type, row.entity_id)
        seen_keys.add(key)
        new_recent = recent_map.get(key, 0.0)
        new_total = round(new_recent + row.archive_score, 4)
        if new_total <= 0:
            db.delete(row)
        else:
            row.recent_score = new_recent
            row.total_score = new_total
            row.updated_at = now

    for key, recent_val in recent_map.items():
        if key in seen_keys or recent_val <= 0:
            continue
        uid, etype, eid = key
        db.add(
            EntityVisitScore(
                user_id=uid,
                entity_type=etype,
                entity_id=eid,
                recent_score=recent_val,
                archive_score=0.0,
                total_score=recent_val,
                updated_at=now,
            )
        )

    db.commit()


def recalculate_archive_scores(db: Session, ref_date: Optional[date] = None) -> None:
    """Recalculate archive_score (30-89d: 2pt, 90-364d: 1pt, 365-729d: 0.1pt)
    and prune daily rows older than 730 days."""
    today = ref_date or date.today()
    cutoff_30 = today - timedelta(days=RECENT_DAYS)
    cutoff_90 = today - timedelta(days=MEDIUM_DAYS)
    cutoff_365 = today - timedelta(days=YEAR_DAYS)
    cutoff_730 = today - timedelta(days=MAX_ARCHIVE_DAYS)
    now = datetime.now(timezone.utc)

    # Prune expired daily rows first so the archive table stays bounded.
    db.query(EntityVisitDaily).filter(
        EntityVisitDaily.visit_date <= cutoff_730
    ).delete(synchronize_session=False)

    daily_rows = (
        db.query(
            EntityVisitDaily.user_id,
            EntityVisitDaily.entity_type,
            EntityVisitDaily.entity_id,
            EntityVisitDaily.visit_date,
            EntityVisitDaily.visit_count,
        )
        .filter(
            EntityVisitDaily.visit_date <= cutoff_30,
            EntityVisitDaily.visit_date > cutoff_730,
        )
        .all()
    )

    archive_map: dict[tuple[int, str, int], float] = {}
    for uid, etype, eid, vdate, vcount in daily_rows:
        if vdate > cutoff_90:
            weight = WEIGHT_90D
        elif vdate > cutoff_365:
            weight = WEIGHT_12M
        else:
            weight = WEIGHT_PREV_YEAR
        key = (uid, etype, eid)
        archive_map[key] = archive_map.get(key, 0.0) + float(vcount) * weight

    archive_map = {k: round(v, 4) for k, v in archive_map.items()}

    existing_rows = db.query(EntityVisitScore).all()
    seen_keys: set[tuple[int, str, int]] = set()
    for row in existing_rows:
        key = (row.user_id, row.entity_type, row.entity_id)
        seen_keys.add(key)
        new_archive = archive_map.get(key, 0.0)
        new_total = round(row.recent_score + new_archive, 4)
        if new_total <= 0:
            db.delete(row)
        else:
            row.archive_score = new_archive
            row.total_score = new_total
            row.updated_at = now

    for key, archive_val in archive_map.items():
        if key in seen_keys or archive_val <= 0:
            continue
        uid, etype, eid = key
        db.add(
            EntityVisitScore(
                user_id=uid,
                entity_type=etype,
                entity_id=eid,
                recent_score=0.0,
                archive_score=archive_val,
                total_score=archive_val,
                updated_at=now,
            )
        )

    db.commit()


def get_featured_entity_ids(
    db: Session,
    user_id: int,
    entity_type: str,
    limit: int = 24,
) -> list[int]:
    """Return top-ranked entity IDs for a user and entity type."""
    rows = (
        db.query(EntityVisitScore.entity_id)
        .filter(
            EntityVisitScore.user_id == user_id,
            EntityVisitScore.entity_type == entity_type,
            EntityVisitScore.total_score > 0,
        )
        .order_by(EntityVisitScore.total_score.desc(), EntityVisitScore.updated_at.desc())
        .limit(limit)
        .all()
    )
    return [row[0] for row in rows]


def delete_visits_for_entity(db: Session, entity_type: str, entity_id: int) -> None:
    """Remove all visit history and scores for a deleted entity."""
    db.query(EntityVisitDaily).filter(
        EntityVisitDaily.entity_type == entity_type,
        EntityVisitDaily.entity_id == entity_id,
    ).delete(synchronize_session=False)
    db.query(EntityVisitScore).filter(
        EntityVisitScore.entity_type == entity_type,
        EntityVisitScore.entity_id == entity_id,
    ).delete(synchronize_session=False)


def delete_visits_for_entities(db: Session, entity_type: str, entity_ids: list[int]) -> None:
    """Remove visit history and scores for a batch of deleted entities."""
    if not entity_ids:
        return
    db.query(EntityVisitDaily).filter(
        EntityVisitDaily.entity_type == entity_type,
        EntityVisitDaily.entity_id.in_(entity_ids),
    ).delete(synchronize_session=False)
    db.query(EntityVisitScore).filter(
        EntityVisitScore.entity_type == entity_type,
        EntityVisitScore.entity_id.in_(entity_ids),
    ).delete(synchronize_session=False)


def delete_visits_for_user(db: Session, user_id: int) -> None:
    """Remove all visit history and scores owned by a user."""
    db.query(EntityVisitDaily).filter(EntityVisitDaily.user_id == user_id).delete(synchronize_session=False)
    db.query(EntityVisitScore).filter(EntityVisitScore.user_id == user_id).delete(synchronize_session=False)


def _seconds_until_next_run(now: Optional[datetime] = None) -> float:
    """Seconds until the next 06:00 local time."""
    current = now or datetime.now()
    target = current.replace(hour=SCHEDULER_HOUR, minute=0, second=0, microsecond=0)
    if target <= current:
        target += timedelta(days=1)
    return max(1.0, (target - current).total_seconds())


async def run_visit_score_scheduler() -> None:
    """Background loop: refresh recent_score daily at 06:00, and archive_score
    weekly on Mondays at 06:00."""
    while True:
        wait_seconds = _seconds_until_next_run()
        await asyncio.sleep(wait_seconds)
        now = datetime.now()
        try:
            with db_session() as db:
                recalculate_recent_scores(db, ref_date=now.date())
                if now.weekday() == WEEKLY_RECALC_WEEKDAY:
                    recalculate_archive_scores(db, ref_date=now.date())
        except Exception:
            logger.exception("Failed to recalculate visit scores")
