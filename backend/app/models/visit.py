from datetime import datetime, timezone
from sqlalchemy import Column, Date, DateTime, Float, ForeignKey, Index, Integer, String, UniqueConstraint

from app.database import Base


class EntityVisitDaily(Base):
    """Per-user, per-entity daily view counter for places, trips, and projects."""

    __tablename__ = "entity_visit_daily"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    entity_type = Column(String(16), nullable=False)
    entity_id = Column(Integer, nullable=False)
    visit_date = Column(Date, nullable=False)
    visit_count = Column(Integer, nullable=False, default=1)

    __table_args__ = (
        UniqueConstraint("user_id", "entity_type", "entity_id", "visit_date", name="uq_entity_visit_daily"),
        Index("ix_entity_visit_daily_user_type_date", "user_id", "entity_type", "visit_date"),
        Index("ix_entity_visit_daily_entity", "entity_type", "entity_id"),
    )


class EntityVisitScore(Base):
    """Materialised two-tier visit score per (user, entity).

    - recent_score: last 30 days (3 pts/visit), refreshed daily at 06:00 and
      incremented live on each visit.
    - archive_score: 30-89d (2 pts), 90-364d (1 pt), 365-729d (0.1 pt),
      refreshed weekly on Mondays at 06:00.
    - total_score: recent_score + archive_score.
    """

    __tablename__ = "entity_visit_scores"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    entity_type = Column(String(16), nullable=False)
    entity_id = Column(Integer, nullable=False)
    recent_score = Column(Float, nullable=False, default=0.0)
    archive_score = Column(Float, nullable=False, default=0.0)
    total_score = Column(Float, nullable=False, default=0.0)
    updated_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "entity_type", "entity_id", name="uq_entity_visit_score"),
        Index("ix_entity_visit_scores_ranking", "user_id", "entity_type", "total_score"),
        Index("ix_entity_visit_scores_entity", "entity_type", "entity_id"),
    )
