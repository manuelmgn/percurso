from datetime import datetime, date
from typing import Literal, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator

from app.models import UserRole, ThemePreference, TripCreationMode, PlaceType, PlaceRelationKind, EntityType, Visibility, MapMode


class UserBase(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)


class UserCreate(UserBase):
    password: str = Field(..., min_length=8, max_length=128)
    role: UserRole = UserRole.USER


class UserUpdate(BaseModel):
    username: Optional[str] = Field(None, min_length=2, max_length=64)
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None


class UserPasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=128)


class PasswordResetRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)


class UserPreferencesUpdate(BaseModel):
    username: Optional[str] = Field(None, min_length=2, max_length=64)
    timezone: Optional[str] = None
    date_format: Optional[str] = None
    theme: Optional[ThemePreference] = None
    yearly_trip_goal: Optional[int] = Field(None, ge=0, le=1000)
    default_trip_mode: Optional[TripCreationMode] = None


class UserResponse(UserBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    avatar_url: Optional[str] = None
    role: UserRole
    is_active: bool
    timezone: str
    date_format: str
    theme: ThemePreference
    yearly_trip_goal: Optional[int] = None
    default_trip_mode: TripCreationMode = TripCreationMode.MANUAL
    created_at: datetime
    updated_at: datetime


class LoginRequest(BaseModel):
    username: str
    password: str


class MeResponse(BaseModel):
    user: UserResponse
    csrf_token: str


class PublicProfileResponse(BaseModel):
    username: str
    avatar_url: Optional[str] = None
    created_at: datetime
    trip_count: int
    place_count: int


class UserDirectoryItem(BaseModel):
    """Minimal active-user entry exposed to any logged-in user for
    participant and visibility pickers (no admin fields)."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    avatar_url: Optional[str] = None


class SavedCompanionResponse(BaseModel):
    """A non-user companion saved for the current user's autocomplete."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


# --- Place schemas ---

class PlaceBase(BaseModel):
    name: str
    place_type: PlaceType
    hierarchy: Optional[dict] = None
    # Finite values inside the valid geographic ranges: a NaN would be
    # stored and later serialised as invalid JSON, breaking clients.
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lon: float = Field(ge=-180, le=180, allow_inf_nan=False)


class PlaceResponse(PlaceBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    osm_type: str
    osm_id: int
    polygon: Optional[dict] = None
    created_at: datetime
    updated_at: datetime


class PlaceSearchResult(BaseModel):
    osm_type: str
    osm_id: int
    name: str
    place_type: PlaceType
    hierarchy: Optional[dict] = None
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lon: float = Field(ge=-180, le=180, allow_inf_nan=False)
    is_cached: bool = False


class PlaceRelationInput(BaseModel):
    kind: PlaceRelationKind
    year_from: Optional[int] = Field(None, ge=1900, le=2100)
    year_to: Optional[int] = Field(None, ge=1900, le=2100)

    @model_validator(mode="after")
    def validate_year_range(self):
        if self.year_from is not None and self.year_to is not None and self.year_to < self.year_from:
            raise ValueError("O ano final não pode ser anterior ao ano inicial")
        return self


class PlaceRelationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    kind: PlaceRelationKind
    year_from: Optional[int] = None
    year_to: Optional[int] = None
    updated_at: datetime


class PlaceOverviewItem(BaseModel):
    """A place relevant to the current user: visited (in a visible trip),
    marked personally (residence / frequent visits) and/or a target of a
    visible project."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    place_type: PlaceType
    hierarchy: Optional[dict] = None
    lat: float
    lon: float
    visit_count: int  # nº of visible trips that include the place
    last_visited_at: Optional[date] = None  # latest end_date of those trips
    is_project_target: bool
    relation: Optional[PlaceRelationResponse] = None
    updated_at: datetime


# --- Project schemas ---

SmartGroupBy = Literal["places", "country", "region", "province", "municipality"]
SmartScopeLevel = Literal["continent", "country", "region", "province", "municipality"]
SmartPersonMatch = Literal["all", "any"]


class SmartScope(BaseModel):
    level: SmartScopeLevel
    value: str = Field(..., min_length=1, max_length=120)

    @field_validator("value")
    @classmethod
    def strip_value(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("O âmbito geográfico não pode estar vazio")
        return value


class SmartProjectRules(BaseModel):
    group_by: SmartGroupBy = "places"
    user_ids: list[int] = Field(default_factory=list, max_length=50)
    companion_names: list[str] = Field(default_factory=list, max_length=50)
    person_match: SmartPersonMatch = "any"
    year_from: Optional[int] = Field(None, ge=1900, le=2100)
    year_to: Optional[int] = Field(None, ge=1900, le=2100)
    place_types: list[PlaceType] = Field(default_factory=list, max_length=20)
    scopes: list[SmartScope] = Field(default_factory=list, max_length=30)

    @field_validator("user_ids")
    @classmethod
    def dedupe_user_ids(cls, values: list[int]) -> list[int]:
        return list(dict.fromkeys(values))

    @field_validator("companion_names")
    @classmethod
    def clean_companions(cls, values: list[str]) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in values:
            name = raw.strip()
            if not name:
                continue
            key = name.casefold()
            if key not in seen:
                seen.add(key)
                cleaned.append(name[:120])
        return cleaned

    @field_validator("place_types")
    @classmethod
    def dedupe_place_types(cls, values: list[PlaceType]) -> list[PlaceType]:
        return list(dict.fromkeys(values))

    @field_validator("scopes")
    @classmethod
    def dedupe_scopes(cls, values: list[SmartScope]) -> list[SmartScope]:
        cleaned: list[SmartScope] = []
        seen: set[tuple[str, str]] = set()
        for scope in values:
            key = (scope.level, scope.value.casefold())
            if key not in seen:
                seen.add(key)
                cleaned.append(scope)
        return cleaned

    @model_validator(mode="after")
    def validate_year_range(self) -> "SmartProjectRules":
        if self.year_from is not None and self.year_to is not None and self.year_from > self.year_to:
            raise ValueError("O ano de início não pode ser posterior ao ano de fim")
        return self


class SmartPlaceRelationSummary(BaseModel):
    kind: PlaceRelationKind
    year_from: Optional[int] = None
    year_to: Optional[int] = None


class SmartProjectItem(BaseModel):
    key: str
    name: str
    place_id: Optional[int] = None
    place_type: PlaceType
    hierarchy: Optional[dict] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    polygon: Optional[dict] = None
    trip_count: int
    last_visited_at: Optional[date] = None
    trips: list["TripListResponse"] = Field(default_factory=list)
    relation: Optional[SmartPlaceRelationSummary] = None


class SmartProjectSummary(BaseModel):
    item_count: int
    trip_count: int
    min_year: Optional[int] = None
    max_year: Optional[int] = None
    items: list[SmartProjectItem] = Field(default_factory=list)


class SmartFilterOptionsResponse(BaseModel):
    continents: list[str]
    countries: list[str]
    regions: list[str]
    provinces: list[str]
    municipalities: list[str]


class ProjectBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    visibility: Visibility = Visibility.ALL
    map_mode: MapMode = MapMode.AUTO


class ProjectCreate(ProjectBase):
    is_smart: bool = False
    smart_rules: Optional[SmartProjectRules] = None
    participant_ids: list[int] = Field(default_factory=list)
    visible_user_ids: list[int] = Field(default_factory=list)
    place_ids: list[int] = Field(default_factory=list)
    trip_ids: list[int] = Field(default_factory=list)


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    visibility: Optional[Visibility] = None
    map_mode: Optional[MapMode] = None
    smart_rules: Optional[SmartProjectRules] = None
    participant_ids: Optional[list[int]] = None
    visible_user_ids: Optional[list[int]] = None
    place_ids: Optional[list[int]] = None
    trip_ids: Optional[list[int]] = None


class ProjectPlaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    place_id: int
    place_name: str
    place_type: PlaceType
    place_hierarchy: Optional[dict] = None
    place_lat: float
    place_lon: float
    place_polygon: Optional[dict] = None
    is_visited: bool
    is_unmarked: bool = False
    # Latest end_date of the visible trips that visited the place (None when
    # not visited).
    visited_at: Optional[date] = None


class ProjectResponse(ProjectBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    is_smart: bool = False
    smart_rules: Optional[SmartProjectRules] = None
    smart_data: Optional[SmartProjectSummary] = None
    creator_id: int
    creator_username: str
    participants: list[UserResponse] = Field(default_factory=list)
    visible_users: list[UserResponse] = Field(default_factory=list)
    places: list[ProjectPlaceResponse] = Field(default_factory=list)
    trips: list["TripListResponse"] = Field(default_factory=list)
    total_places: int = 0
    visited_places: int = 0
    progress_percent: float = 0.0
    is_completed: bool = False
    created_at: datetime
    updated_at: datetime


class ProjectListResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str] = None
    visibility: Visibility
    is_smart: bool = False
    smart_rules: Optional[SmartProjectRules] = None
    creator_username: str
    total_places: int
    visited_places: int
    progress_percent: float
    is_completed: bool
    created_at: datetime
    updated_at: datetime


MAX_BULK_IMPORT_LINES = 500


class BulkImportLine(BaseModel):
    line: str
    status: str  # resolved, ambiguous, not_found
    candidates: list[PlaceSearchResult] = Field(default_factory=list)
    selected: Optional[PlaceSearchResult] = None


class BulkImportRequest(BaseModel):
    lines: list[str] = Field(..., min_length=1, max_length=MAX_BULK_IMPORT_LINES)
    # Optional type hint: when set, the user asserts every line is a place of
    # this type and resolution only considers candidates of that type.
    place_type: Optional[PlaceType] = None


class BulkImportResponse(BaseModel):
    lines: list[BulkImportLine]


# --- Trip schemas ---

ExternalLinkType = Literal["google_photos", "immich", "link"]


class ExternalLinkInput(BaseModel):
    url: str = Field(min_length=1, max_length=2048)

    @field_validator("url")
    @classmethod
    def url_must_be_http(cls, value: str) -> str:
        value = value.strip()
        parsed = urlparse(value)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("URL inválida")
        return value


class ExternalLink(ExternalLinkInput):
    type: ExternalLinkType


class TripStopInput(BaseModel):
    """One itinerary stop: a place plus the optional days it was visited
    (each inside the trip's date range). List order = itinerary order."""
    place_id: int
    visit_dates: list[date] = Field(default_factory=list, max_length=366)


class TripBase(BaseModel):
    title: Optional[str] = Field(None, max_length=255)
    start_date: date
    end_date: Optional[date] = None
    notes: Optional[str] = None
    visibility: Visibility = Visibility.ALL
    companions_text: Optional[str] = Field(None, max_length=512)
    external_links: list[ExternalLinkInput] = Field(default_factory=list, max_length=3)


class TripCreate(TripBase):
    place_ids: list[int] = Field(default_factory=list)
    # Ordered stops with visit days; takes precedence over place_ids.
    stops: Optional[list[TripStopInput]] = Field(default=None, max_length=500)
    project_ids: list[int] = Field(default_factory=list)
    participant_ids: list[int] = Field(default_factory=list)
    visible_user_ids: list[int] = Field(default_factory=list)
    # Optional Immich album UUID linked at creation time, and optional chosen
    # cover asset UUID inside that album.
    immich_album_id: Optional[str] = Field(None, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")
    cover_immich_asset_id: Optional[str] = Field(None, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")

    @model_validator(mode="after")
    def check_date_range(self):
        if self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("A data de fim não pode ser anterior à data de início")
        return self


class TripUpdate(BaseModel):
    title: Optional[str] = Field(None, max_length=255)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    notes: Optional[str] = None
    visibility: Optional[Visibility] = None
    companions_text: Optional[str] = Field(None, max_length=512)
    # Replace the full list (1-3 links) or clear it with an empty list.
    external_links: Optional[list[ExternalLinkInput]] = Field(default=None, max_length=3)
    place_ids: Optional[list[int]] = None
    # Ordered stops with visit days; takes precedence over place_ids.
    stops: Optional[list[TripStopInput]] = Field(default=None, max_length=500)
    project_ids: Optional[list[int]] = None
    participant_ids: Optional[list[int]] = None
    visible_user_ids: Optional[list[int]] = None
    # Cover photo: set to a photo id of this trip or an Immich asset UUID;
    # clear either with clear_cover.
    cover_photo_id: Optional[int] = None
    cover_immich_asset_id: Optional[str] = Field(None, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")
    clear_cover: bool = False
    # Linked Immich album UUID, or clear with clear_immich_album.
    immich_album_id: Optional[str] = Field(None, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")
    clear_immich_album: bool = False

    @model_validator(mode="after")
    def check_date_range(self):
        if self.start_date is not None and self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("A data de fim não pode ser anterior à data de início")
        return self


class TripPlaceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    place_id: int
    place_name: str
    place_type: PlaceType
    place_hierarchy: Optional[dict] = None
    place_lat: float
    place_lon: float
    position: Optional[int] = None
    visit_dates: list[date] = Field(default_factory=list)


class TripResponse(TripBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    creator_id: int
    creator_username: str
    participants: list[UserResponse] = Field(default_factory=list)
    visible_users: list[UserResponse] = Field(default_factory=list)
    places: list[TripPlaceResponse] = Field(default_factory=list)
    projects: list[ProjectListResponse] = Field(default_factory=list)
    cover_photo_id: Optional[int] = None
    cover_immich_asset_id: Optional[str] = None
    cover_photo_url: Optional[str] = None
    immich_album_id: Optional[str] = None
    external_links: list[ExternalLink] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class TripProjectRef(BaseModel):
    id: int
    name: str


class TripAvatarRef(BaseModel):
    username: str
    avatar_url: Optional[str] = None


class TripListResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: Optional[str] = None
    start_date: date
    end_date: date
    visibility: Visibility
    creator_username: str
    creator_avatar_url: Optional[str] = None
    participants: list[TripAvatarRef] = Field(default_factory=list)
    place_count: int
    project_count: int
    projects: list[TripProjectRef] = Field(default_factory=list)
    cover_photo_url: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class TripDeleteWarning(BaseModel):
    affected_projects: list[ProjectListResponse] = Field(default_factory=list)


class PlaceDetailResponse(PlaceResponse):
    """Place card plus its context for the current user: visible trips that
    visited it and visible projects that target it."""
    relation: Optional[PlaceRelationResponse] = None
    trips: list[TripListResponse] = Field(default_factory=list)
    projects: list[ProjectListResponse] = Field(default_factory=list)


# Resolve the forward reference used by ProjectResponse.trips
ProjectResponse.model_rebuild()


# --- Activity schemas ---

class ActivityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    user_username: str
    action: str
    entity_type: str
    entity_id: int
    entity_name: str
    created_at: datetime


# --- Image schemas ---

class ImageUploadResponse(BaseModel):
    url: str
    width: int
    height: int


# --- Photo schemas ---

class PhotoResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    trip_id: int
    url: str
    width: int
    height: int
    caption: Optional[str] = None
    position: Optional[int] = None
    taken_at: Optional[datetime] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    uploader_id: int
    uploader_username: str
    created_at: datetime


class PhotoCaptionUpdate(BaseModel):
    caption: Optional[str] = Field(None, max_length=512)


class PhotoOrderUpdate(BaseModel):
    """Full desired gallery order: every photo id of the trip, in order."""

    photo_ids: list[int] = Field(..., min_length=0)


class ProjectPhotoItem(BaseModel):
    """Unified photo entry for a project's album (app-uploaded or Immich)."""

    id: str
    source: Literal["local", "immich"]
    trip_id: int
    trip_title: Optional[str] = None
    thumbnail_url: str
    url: str
    caption: Optional[str] = None
    taken_at: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    width: Optional[int] = None
    height: Optional[int] = None


# --- Search schemas ---

class SearchResult(BaseModel):
    trips: list[TripListResponse] = Field(default_factory=list)
    projects: list[ProjectListResponse] = Field(default_factory=list)
    places: list[PlaceResponse] = Field(default_factory=list)


# --- Stats schemas ---

class StatsSummary(BaseModel):
    trip_count: int
    place_count: int
    active_projects: int
    completed_projects: int
    companion_count: int


class ProjectStat(BaseModel):
    project_id: int
    project_name: str
    progress_percent: float
    visited_places: int
    total_places: int


class PlaceRanking(BaseModel):
    place_id: int
    place_name: str
    place_type: PlaceType
    visit_count: int


class RegionStat(BaseModel):
    region: str
    count: int


class PlaceTypeStat(BaseModel):
    place_type: PlaceType
    count: int


class StatsResponse(BaseModel):
    summary: StatsSummary
    project_stats: list[ProjectStat]
    region_stats: list[RegionStat]
    place_type_stats: list[PlaceTypeStat]
    most_visited: list[PlaceRanking]


# --- Milestone schemas ---

class MilestoneInfo(BaseModel):
    key: str
    kind: str  # project_progress (only completed projects are celebrated)
    project_id: Optional[int] = None
    project_name: Optional[str] = None
    percent: Optional[int] = None
    count: Optional[int] = None


class MilestoneCheckResponse(BaseModel):
    new_milestones: list[MilestoneInfo] = Field(default_factory=list)


# --- Pin schemas ---

class PinCreate(BaseModel):
    entity_type: EntityType
    entity_id: int


class PinResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    entity_type: EntityType
    entity_id: int
    created_at: datetime


# --- Notification schemas ---

class NotificationResponse(BaseModel):
    id: int
    actor_username: str
    type: str
    entity_type: str
    entity_id: int
    entity_name: str
    is_read: bool
    created_at: datetime


class NotificationListResponse(BaseModel):
    notifications: list[NotificationResponse]
    unread_count: int


class MarkNotificationsReadRequest(BaseModel):
    # None means "mark all as read".
    ids: list[int] | None = None


class UnreadCountResponse(BaseModel):
    unread_count: int


# --- Web Push schemas ---

class VapidPublicKeyResponse(BaseModel):
    public_key: str


class PushSubscribeRequest(BaseModel):
    endpoint: str
    keys: dict


class PushUnsubscribeRequest(BaseModel):
    endpoint: str
