export type UserRole = 'admin' | 'user'
export type ThemePreference = 'light' | 'dark' | 'system'
export type TripCreationMode = 'manual' | 'immich'
export type Visibility = 'all' | 'specific' | 'private'
export type MapMode = 'points' | 'polygons' | 'auto'

// Canonical, closed taxonomy of place types (pt-PT labels, mirrors the
// backend PlaceType enum). Import PLACE_TYPES wherever the full list is
// needed instead of re-declaring it.
export const PLACE_TYPES = [
  'edifício/monumento',
  'rua/praça',
  'aldeia/lugar',
  'freguesia',
  'vila/cidade',
  'concelho/município',
  'comarca',
  'província',
  'região/comunidade',
  'país',
  'continente',
  'outro',
] as const
export type PlaceType = (typeof PLACE_TYPES)[number]

// Types considered "large" — polygon-friendly by default in map mode logic.
export const BIG_PLACE_TYPES: PlaceType[] = ['país', 'região/comunidade', 'província', 'concelho/município', 'comarca']

/**
 * Effective point/polygon decision for a place collection: 'polygons' only
 * when the mode asks for it and every place shares one "big" type; 'auto'
 * resolves by the single type (used by both the project detail map and the
 * editor toggle — this logic used to live copy-pasted in both).
 */
export function isPolygonMode(mapMode: MapMode, placeTypes: PlaceType[]): boolean {
  const distinct = new Set(placeTypes)
  if (mapMode === 'polygons') return distinct.size <= 1
  if (mapMode !== 'auto') return false
  const onlyType = distinct.size === 1 ? placeTypes[0] : undefined
  return Boolean(onlyType && BIG_PLACE_TYPES.includes(onlyType))
}

export interface User {
  id: number
  username: string
  avatar_url: string | null
  role: UserRole
  is_active: boolean
  timezone: string
  date_format: string
  theme: ThemePreference
  yearly_trip_goal: number | null
  default_trip_mode: TripCreationMode
  created_at: string
  updated_at: string
}

export interface UserDirectoryItem {
  id: number
  username: string
  avatar_url: string | null
}

export interface SavedCompanion {
  id: number
  name: string
}

export interface MeResponse {
  user: User
  csrf_token: string
}

export interface PublicUserProfile {
  username: string
  avatar_url: string | null
  created_at: string
  trip_count: number
  place_count: number
}

export interface LoginRequest {
  username: string
  password: string
}

export interface UserCreate {
  username: string
  password: string
  role?: UserRole
}

export interface UserUpdate {
  username?: string
  role?: UserRole
  is_active?: boolean
}

export interface UserPasswordChange {
  current_password: string
  new_password: string
}

export interface UserPreferencesUpdate {
  username?: string
  timezone?: string
  date_format?: string
  theme?: ThemePreference
  yearly_trip_goal?: number
  default_trip_mode?: TripCreationMode
}

// Place types
export interface Place {
  id: number
  osm_type: string
  osm_id: number
  name: string
  place_type: PlaceType
  hierarchy: Record<string, string> | null
  lat: number
  lon: number
  polygon: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

export interface PlaceSearchResult {
  osm_type: string
  osm_id: number
  name: string
  place_type: PlaceType
  hierarchy: Record<string, string> | null
  lat: number
  lon: number
  is_cached: boolean
}

// Per-user personal mark on a place (residence or frequent visits) with an
// optional approximate year or year range.
export type PlaceRelationKind = 'frequent' | 'residence'

export interface PlaceRelation {
  kind: PlaceRelationKind
  year_from: number | null
  year_to: number | null
  updated_at: string
}

export interface PlaceRelationInput {
  kind: PlaceRelationKind
  year_from?: number | null
  year_to?: number | null
}

// A place relevant to the current user: visited, marked personally, and/or a project target.
export interface PlaceOverviewItem {
  id: number
  name: string
  place_type: PlaceType
  hierarchy: Record<string, string> | null
  lat: number
  lon: number
  visit_count: number
  last_visited_at: string | null
  is_project_target: boolean
  relation: PlaceRelation | null
  updated_at: string
}

// Place card with its personal mark, visible trips and projects.
export interface PlaceDetail extends Place {
  relation: PlaceRelation | null
  trips: TripListItem[]
  projects: ProjectListItem[]
}

// Smart project types
export type SmartGroupBy = 'places' | 'country' | 'region' | 'province' | 'municipality'
export type SmartScopeLevel = 'continent' | 'country' | 'region' | 'province' | 'municipality'
export type SmartPersonMatch = 'all' | 'any'

export interface SmartScope {
  level: SmartScopeLevel
  value: string
}

export interface SmartProjectRules {
  group_by: SmartGroupBy
  user_ids: number[]
  companion_names: string[]
  person_match: SmartPersonMatch
  year_from: number | null
  year_to: number | null
  place_types: PlaceType[]
  scopes: SmartScope[]
}

export interface SmartPlaceRelationSummary {
  kind: PlaceRelationKind
  year_from: number | null
  year_to: number | null
}

export interface SmartProjectItem {
  key: string
  name: string
  place_id: number | null
  place_type: PlaceType
  hierarchy: Record<string, string> | null
  lat: number | null
  lon: number | null
  polygon: Record<string, unknown> | null
  trip_count: number
  last_visited_at: string | null
  trips: TripListItem[]
  relation: SmartPlaceRelationSummary | null
}

export interface SmartProjectSummary {
  item_count: number
  trip_count: number
  min_year: number | null
  max_year: number | null
  items: SmartProjectItem[]
}

export interface SmartFilterOptions {
  continents: string[]
  countries: string[]
  regions: string[]
  provinces: string[]
  municipalities: string[]
}

// Project types
export interface ProjectPlace {
  id: number
  place_id: number
  place_name: string
  place_type: PlaceType
  place_hierarchy: Record<string, string> | null
  place_lat: number
  place_lon: number
  place_polygon: Record<string, unknown> | null
  is_visited: boolean
  is_unmarked: boolean
  visited_at: string | null
}

export interface Project {
  id: number
  name: string
  description: string | null
  visibility: Visibility
  map_mode: MapMode
  is_smart: boolean
  smart_rules: SmartProjectRules | null
  smart_data: SmartProjectSummary | null
  creator_id: number
  creator_username: string
  participants: User[]
  visible_users: User[]
  places: ProjectPlace[]
  trips: TripListItem[]
  total_places: number
  visited_places: number
  progress_percent: number
  is_completed: boolean
  created_at: string
  updated_at: string
}

export interface ProjectListItem {
  id: number
  name: string
  description: string | null
  visibility: Visibility
  is_smart: boolean
  smart_rules: SmartProjectRules | null
  creator_username: string
  total_places: number
  visited_places: number
  progress_percent: number
  is_completed: boolean
  created_at: string
  updated_at: string
}

export interface ProjectCreate {
  name: string
  description?: string
  visibility?: Visibility
  map_mode?: MapMode
  is_smart?: boolean
  smart_rules?: SmartProjectRules
  participant_ids?: number[]
  visible_user_ids?: number[]
  place_ids?: number[]
  trip_ids?: number[]
}

export interface ProjectUpdate {
  name?: string
  description?: string
  visibility?: Visibility
  map_mode?: MapMode
  smart_rules?: SmartProjectRules
  participant_ids?: number[]
  visible_user_ids?: number[]
  place_ids?: number[]
  trip_ids?: number[]
}

export interface BulkImportLine {
  line: string
  status: 'resolved' | 'ambiguous' | 'not_found'
  candidates: PlaceSearchResult[]
  selected: PlaceSearchResult | null
}

export interface BulkImportResponse {
  lines: BulkImportLine[]
}

// Trip types
export interface TripPlace {
  id: number
  place_id: number
  place_name: string
  place_type: PlaceType
  place_hierarchy: Record<string, string> | null
  place_lat: number
  place_lon: number
  /** Itinerary order (0-based). */
  position: number | null
  /** Days the place was visited (ISO dates, sorted); empty = not recorded. */
  visit_dates: string[]
}

/** Ordered itinerary stop sent on create/update (replaces place_ids). */
export interface TripStopInput {
  place_id: number
  visit_dates?: string[]
}

// An external link attached to a trip (album on Google Photos / Immich or a
// generic URL). The type is detected server-side when the trip is saved.
export interface ExternalLink {
  url: string
  type: 'google_photos' | 'immich' | 'link'
}

export interface Trip {
  id: number
  title: string | null
  start_date: string
  end_date: string
  notes: string | null
  visibility: Visibility
  companions_text: string | null
  external_links: ExternalLink[]
  creator_id: number
  creator_username: string
  participants: User[]
  visible_users: User[]
  places: TripPlace[]
  projects: ProjectListItem[]
  cover_photo_id: number | null
  cover_immich_asset_id: string | null
  cover_photo_url: string | null
  immich_album_id: string | null
  created_at: string
  updated_at: string
}

export interface TripListItem {
  id: number
  title: string | null
  start_date: string
  end_date: string
  visibility: Visibility
  creator_username: string
  creator_avatar_url: string | null
  participants: { username: string; avatar_url: string | null }[]
  place_count: number
  project_count: number
  projects: { id: number; name: string }[]
  cover_photo_url: string | null
  created_at: string
  updated_at: string
}

export interface TripCreate {
  title?: string
  start_date: string
  end_date?: string
  notes?: string
  visibility?: Visibility
  companions_text?: string
  external_links?: { url: string }[]
  place_ids?: number[]
  stops?: TripStopInput[]
  project_ids?: number[]
  participant_ids?: number[]
  visible_user_ids?: number[]
  immich_album_id?: string
  cover_immich_asset_id?: string
}

export interface TripUpdate {
  title?: string
  start_date?: string
  end_date?: string
  notes?: string
  visibility?: Visibility
  companions_text?: string
  /** Replaces the full list (1-3 links); send an empty list to clear. */
  external_links?: { url: string }[]
  place_ids?: number[]
  stops?: TripStopInput[]
  project_ids?: number[]
  participant_ids?: number[]
  visible_user_ids?: number[]
  /** Photo id of this trip or Immich asset UUID to use as cover; send clear_cover to unset. */
  cover_photo_id?: number
  cover_immich_asset_id?: string
  clear_cover?: boolean
  /** Immich album UUID to link to this trip; send clear_immich_album to unset. */
  immich_album_id?: string
  clear_immich_album?: boolean
}

export interface ImmichStatus {
  enabled: boolean
  server_configured: boolean
  has_api_key: boolean
  public_url: string | null
}

export interface ImmichAlbumSummary {
  id: string
  name: string
  description?: string | null
  asset_count: number
  start_date: string | null
  end_date: string | null
  thumbnail_asset_id: string | null
  thumbnail_url: string | null
  linked_trip_id?: number | null
  linked_trip_title?: string | null
}

export interface ImmichPreviewAsset {
  id: string
  thumbnail_url: string
  preview_url: string
  taken_at: string | null
}

export interface ImmichPlaceSuggestion {
  name: string
  state: string | null
  country: string | null
  query: string
  lat: number | null
  lon: number | null
  photo_count: number
  visit_dates: string[]
  matched_place_id: number | null
  matched_place_name: string | null
  matched_place_type: PlaceType | null
  matched_place_hierarchy: Record<string, string> | null
}

export interface ImmichAlbumPreview {
  id: string
  name: string
  description?: string | null
  asset_count: number
  start_date: string | null
  end_date: string | null
  thumbnail_asset_id: string | null
  preview_assets: ImmichPreviewAsset[]
  suggested_places: ImmichPlaceSuggestion[]
  suggested_people: string[]
}

export interface ImmichAsset {
  id: string
  thumbnail_url: string
  preview_url: string
  caption: string | null
  taken_at: string | null
  lat: number | null
  lon: number | null
  width: number | null
  height: number | null
  filename: string | null
}

export interface ImmichAlbumDetail {
  id: string
  name: string
  description?: string | null
  asset_count: number
  thumbnail_asset_id: string | null
  external_url: string | null
  assets: ImmichAsset[]
}

export interface TripDeleteWarning {
  affected_projects: ProjectListItem[]
}

// Photo types — a trip's photo gallery. Files live on disk; the API returns
// the public URL plus dimensions for layout.
export interface Photo {
  id: number
  trip_id: number
  url: string
  width: number
  height: number
  caption: string | null
  position: number | null
  /** EXIF capture time (ISO 8601, UTC) and GPS coords, when present. */
  taken_at: string | null
  lat: number | null
  lon: number | null
  uploader_id: number
  uploader_username: string
  created_at: string
}

export interface PhotoCaptionUpdate {
  caption?: string
}

export interface ProjectPhotoItem {
  id: string
  source: 'local' | 'immich'
  trip_id: number
  trip_title: string | null
  thumbnail_url: string
  url: string
  caption: string | null
  taken_at: string | null
  lat: number | null
  lon: number | null
  width: number | null
  height: number | null
}

// Activity types
export type ActivityAction = 'created' | 'updated' | 'deleted'
export type ActivityEntityType = 'trip' | 'project' | 'place' | 'user'

export interface ActivityItem {
  id: number
  user_id: number
  user_username: string
  action: ActivityAction
  entity_type: ActivityEntityType
  entity_id: number
  entity_name: string
  created_at: string
}

// Image types
export interface ImageUploadResponse {
  url: string
  width: number
  height: number
}

// Search types
export interface SearchResult {
  trips: TripListItem[]
  projects: ProjectListItem[]
  places: Place[]
}

// Pin types — pinned trips/projects shown first on the dashboard
export type PinEntityType = 'trip' | 'project'

export interface Pin {
  entity_type: PinEntityType
  entity_id: number
  created_at: string
}

// Stats types
export interface StatsSummary {
  trip_count: number
  place_count: number
  active_projects: number
  completed_projects: number
  companion_count: number
}

export interface ProjectStat {
  project_id: number
  project_name: string
  progress_percent: number
  visited_places: number
  total_places: number
}

export interface PlaceRanking {
  place_id: number
  place_name: string
  place_type: PlaceType
  visit_count: number
}

export interface RegionStat {
  region: string
  count: number
}

export interface PlaceTypeStat {
  place_type: PlaceType
  count: number
}

export interface StatsResponse {
  summary: StatsSummary
  project_stats: ProjectStat[]
  region_stats: RegionStat[]
  place_type_stats: PlaceTypeStat[]
  most_visited: PlaceRanking[]
}

// Milestone types — only completed projects are celebrated.
export type MilestoneKind = 'project_progress'

export interface MilestoneInfo {
  key: string
  kind: MilestoneKind
  project_id: number | null
  project_name: string | null
  percent: number | null
  count: number | null
}

export interface MilestoneCheckResponse {
  new_milestones: MilestoneInfo[]
}

// Notification types — fed by trip/project events created by other users.
export interface Notification {
  id: number
  actor_username: string
  type: string
  entity_type: string
  entity_id: number
  entity_name: string
  is_read: boolean
  created_at: string
}

export interface NotificationListResponse {
  notifications: Notification[]
  unread_count: number
}
