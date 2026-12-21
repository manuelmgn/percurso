import type {
  MeResponse,
  LoginRequest,
  PublicUserProfile,
  User,
  UserDirectoryItem,
  SavedCompanion,
  UserCreate,
  UserUpdate,
  UserPreferencesUpdate,
  UserPasswordChange,
  Trip,
  TripListItem,
  TripCreate,
  TripUpdate,
  Project,
  ProjectListItem,
  ProjectCreate,
  ProjectUpdate,
  ProjectPhotoItem,
  SmartFilterOptions,
  StatsResponse,
  Place,
  PlaceDetail,
  PlaceOverviewItem,
  PlaceRelation,
  PlaceRelationInput,
  PlaceSearchResult,
  PlaceType,
  TripDeleteWarning,
  BulkImportLine,
  BulkImportResponse,
  ActivityItem,
  ImageUploadResponse,
  MilestoneCheckResponse,
  SearchResult,
  Pin,
  PinEntityType,
  NotificationListResponse,
  Photo,
  PhotoCaptionUpdate,
  ImmichStatus,
  ImmichAlbumSummary,
  ImmichAlbumDetail,
  ImmichAlbumPreview,
} from './types'

const CACHE_TTL_MS = 60_000

interface CacheEntry {
  expiresAt: number
  promise: Promise<unknown>
}

// GET cache: key is method+path. Entries double as in-flight request dedupe —
// two identical concurrent GETs share one fetch. Failures are evicted so
// errors never get cached. Cleared wholesale by any mutating call, since a
// mutation may change any list/detail response.
const getCache = new Map<string, CacheEntry>()

function clearGetCache() {
  getCache.clear()
}

function shouldCacheGet(path: string, method: string): boolean {
  // Notification polling and featured visit rankings must always hit the network.
  return method === 'GET' && !path.includes('/notifications') && !path.includes('/search/featured')
}

/**
 * Drop the GET cache entries matching any of these path prefixes.
 */
function invalidateCaches(...pathPrefixes: string[]): void {
  for (const key of getCache.keys()) {
    if (pathPrefixes.some((prefix) => key.includes(prefix))) getCache.delete(key)
  }
}

/** GET cache families touched by a mutation under each API resource. */
const INVALIDATION_BY_RESOURCE: Record<string, string[]> = {
  trips: ['/api/trips', '/api/immich/trips', '/api/projects', '/api/places', '/api/stats', '/api/search', '/api/activities', '/api/users/public', '/api/pins', '/api/me/companions'],
  photos: ['/api/trips', '/api/projects', '/api/places', '/api/stats', '/api/search', '/api/activities', '/api/users/public'],
  projects: ['/api/projects', '/api/trips', '/api/places', '/api/stats', '/api/search', '/api/activities', '/api/users/public', '/api/pins'],
  places: ['/api/places', '/api/projects', '/api/stats', '/api/search', '/api/users/public'],
  pins: ['/api/pins'],
  // me/users rename or avatar changes: trip/project/activity/search payloads
  // embed usernames, so those caches must refresh too.
  me: ['/api/me', '/api/auth/me', '/api/users/public', '/api/users/directory', '/api/trips', '/api/projects', '/api/activities', '/api/search'],
  users: ['/api/users', '/api/trips', '/api/projects', '/api/activities', '/api/search', '/api/stats', '/api/places', '/api/pins'],
  auth: ['/api/'],
  admin: ['/api/'],
  immich: ['/api/immich', '/api/trips', '/api/projects'],
  // Resources whose mutations touch nothing cached
  notifications: [],
  push: [],
  milestones: [],
  images: [],
}

/**
 * Drop only the GET cache entries plausibly affected by a mutation to
 * `mutationPath`. Unrelated cached GETs stay warm — the old blanket
 * clearGetCache() forced trips+projects+places+pins refetches whenever the
 * user returned to any list after any mutation. `fallback` keeps the
 * blanket behaviour for resources not listed above.
 */
function invalidateForMutation(mutationPath: string, fallback = true): void {
  const resource = mutationPath.split('/')[2] // /api/<resource>/...
  if (!resource) return
  const prefixes = INVALIDATION_BY_RESOURCE[resource]
  if (prefixes) {
    invalidateCaches(...prefixes)
  } else if (fallback) {
    clearGetCache()
  }
}

async function fetchJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = options.method || 'GET'
  const cacheable = shouldCacheGet(path, method)
  const cacheKey = `${method} ${path}`

  if (method === 'GET') {
    if (cacheable) {
      const hit = getCache.get(cacheKey)
      if (hit && hit.expiresAt > Date.now()) return hit.promise as Promise<T>
    }
  } else {
    invalidateForMutation(path)
  }

  const promise = performFetch<T>(path, options)

  if (cacheable) {
    // On failure, evict so the next call retries instead of re-serving the
    // error from cache. The entry stays while in flight, deduping identical
    // concurrent GETs onto the same promise.
    const tracked = promise.catch((err) => {
      const entry = getCache.get(cacheKey)
      if (entry && entry.promise === tracked) getCache.delete(cacheKey)
      throw err
    })
    getCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, promise: tracked })
    return tracked
  }

  return promise
}

/**
 * Pull a readable message out of an error body. FastAPI 422s carry a *list*
 * of validation errors in `detail` (each with a `msg` — model validators put
 * pt-PT text there); everything else uses a plain string.
 */
function errorMessageFromBody(body: { detail?: unknown; message?: unknown }): string | undefined {
  const detail = body.detail ?? body.message
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => (item && typeof item === 'object' ? (item as { msg?: unknown }).msg : undefined))
      .filter((msg): msg is string => typeof msg === 'string' && msg.length > 0)
    if (messages.length > 0) return messages.join(' ')
  }
  return undefined
}

/**
 * Shared response handling: 401 navigation, error extraction, 204 short
 * circuit. Used by both performFetch (JSON) and postFormData (multipart) so
 * the login redirect logic lives in exactly one place.
 */
async function handleResponse<T>(path: string, response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    // Session expired or invalidated mid-use: drop the stale CSRF token and
    // send the user back to the login screen (except on auth endpoints,
    // where a 401 just means "wrong credentials").
    if (response.status === 401 && !path.startsWith('/api/auth/login')) {
      localStorage.removeItem('csrf_token')
      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
    }
    throw new ApiError(response.status, errorMessageFromBody(body) ?? `Request failed: ${response.status}`)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}

async function performFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const csrfToken = localStorage.getItem('csrf_token') || ''
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
    ...(options.headers as Record<string, string> || {}),
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  })

  return handleResponse<T>(path, response)
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

// Multipart uploads must not send Content-Type: application/json — the browser
// sets the multipart boundary itself. Shares performFetch's error handling.
async function postFormData<T>(path: string, formData: FormData): Promise<T> {
  const csrfToken = localStorage.getItem('csrf_token') || ''

  // Uploads are mutations: invalidate whatever family they belong to.
  invalidateForMutation(path)

  const response = await fetch(path, {
    method: 'POST',
    body: formData,
    headers: csrfToken ? { 'x-csrf-token': csrfToken } : {},
    credentials: 'include',
  })

  return handleResponse<T>(path, response)
}

async function uploadFile<T>(path: string, file: File): Promise<T> {
  const formData = new FormData()
  formData.append('file', file)
  return postFormData<T>(path, formData)
}

async function uploadFiles<T>(path: string, field: string, files: File[]): Promise<T> {
  const formData = new FormData()
  for (const file of files) formData.append(field, file)
  return postFormData<T>(path, formData)
}

export const api = {
  auth: {
    login: (data: LoginRequest) => fetchJson<MeResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    logout: () => fetchJson<{ message: string }>('/api/auth/logout', { method: 'POST' }),
    me: () => fetchJson<MeResponse>('/api/auth/me'),
  },

  me: {
    update: (data: UserPreferencesUpdate) => fetchJson<User>('/api/me/', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
    changePassword: (data: UserPasswordChange) => fetchJson<{ message: string }>('/api/me/password', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    uploadAvatar: (file: File) => uploadFile<User>('/api/me/avatar', file),
    deleteAccount: () => fetchJson<void>('/api/me/', { method: 'DELETE' }),
    companions: () => fetchJson<SavedCompanion[]>('/api/me/companions'),
    deleteCompanion: (id: number) => fetchJson<void>(`/api/me/companions/${id}`, { method: 'DELETE' }),
  },

  activities: {
    list: () => fetchJson<ActivityItem[]>('/api/activities/'),
  },

  images: {
    upload: (file: File) => uploadFile<ImageUploadResponse>('/api/images/', file),
  },

  milestones: {
    check: () => fetchJson<MilestoneCheckResponse>('/api/milestones/check', { method: 'POST' }),
  },

  users: {
    list: () => fetchJson<User[]>('/api/users/'),
    directory: () => fetchJson<UserDirectoryItem[]>('/api/users/directory'),
    publicProfile: (username: string) => fetchJson<PublicUserProfile>(`/api/users/public/${encodeURIComponent(username)}`),
    create: (data: UserCreate) => fetchJson<User>('/api/users/', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    update: (id: number, data: UserUpdate) => fetchJson<User>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
    resetPassword: (id: number, newPassword: string) => fetchJson<{ message: string }>(`/api/users/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ new_password: newPassword }),
    }),
    delete: (id: number) => fetchJson<void>(`/api/users/${id}`, { method: 'DELETE' }),
  },

  trips: {
    list: () => fetchJson<TripListItem[]>('/api/trips/'),
    get: (id: number) => fetchJson<Trip>(`/api/trips/${id}`),
    create: (data: TripCreate) => fetchJson<Trip>('/api/trips/', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    update: (id: number, data: TripUpdate) => fetchJson<Trip>(`/api/trips/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
    delete: (id: number) => fetchJson<void>(`/api/trips/${id}`, { method: 'DELETE' }),
    deleteWarning: (id: number) => fetchJson<TripDeleteWarning>(`/api/trips/${id}/delete-warning`),
  },

  photos: {
    list: (tripId: number) => fetchJson<Photo[]>(`/api/trips/${tripId}/photos/`),
    upload: (tripId: number, files: File[]) => uploadFiles<Photo[]>(`/api/trips/${tripId}/photos/`, 'files', files),
    updateCaption: (tripId: number, photoId: number, data: PhotoCaptionUpdate) =>
      fetchJson<Photo>(`/api/trips/${tripId}/photos/${photoId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (tripId: number, photoId: number) =>
      fetchJson<void>(`/api/trips/${tripId}/photos/${photoId}`, { method: 'DELETE' }),
    reorder: (tripId: number, photoIds: number[]) =>
      fetchJson<Photo[]>(`/api/trips/${tripId}/photos/order`, {
        method: 'PUT',
        body: JSON.stringify({ photo_ids: photoIds }),
      }),
  },

  projects: {
    list: () => fetchJson<ProjectListItem[]>('/api/projects/'),
    smartOptions: () => fetchJson<SmartFilterOptions>('/api/projects/smart-options'),
    get: (id: number) => fetchJson<Project>(`/api/projects/${id}`),
    photos: (id: number) => fetchJson<ProjectPhotoItem[]>(`/api/projects/${id}/photos`),
    create: (data: ProjectCreate) => fetchJson<Project>('/api/projects/', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    update: (id: number, data: ProjectUpdate) => fetchJson<Project>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
    delete: (id: number) => fetchJson<void>(`/api/projects/${id}`, { method: 'DELETE' }),
    addPlace: (projectId: number, placeId: number) =>
      fetchJson<Project>(`/api/projects/${projectId}/places?place_id=${placeId}`, { method: 'POST' }),
    removePlace: (projectId: number, placeId: number) =>
      fetchJson<Project>(`/api/projects/${projectId}/places/${placeId}`, { method: 'DELETE' }),
    toggleUnmark: (projectId: number, placeId: number) =>
      fetchJson<Project>(`/api/projects/${projectId}/places/${placeId}/unmark`, { method: 'POST' }),
    bulkImport: (projectId: number, lines: string[], placeType?: PlaceType | null) =>
      fetchJson<BulkImportResponse>(`/api/projects/${projectId}/bulk-import`, {
        method: 'POST',
        body: JSON.stringify({ lines, place_type: placeType ?? null }),
      }),
    bulkImportConfirm: (projectId: number, lines: BulkImportLine[], logActivity = true) =>
      fetchJson<Project>(
        `/api/projects/${projectId}/bulk-import/confirm${logActivity ? '' : '?log_activity=false'}`,
        {
          method: 'POST',
          body: JSON.stringify(lines),
        },
      ),
  },

  stats: {
    get: () => fetchJson<StatsResponse>('/api/stats/'),
  },

  search: {
    query: (q: string) => fetchJson<SearchResult>(`/api/search/?q=${encodeURIComponent(q)}`),
    featured: () => fetchJson<SearchResult>('/api/search/featured'),
  },

  pins: {
    list: () => fetchJson<Pin[]>('/api/pins/'),
    pin: (entityType: PinEntityType, entityId: number) =>
      fetchJson<Pin>('/api/pins/', {
        method: 'POST',
        body: JSON.stringify({ entity_type: entityType, entity_id: entityId }),
      }),
    unpin: (entityType: PinEntityType, entityId: number) =>
      fetchJson<void>(`/api/pins/${entityType}/${entityId}`, { method: 'DELETE' }),
  },

  notifications: {
    list: () => fetchJson<NotificationListResponse>('/api/notifications/'),
    unreadCount: () => fetchJson<{ unread_count: number }>('/api/notifications/unread-count'),
    markRead: (ids?: number[]) =>
      fetchJson<{ unread_count: number }>('/api/notifications/read', {
        method: 'POST',
        body: JSON.stringify(ids ? { ids } : {}),
      }),
  },

  push: {
    vapidKey: () => fetchJson<{ public_key: string }>('/api/push/vapid-public-key'),
    subscribe: (subscription: PushSubscriptionJSON) =>
      fetchJson<void>('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint: subscription.endpoint, keys: subscription.keys }),
      }),
    unsubscribe: (endpoint: string) =>
      fetchJson<void>('/api/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint }),
      }),
  },

  admin: {
    backup: () => fetchJson<{ message: string; backup: string }>('/api/admin/backup', { method: 'POST' }),
  },

  places: {
    search: (q: string) => fetchJson<PlaceSearchResult[]>(`/api/places/search?q=${encodeURIComponent(q)}`),
    import: (result: PlaceSearchResult) => fetchJson<Place>('/api/places/import', {
      method: 'POST',
      body: JSON.stringify(result),
    }),
    get: (id: number) => fetchJson<PlaceDetail>(`/api/places/${id}`),
    visited: () => fetchJson<Place[]>('/api/places/visited'),
    overview: () => fetchJson<PlaceOverviewItem[]>('/api/places/overview'),
    setRelation: (id: number, data: PlaceRelationInput) => fetchJson<PlaceRelation>(`/api/places/${id}/relation`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
    deleteRelation: (id: number) => fetchJson<void>(`/api/places/${id}/relation`, {
      method: 'DELETE',
    }),
  },

  immich: {
    status: () => fetchJson<ImmichStatus>('/api/immich/status'),
    setKey: (apiKey: string) =>
      fetchJson<ImmichStatus>('/api/immich/key', {
        method: 'PUT',
        body: JSON.stringify({ api_key: apiKey }),
      }),
    deleteKey: () => fetchJson<ImmichStatus>('/api/immich/key', { method: 'DELETE' }),
    albums: () => fetchJson<ImmichAlbumSummary[]>('/api/immich/albums'),
    albumPreview: (albumId: string) =>
      fetchJson<ImmichAlbumPreview>(`/api/immich/albums/${encodeURIComponent(albumId)}/preview`),
    tripAlbum: (tripId: number) => fetchJson<ImmichAlbumDetail>(`/api/immich/trips/${tripId}/album`),
  },
}
