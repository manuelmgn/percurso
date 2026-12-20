import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, FolderOpen, MapPin, StickyNote, Users } from 'lucide-react'
import { api } from '@/api'
import { useApiResource, getErrorMessage } from '@/hooks/useApiResource'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import { MapView, type MapMarker } from '@/components/MapView'
import { PinButton } from '@/components/PinButton'
import { StatusChip } from '@/components/ui/StatusChip'
import { AlertBanner } from '@/components/ui/ErrorBanner'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import { PageShell } from '@/components/PageShell'
import { TripLinks } from '@/components/TripLinks'
import { TripPhotos } from '@/components/TripPhotos'
import { ImmichGallery } from '@/components/ImmichGallery'
import { getTripStatus } from '@/utils/tripStatus'
import { canEditEntity } from '@/utils/permissions'
import { formatDate, formatPlaceType, formatShortDay, formatTripDateRange, formatTripTitle, placeTypeTitle, tripDayCount, visibilityLabelKey } from '@/utils/format'
import { parseCompanionsText } from '@/utils/forms'
import type { Trip, TripDeleteWarning } from '@/types'

// Rotating accent colours for the itinerary timeline nodes only; the labels
// use semantic classes so their contrast holds on cards in both themes.
const DAY_COLORS = ['#C1075D', '#E06F56', '#6B21A8', '#FFD64E']
const STOP_LABEL_CLASSES = [
  'text-primary',
  'text-coral',
  'text-plum dark:text-plum-tint',
  'text-amber-deep dark:text-amber',
]

export function TripDetailPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { t } = useTranslation()

  // Page data via the shared hook: cancellation guard included (a slow
  // response for trip A can no longer overwrite trip B after a fast
  // navigation between them).
  const { data: trip, setData: setTrip, isLoading, error } = useApiResource<Trip>(
    () => api.trips.get(Number(id)),
    [id],
  )
  const [deleteWarning, setDeleteWarning] = useState<TripDeleteWarning | null>(null)
  // Errors from mutations (delete flow) or partial post-create uploads.
  const [actionError, setActionError] = useState(
    () => (location.state as { warning?: string } | null)?.warning ?? '',
  )
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const detailMapRef = useRef<HTMLDivElement | null>(null)
  const [showDetailMap, setShowDetailMap] = useState(false)

  useEffect(() => {
    if (!trip || trip.places.length === 0) {
      setShowDetailMap(false)
      return
    }
    const el = detailMapRef.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setShowDetailMap(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShowDetailMap(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [trip])

  const tripMarkers = useMemo(
    () =>
      trip?.places.map(
        (place): MapMarker => ({
          id: place.place_id,
          lat: place.place_lat,
          lon: place.place_lon,
          title: place.place_name,
          subtitle: formatPlaceType(place.place_type),
          subtitleTitle: placeTypeTitle(place.place_type),
          href: `/lugares/${place.place_id}`,
        })
      ) ?? [],
    [trip]
  )

  const handleDeleteClick = async () => {
    setActionError('')
    try {
      const warning = await api.trips.deleteWarning(Number(id))
      setDeleteWarning(warning)
      setIsConfirmingDelete(true)
    } catch (err) {
      setActionError(getErrorMessage(err, t('trips.deletePrepError')))
    }
  }

  const handleDeleteConfirm = async () => {
    setActionError('')
    setIsDeleting(true)
    try {
      await api.trips.delete(Number(id))
      navigate('/viagens')
    } catch (err) {
      setActionError(getErrorMessage(err, t('trips.deleteError')))
      setIsDeleting(false)
      setIsConfirmingDelete(false)
    }
  }

  const status = trip ? getTripStatus(trip.start_date, trip.end_date) : 'planeada'
  const dayCount = trip ? tripDayCount(trip.start_date, trip.end_date) : 0
  // Users who can only *see* the trip get no mutation actions — every one
  // of them would fail with a 404.
  const canEdit = trip ? canEditEntity(user, trip) : false

  return (
    <PageShell skeleton="detail" isLoading={isLoading}>
      {!trip ? (
        <>
          <Link
            to="/viagens"
            className="inline-flex items-center gap-2 rounded-pill bg-surface px-4 py-2 text-[13px] font-semibold text-ink shadow-card"
          >
            <ArrowLeft size={14} /> {t('trips.back')}
          </Link>
          <div className="card">
            <p className="text-red-700 dark:text-red-300">{error || t('trips.notFound')}</p>
          </div>
        </>
      ) : (
        <>
      {/* Hero full-bleed: cover photo when set, else the trip map or brand
          gradient, always under a dark legibility veil. */}
      <div className="relative flex min-h-[240px] flex-col justify-end overflow-hidden rounded-card shadow-card sm:h-72">
        {trip.cover_photo_url ? (
          <img
            src={trip.cover_photo_url}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : trip.places.length > 0 ? (
          <div className="absolute inset-0 dark:brightness-[0.85]">
            <MapView markers={tripMarkers} height="100%" />
          </div>
        ) : (
          <div className="absolute inset-0 bg-brand" />
        )}
        {/* Black (not ink) so the legibility veil stays dark in both themes. */}
        <div
          className={`pointer-events-none absolute inset-0 bg-gradient-to-b ${
            trip.cover_photo_url
              ? 'from-black/25 via-black/15 to-black/80'
              : 'from-black/20 via-transparent to-black/80'
          }`}
        />
        <Link
          to="/viagens"
          className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-pill bg-white/95 px-4 py-2 text-[13px] font-semibold text-ink shadow-pop transition-colors hover:bg-white sm:left-6 sm:top-6 dark:bg-surface/95 dark:hover:bg-surface"
        >
          <ArrowLeft size={14} /> {t('nav.trips')}
        </Link>
        <StatusChip status={status} className="absolute right-4 top-4 sm:right-6 sm:top-6" />
        <div className="relative px-4 pb-5 text-white sm:px-6">
          {/* Explicit text-white: the global h1 colour beats inheritance. */}
          <h1 className="line-clamp-2 font-display text-2xl font-bold leading-tight text-white sm:text-[34px]">
            {formatTripTitle(trip, user)}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-white/85 sm:gap-5">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays size={15} aria-hidden="true" />
              {formatTripDateRange(trip.start_date, trip.end_date, user)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={15} aria-hidden="true" />
              {t(trip.places.length === 1 ? 'trip.placeCount.one' : 'trip.placeCount.other', { count: trip.places.length })}
            </span>
          </div>
        </div>
      </div>

      {/* Meta line + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {t('trips.createdBy', { username: trip.creator_username })} · {t('trips.visibility')}:{' '}
          {t(visibilityLabelKey(trip.visibility))} ·{' '}
          {t('trips.updatedAt')} {formatDate(trip.updated_at, user)}
        </p>
        <div className="flex flex-wrap gap-2">
          <PinButton entityType="trip" entityId={trip.id} label={t('units.trip.one')} showLabel />
          {canEdit && (
            <>
              <Link to={`/viagens/${trip.id}/editar`} className="btn-primary">
                {t('actions.edit')}
              </Link>
              <button
                onClick={handleDeleteClick}
                className="btn-danger-quiet"
              >
                {t('actions.delete')}
              </button>
            </>
          )}
        </div>
      </div>

      <AlertBanner className="rounded-2xl" message={error || actionError} />

      {isConfirmingDelete && deleteWarning && (
        <div className="card border-2 border-red-300 dark:border-red-800">
          <h3 className="font-display text-lg font-semibold text-red-700 dark:text-red-300">
            {t('trips.deleteTitle')}
          </h3>
          {deleteWarning.affected_projects.length > 0 ? (
            <div className="mt-2 text-sm text-muted">
              <p>{t('trips.deleteWarning')}</p>
              <ul className="mt-2 list-inside list-disc">
                {deleteWarning.affected_projects.map((p) => (
                  <li key={p.id}>{p.name}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">{t('trips.deleteNoProjectsWarning')}</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
              className="btn-danger"
            >
              {isDeleting ? t('trips.deleting') : t('trips.deleteConfirm')}
            </button>
            <button onClick={() => setIsConfirmingDelete(false)} disabled={isDeleting} className="btn-outline">
              {t('actions.cancel')}
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Itinerary — vertical timeline of visited places. */}
        <section className="card lg:col-span-7">
          <h2 className="font-display text-xl font-bold">{t('trip.itinerary')}</h2>
          <p className="mt-1 text-[13px] text-muted">
            {dayCount} {t(dayCount === 1 ? 'trip.days.one' : 'trip.days.other')} · {t(trip.places.length === 1 ? 'trip.placeCount.one' : 'trip.placeCount.other', { count: trip.places.length })}
          </p>
          {trip.places.length === 0 ? (
            <p className="mt-4 text-sm text-muted">{t('trips.noPlaces')}</p>
          ) : (
            <ol className="timeline mt-8 space-y-9">
              {trip.places.map((place, index) => {
                const color = DAY_COLORS[index % DAY_COLORS.length]
                const labelClass = STOP_LABEL_CLASSES[index % STOP_LABEL_CLASSES.length]
                return (
                  <li key={place.id} className="relative">
                    <span className="timeline-node" style={{ background: color }} aria-hidden="true" />
                    <p className={`text-[11px] font-bold uppercase tracking-[1.5px] ${labelClass}`}>
                      {/* "Paragem N" always (order is manual); the visit
                          day(s) are appended only when actually recorded. */}
                      {t('trip.stopLabel', { n: index + 1 })}
                      {place.visit_dates.length > 0 && (
                        <>
                          {' · '}
                          {place.visit_dates.length === 1
                            ? t('trip.stopDay', { n: tripDayCount(trip.start_date, place.visit_dates[0]) })
                            : t('trip.stopDays', {
                                list: place.visit_dates.map((d) => tripDayCount(trip.start_date, d)).join(', '),
                              })}
                        </>
                      )}
                    </p>
                    <h3 className="mt-1 font-display text-base font-bold">
                      <Link to={`/lugares/${place.place_id}`} className="text-primary hover:underline">
                        {place.place_name}
                      </Link>
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-muted">
                      <PlaceTypeLabel type={place.place_type} />
                      {place.visit_dates.length > 0 && (
                        <> · {place.visit_dates.map((d) => formatShortDay(d, user)).join(', ')}</>
                      )}
                    </p>
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        {/* Right column: map, mini stats, notes, companions, projects. */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {trip.places.length > 0 && (
            <div ref={detailMapRef} className="relative h-[232px] overflow-hidden rounded-card shadow-card">
              {showDetailMap ? (
                <MapView markers={tripMarkers} height="232px" connectMarkers zoomable />
              ) : (
                <div className="h-full w-full bg-fill" />
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            <div className="card p-3 text-center tabular-nums sm:p-4">
              <p className="font-display text-[21px] font-bold">{dayCount}</p>
              <p className="text-xs text-muted">{t(dayCount === 1 ? 'trip.days.one' : 'trip.days.other')}</p>
            </div>
            <div className="card p-3 text-center tabular-nums sm:p-4">
              <p className="font-display text-[21px] font-bold">{trip.places.length}</p>
              <p className="text-xs text-muted">{t(trip.places.length === 1 ? 'units.place.one' : 'units.place.other')}</p>
            </div>
            <div className="card p-3 text-center tabular-nums sm:p-4">
              <p className="font-display text-[21px] font-bold">{trip.projects.length}</p>
              <p className="text-xs text-muted">{t(trip.projects.length === 1 ? 'units.project.one' : 'units.project.other')}</p>
            </div>
          </div>

          {trip.notes && (
            <section className="card">
              <h2 className="flex items-center gap-2 font-display text-xl font-bold">
                <StickyNote size={16} className="text-amber-deep" aria-hidden="true" /> {t('trip.notes')}
              </h2>
              {/* Notes HTML is sanitised server-side. */}
              <div
                className="notes-content mt-3 text-[13px] text-muted"
                dangerouslySetInnerHTML={{ __html: trip.notes }}
              />
            </section>
          )}

          <section className="card">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold">
              <Users size={16} className="text-coral" aria-hidden="true" /> {t('trips.companions')}
            </h2>
            {(() => {
              const otherCompanions = parseCompanionsText(trip.companions_text)
              if (trip.participants.length === 0 && otherCompanions.length === 0) {
                return <p className="mt-3 text-sm text-muted">{t('trips.noCompanions')}</p>
              }
              return (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {trip.participants.map((u) => (
                    <Link
                      key={`user-${u.id}`}
                      to={`/utilizadores/${u.username}`}
                      className="inline-flex items-center rounded-full border border-primary/30 bg-primary-100 px-3 py-1 text-sm text-primary-800 transition-colors hover:bg-primary-100/80 dark:border-primary/40 dark:bg-primary-900/30 dark:text-primary-200 dark:hover:bg-primary-900/50"
                    >
                      @{u.username}
                    </Link>
                  ))}
                  {otherCompanions.map((name) => (
                    <span
                      key={`other-${name.toLowerCase()}`}
                      className="inline-flex items-center rounded-full border border-line bg-fill px-3 py-1 text-sm text-ink"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              )
            })()}
          </section>

          <section className="card">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold">
              <FolderOpen size={16} className="text-plum" aria-hidden="true" /> {t('trips.associatedProjects')}
            </h2>
            {trip.projects.length === 0 ? (
              <p className="mt-3 text-sm text-muted">{t('trips.noAssociatedProjects')}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {trip.projects.map((project) => (
                  <li key={project.id} className="text-sm">
                    <Link to={`/projetos/${project.id}`} className="font-medium text-primary hover:underline">
                      {project.name}
                    </Link>
                    <span className="text-muted">
                      {' '}
                      · {t('projects.progressText', { visited: project.visited_places, total: project.total_places })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <TripLinks trip={trip} />
        </div>
      </div>

      <ImmichGallery key={trip.id} trip={trip} onTripUpdate={setTrip} />

      <TripPhotos trip={trip} onTripUpdate={setTrip} />
        </>
      )}
    </PageShell>
  )
}
