import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, PinIcon } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { useAuth } from '@/context/AuthContext'
import { api, ApiError } from '@/api'
import { toPlaceMarkers, VisitedPlacesMap } from '@/components/VisitedPlacesMap'
import { TripCard } from '@/components/ui/TripCard'
import { MemoriesSection } from '@/components/MemoriesSection'
import { CreateButton } from '@/components/ui/CreateButton'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { Header } from '@/components/Header'
import { PageShell } from '@/components/PageShell'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { ProgressGoal } from '@/components/ui/ProgressGoal'
import { entityDetailPath, formatTripDateRange, formatTripTitle } from '@/utils/format'
import { getTripStatus } from '@/utils/tripStatus'
import type { Pin, PinEntityType, Place, ProjectListItem, StatsResponse, TripListItem } from '@/types'
import { useApiResource } from '@/hooks/useApiResource'

/**
 * Pinned items first (oldest pin first), the rest keep their original order
 * (updated_at desc from the backend). Module-level function so the sort
 * identity is stable; the pin date map is passed in explicitly.
 */
function withPinsFirst<T extends { id: number; updated_at: string }>(
  items: T[],
  type: PinEntityType,
  pinDates: Map<string, string>,
): T[] {
  return [...items].sort((a, b) => {
    const pa = pinDates.get(`${type}:${a.id}`)
    const pb = pinDates.get(`${type}:${b.id}`)
    if (pa && pb) return pa.localeCompare(pb)
    if (pa) return -1
    if (pb) return 1
    return b.updated_at.localeCompare(a.updated_at)
  })
}

function Stat({
  value,
  label,
  shortLabel,
  className,
  to,
}: {
  value: number
  label: string
  shortLabel?: string
  className: string
  to?: string
}) {
  const inner = (
    <>
      <p className={`font-display text-2xl font-bold tabular-nums sm:text-3xl ${className}`}>{value}</p>
      <p className="mt-1 text-[13px] text-muted" title={shortLabel ? label : undefined}>
        {shortLabel ? (
          <>
            <span className="stats-label-full">{label}</span>
            <span className="stats-label-short" aria-hidden="true">{shortLabel}</span>
          </>
        ) : (
          label
        )}
      </p>
    </>
  )
  if (to) {
    return (
      <Link
        to={to}
        className="block rounded-2xl bg-bg/80 p-3 transition-colors hover:bg-line/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-fill/40 dark:hover:bg-fill/70"
      >
        {inner}
      </Link>
    )
  }
  return <div className="rounded-2xl bg-bg/80 p-3 dark:bg-fill/40">{inner}</div>
}

export function DashboardPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [pinError, setPinError] = useState('')
  const [isPinBusy, setIsPinBusy] = useState(false)

  // The four datasets load in parallel, each through the shared hook; stats
  // stay optional (a failure there leaves the fallback numbers in place).
  const { data: trips, isLoading: tripsLoading, error: tripsError } = useApiResource<TripListItem[]>(() => api.trips.list(), [], [])
  const { data: projects, isLoading: projectsLoading, error: projectsError } = useApiResource<ProjectListItem[]>(() => api.projects.list(), [], [])
  const { data: visitedPlaces, isLoading: placesLoading, error: placesError } = useApiResource<Place[]>(() => api.places.visited(), [], [])
  const { data: pins, isLoading: pinsLoading, error: pinsError, setData: setPins } = useApiResource<Pin[]>(() => api.pins.list(), [], [])
  const { data: stats } = useApiResource<StatsResponse>(() => api.stats.get())

  const isLoading = tripsLoading || projectsLoading || placesLoading || pinsLoading
  const error = tripsError || projectsError || placesError || pinsError
  const visitedMarkers = useMemo(() => toPlaceMarkers(visitedPlaces), [visitedPlaces])

  // Next trip: the visible planned trip with the nearest future start date.
  const nextTrip = useMemo(() => {
    return trips
      .filter((trip) => getTripStatus(trip.start_date, trip.end_date) === 'planeada')
      .sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  }, [trips])

  // --- Derived data (all memoised: stable identities keep purely visual
  // re-renders cheap in a page with this many interactive pieces) ---

  // Pinned items come first (oldest pin first); the rest keep the backend
  // order (updated_at, most recent first).
  const pinDates = useMemo(
    () => new Map(pins.map((p) => [`${p.entity_type}:${p.entity_id}`, p.created_at])),
    [pins],
  )
  const pinnedKeys = useMemo(() => new Set(pinDates.keys()), [pinDates])
  const recentTrips = useMemo(() => withPinsFirst(trips, 'trip', pinDates).slice(0, 3), [trips, pinDates])
  const topProjects = useMemo(() => withPinsFirst(projects, 'project', pinDates).slice(0, 3), [projects, pinDates])
  const isEmpty = trips.length === 0 && projects.length === 0
  const hasMap = visitedPlaces.length > 0

  const togglePin = async (entityType: PinEntityType, entityId: number) => {
    // No concurrent toggles: a second click before the first resolves reads
    // a stale pinned set and the duplicate request fails server-side.
    if (isPinBusy) return
    setPinError('')
    setIsPinBusy(true)
    try {
      if (pinnedKeys.has(`${entityType}:${entityId}`)) {
        await api.pins.unpin(entityType, entityId)
      } else {
        await api.pins.pin(entityType, entityId)
      }
      setPins(await api.pins.list())
    } catch (err) {
      if (err instanceof ApiError) setPinError(err.message)
      else setPinError(t('dashboard.pinError'))
    } finally {
      setIsPinBusy(false)
    }
  }

  const pinButton = (entityType: PinEntityType, entityId: number, label: string, positionClass: string) => {
    const isPinned = pinnedKeys.has(`${entityType}:${entityId}`)
    return (
      <button
        type="button"
        onClick={() => togglePin(entityType, entityId)}
        aria-label={isPinned ? t('pinButton.unpinAria', { label }) : t('pinButton.pinAria', { label })}
        title={isPinned ? t('actions.unpin') : t('actions.pin')}
        className={`absolute z-10 grid h-9 w-9 place-items-center rounded-full bg-surface/90 shadow-card transition-all duration-200 ${positionClass} ${
          isPinned
            ? 'text-primary opacity-100'
            : 'text-muted opacity-0 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100'
        }`}
      >
        <PinIcon size={16} fill={isPinned ? 'currentColor' : 'none'} aria-hidden="true" />
      </button>
    )
  }

  // Real figures for the stats panel; local data is the fallback while stats
  // are optional (the panel must still render if the stats call failed).
  const currentYear = String(new Date().getFullYear())
  const tripsThisYear = useMemo(
    () => trips.filter((trip) => trip.start_date.startsWith(currentYear)).length,
    [trips, currentYear],
  )
  const activeProjects = useMemo(
    () => projects.filter((p) => !p.is_smart && p.progress_percent < 100).length,
    [projects],
  )
  const regionCount = useMemo(
    () =>
      stats
        ? stats.region_stats.length
        : new Set(visitedPlaces.map((p) => p.hierarchy?.['concelho'] ?? p.name)).size,
    [stats, visitedPlaces],
  )
  const completedProjectsCount = useMemo(
    () => projects.filter((p) => !p.is_smart && p.progress_percent === 100).length,
    [projects],
  )

  // "Conquistas recentes": completed projects + most recent trips (up to 5 items total)
  const recentHighlights = useMemo<Array<{ type: 'project' | 'trip'; id: number; label: string; sub: string }>>(() => {
    const completedProjects = projects.filter((p) => p.progress_percent === 100)
    const newestTrips = [...trips].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3)
    return [
      ...completedProjects.slice(0, 3).map((p) => ({
        type: 'project' as const,
        id: p.id,
        label: p.name,
        sub: t('dashboard.highlightCompleted'),
      })),
      ...newestTrips.map((tr) => ({
        type: 'trip' as const,
        id: tr.id,
        label: formatTripTitle(tr, user),
        sub: t('dashboard.highlightNewTrip'),
      })),
    ].slice(0, 5)
  }, [projects, trips, t, user])

  return (
    <PageShell skeleton="dashboard" isLoading={isLoading} className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <Header />
        <CreateButton to="/viagens/novo" label={t('trips.create')} shortLabel={t('trips.createShort')} />
      </div>
      {/* Quick CTAs on empty state */}
      {isEmpty && (
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/projetos/novo" className="btn-primary">{t('dashboard.createFirstProject')}</Link>
          <Link to="/viagens/novo" className="btn-outline">{t('dashboard.registerFirstTrip')}</Link>
        </div>
      )}
      <ErrorBanner message={error} />

      {pinError && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
          {pinError}
        </div>
      )}

      {/* Hero map + yearly stats panel */}
      <section className="grid gap-6 lg:grid-cols-12">
        {hasMap && (
          <>
            <VisitedPlacesMap
              markers={visitedMarkers}
              className="h-[260px] md:h-[390px] lg:col-span-8 lg:h-full lg:min-h-[390px]"
            >
              {nextTrip && (
                <Link
                  to={`/viagens/${nextTrip.id}`}
                  className="absolute bottom-4 left-4 z-10 hidden w-[min(392px,90%)] rounded-2xl border border-line/60 bg-surface/95 p-3 shadow-pop backdrop-blur-md transition-shadow hover:shadow-card-hover md:block"
                >
                  <p className="text-[11px] font-bold uppercase tracking-[1.5px] text-primary">
                    {t('dashboard.nextTrip')}
                  </p>
                  <p className="mt-0.5 truncate font-display text-lg font-bold text-ink">
                    {formatTripTitle(nextTrip, user)}
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {formatTripDateRange(nextTrip.start_date, nextTrip.end_date, user)} ·{' '}
                    {t(nextTrip.place_count === 1 ? 'trip.placeCount.one' : 'trip.placeCount.other', { count: nextTrip.place_count })}
                  </p>
                </Link>
              )}
            </VisitedPlacesMap>
            {/* On phones the next-trip card sits below the map instead of
                covering it. */}
            {nextTrip && (
              <Link
                to={`/viagens/${nextTrip.id}`}
                className="card block p-4 md:hidden"
              >
                <p className="text-[11px] font-bold uppercase tracking-[1.5px] text-primary">
                  {t('dashboard.nextTrip')}
                </p>
                <p className="mt-0.5 truncate font-display text-lg font-bold text-ink">
                  {formatTripTitle(nextTrip, user)}
                </p>
                <p className="mt-0.5 text-[13px] text-muted">
                  {formatTripDateRange(nextTrip.start_date, nextTrip.end_date, user)} ·{' '}
                  {t(nextTrip.place_count === 1 ? 'trip.placeCount.one' : 'trip.placeCount.other', { count: nextTrip.place_count })}
                </p>
              </Link>
            )}
          </>
        )}

        <aside className={`flex flex-col gap-5 ${hasMap ? 'lg:col-span-4' : 'lg:col-span-12'}`}>
          <div className="card stats-panel flex flex-1 flex-col">
            <h2 className="font-display text-[22px] font-bold" title={t('stats.yearInNumbers')}>
              <span className="stats-label-full">{t('stats.yearInNumbers')}</span>
              <span className="stats-label-short" aria-hidden="true">{t('stats.yearInNumbersShort')}</span>
            </h2>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4">
              <Stat value={stats?.summary.trip_count ?? trips.length} label={t('stats.trips')} className="text-primary" to="/viagens" />
              <Stat value={stats?.summary.place_count ?? visitedPlaces.length} label={t('stats.places')} shortLabel={t('stats.placesShort')} className="text-coral" to="/lugares" />
              <Stat value={regionCount} label={t('stats.regions')} className="text-ink" to="/lugares?tipo=regiao" />
              <Stat value={stats?.summary.companion_count ?? 0} label={t('stats.companions')} shortLabel={t('stats.companionsShort')} className="text-plum dark:text-plum-tint" />
              <Stat value={stats?.summary.active_projects ?? activeProjects} label={t('stats.activeProjects')} className="text-plum dark:text-plum-tint" to="/projetos?tipo=ativos" />
              <Stat value={stats?.summary.completed_projects ?? completedProjectsCount} label={t('stats.completedProjects')} className="text-coral" to="/projetos?tipo=completados" />
            </div>
            {user?.yearly_trip_goal != null && (
              <div className="mt-auto pt-5">
                <hr className="mb-5 border-line" />
                <ProgressGoal current={tripsThisYear} total={user.yearly_trip_goal} />
              </div>
            )}
          </div>
        </aside>
      </section>

      {/* Recordações */}
      <MemoriesSection trips={trips} prefs={user} />

      {/* Viagens recentes */}
      <section>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="font-display text-[22px] font-bold">{t('trips.recent')}</h2>
          {trips.length > 0 && (
            <Link to="/viagens" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              {t('trips.viewAll')} <ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
        </div>
        {recentTrips.length === 0 ? (
          <div className="card py-8 text-center">
            <p className="text-sm text-muted">{t('dashboard.noTripsYet')}</p>
            <Link to="/viagens/novo" className="btn-primary mt-4 inline-block">
              {t('dashboard.registerFirstTrip')}
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {recentTrips.map((trip, i) => (
              <div
                key={trip.id}
                className="group relative animate-fade-up"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <TripCard trip={trip} prefs={user} coverUrl={trip.cover_photo_url ?? undefined} />
                {pinButton('trip', trip.id, t('units.trip.one'), 'left-4 top-4')}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Projetos */}
        <section>
          <div className="card">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-[22px] font-bold">{t('dashboard.projects')}</h2>
              {projects.length > 0 && (
                <Link to="/projetos" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
                  {t('dashboard.viewAll')} <ArrowRight size={14} aria-hidden="true" />
                </Link>
              )}
            </div>
            {topProjects.length === 0 ? (
              <div className="py-4 text-center">
                <p className="text-sm text-muted">{t('dashboard.noProjectsYet')}</p>
                <Link to="/projetos/novo" className="btn-primary mt-4 inline-block">
                  {t('dashboard.createFirstProject')}
                </Link>
              </div>
            ) : (
              <ul className="space-y-3">
                {topProjects.map((project) => (
                  <li key={project.id} className="group relative">
                    <Link to={`/projetos/${project.id}`} className="block rounded-xl p-2 transition-colors hover:bg-line/40 dark:hover:bg-fill/40">
                      <div className="flex items-center gap-2 pr-8">
                        <p className="truncate font-medium text-ink">{project.name}</p>
                        {project.is_smart && (
                          <span className="shrink-0 rounded-full bg-primary-tint px-2 py-0.5 text-[11px] font-medium text-primary">
                            {t('projects.smartBadge')}
                          </span>
                        )}
                      </div>
                      {project.is_smart ? (
                        <p className="mt-1 text-xs text-muted">
                          {t('projects.smartSubtitle')}
                        </p>
                      ) : (
                        <>
                          <div className="mt-2"><ProgressBar percent={project.progress_percent} heightClass="h-2" /></div>
                          <p className="mt-1 text-xs text-muted">
                            {t('projects.progressText', { visited: project.visited_places, total: project.total_places })}
                          </p>
                        </>
                      )}
                    </Link>
                    {pinButton('project', project.id, t('units.project.one'), 'right-2 top-2')}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Conquistas recentes */}
        {recentHighlights.length > 0 && (
          <div className="card">
            <h2 className="font-display text-[22px] font-bold">{t('dashboard.recentHighlights')}</h2>
            <ul className="timeline mt-5 space-y-5">
              {recentHighlights.map((item) => (
                <li key={`${item.type}-${item.id}`} className="relative">
                  <span
                    className={`timeline-node ${item.type === 'project' ? 'bg-plum' : 'bg-primary'}`}
                    aria-hidden="true"
                  />
                  <Link
                    to={entityDetailPath(item.type, item.id) ?? '/'}
                    className="-mt-0.5 block rounded-xl px-1 py-0.5 transition-colors hover:bg-line/40 dark:hover:bg-fill/40"
                  >
                    <p className="truncate font-medium text-ink">{item.label}</p>
                    <p className="text-xs text-muted">{item.sub}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </PageShell>
  )
}
