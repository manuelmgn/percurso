import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, Compass, Globe, MapPin, Users } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { api } from '@/api'
import { useApiResource } from '@/hooks/useApiResource'
import { useTheme } from '@/components/ThemeProvider'
import { StatCard } from '@/components/ui/StatCard'
import { PageShell } from '@/components/PageShell'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { AreaChart, BarChart, DonutChart } from '@/components/ui/Charts'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import { formatPlaceType, placeTypeTitle } from '@/utils/format'
import type { ActivityItem, StatsResponse, TripListItem } from '@/types'

const monthFormatter = new Intl.DateTimeFormat('pt-PT', { month: 'short' })

export function StatsPage() {
  const { t } = useTranslation()
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const tickFill = isDark ? '#A09A92' : '#8A8177'
  const gridStroke = isDark ? '#322A23' : '#F0E9DE'

  // Primary data via the shared hook; the two optional extras below keep
  // their tiny effect because failures there must not block the page.
  const { data: stats, isLoading, error } = useApiResource<StatsResponse>(() => api.stats.get())
  const [trips, setTrips] = useState<TripListItem[] | null>(null)
  const [activities, setActivities] = useState<ActivityItem[] | null>(null)

  // Extra (already existing) endpoints to feed the charts — failures only
  // leave that chart empty, never the whole page.
  useEffect(() => {
    let cancelled = false
    api.trips.list().then((data) => { if (!cancelled) setTrips(data) }).catch(() => { if (!cancelled) setTrips([]) })
    api.activities.list().then((data) => { if (!cancelled) setActivities(data) }).catch(() => { if (!cancelled) setActivities([]) })
    return () => { cancelled = true }
  }, [])

  // Trips grouped by start year, ascending.
  const tripsPerYear = useMemo(() => {
    if (!trips) return []
    const counts = new Map<string, number>()
    for (const trip of trips) {
      const year = trip.start_date.slice(0, 4)
      counts.set(year, (counts.get(year) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, count]) => ({ label: year, value: count }))
  }, [trips])

  // Visit occurrences grouped by place type — served by the backend across
  // every visible visited place (deriving it from the top-10 most visited
  // list silently dropped every place outside the ranking).
  const placesByType = useMemo(
    () =>
      stats?.place_type_stats.map((s) => ({
        label: formatPlaceType(s.place_type),
        title: placeTypeTitle(s.place_type),
        value: s.count,
      })) ?? [],
    [stats],
  )

  // Activities grouped by month of creation, chronological.
  const activitiesPerMonth = useMemo(() => {
    if (!activities) return []
    const counts = new Map<string, number>()
    for (const activity of activities) {
      const key = activity.created_at.slice(0, 7) // "YYYY-MM"
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const years = new Set([...counts.keys()].map((key) => key.slice(0, 4)))
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, count]) => {
        const [year, month] = key.split('-')
        const label = `${monthFormatter.format(new Date(Number(year), Number(month) - 1))}${years.size > 1 ? ` ${year}` : ''}`
        return { label, value: count }
      })
  }, [activities])

  const maxRegionCount = stats ? Math.max(1, ...stats.region_stats.map((r) => r.count)) : 1

  return (
    <PageShell skeleton="stats" isLoading={isLoading}>
      {!stats ? (
        <>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('stats.title')}</h1>
          <div className="card">
            <p className="text-red-700 dark:text-red-300">{error || t('stats.loadError')}</p>
          </div>
        </>
      ) : (
        <>
      <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('stats.title')}</h1>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <StatCard icon={Compass} value={String(stats.summary.trip_count)} label={t('stats.trips')} tone="primary" />
        <StatCard icon={MapPin} value={String(stats.summary.place_count)} label={t('stats.places')} tone="coral" />
        <StatCard icon={Globe} value={String(stats.region_stats.length)} label={t('stats.regions')} tone="plum" />
        <StatCard icon={Users} value={String(stats.summary.companion_count)} label={t('stats.companions')} tone="amber" />
        <StatCard icon={Briefcase} value={String(stats.summary.active_projects)} label={t('stats.activeProjects')} tone="primary" />
        <StatCard
          icon={Briefcase}
          value={String(stats.summary.completed_projects)}
          label={t('stats.completedProjects')}
          tone="coral"
        />
      </div>

      {/* Charts row: trips per year + places by type */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="card lg:col-span-7">
          <h2 className="font-display text-lg font-bold">{t('stats.tripsByYear')}</h2>
          {tripsPerYear.length === 0 ? (
            <p className="mt-4 text-sm text-muted">{t('stats.chartNoData')}</p>
          ) : (
            <div className="mt-4">
              <BarChart data={tripsPerYear} height={220} orientation="horizontal" tick={tickFill} grid={gridStroke} label={t('stats.tripsByYear')} />
            </div>
          )}
        </section>

        <section className="card lg:col-span-5">
          <h2 className="font-display text-lg font-bold">{t('stats.placesByType')}</h2>
          {placesByType.length === 0 ? (
            <p className="mt-4 text-sm text-muted">{t('stats.chartNoData')}</p>
          ) : (
            <div className="mt-4">
              <DonutChart data={placesByType} label={t('stats.placesByType')} />
            </div>
          )}
        </section>
      </div>

      {/* Activity by month — full width */}
      <section className="card">
        <h2 className="font-display text-lg font-bold">{t('stats.activityByMonth')}</h2>
        {activitiesPerMonth.length === 0 ? (
          <p className="mt-4 text-sm text-muted">{t('stats.chartNoData')}</p>
        ) : (
          <div className="mt-4">
            <AreaChart data={activitiesPerMonth} height={220} tick={tickFill} grid={gridStroke} label={t('stats.activityByMonth')} />
          </div>
        )}
      </section>

      {/* Project progress */}
      <section className="card">
        <h2 className="mb-4 font-display text-lg font-bold">{t('stats.projectProgress')}</h2>
        {stats.project_stats.length === 0 ? (
          <p className="text-sm text-muted">{t('stats.noProjects')}</p>
        ) : (
          <ul className="space-y-4">
            {stats.project_stats.map((project) => (
              <li key={project.project_id}>
                <div className="flex items-baseline justify-between gap-3">
                  <Link to={`/projetos/${project.project_id}`} className="font-medium text-primary hover:underline">
                    {project.project_name}
                  </Link>
                  <span className="text-sm text-muted">
                    {project.total_places > 0
                      ? `${t('projects.progressText', { visited: project.visited_places, total: project.total_places })} · ${Math.round(project.progress_percent)}%`
                      : t('stats.projectNoPlaces')}
                  </span>
                </div>
                {project.total_places > 0 && (
                  <div className="mt-2"><ProgressBar percent={project.progress_percent} label={t('stats.projectProgress')} /></div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Regions */}
      <section className="card">
        <h2 className="mb-4 font-display text-lg font-bold">{t('stats.byRegion')}</h2>
        {stats.region_stats.length === 0 ? (
          <p className="text-sm text-muted">{t('stats.noPlacesVisited')}</p>
        ) : (
          <ul className="space-y-3">
            {stats.region_stats.map((region) => (
              <li key={region.region}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium">{region.region}</span>
                  <span className="text-sm text-muted">{region.count}</span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-pill bg-line">
                  <div
                    className="h-full rounded-pill bg-coral transition-all"
                    style={{ width: `${(region.count / maxRegionCount) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Most visited places */}
      <section className="card">
        <h2 className="mb-4 font-display text-lg font-bold">{t('stats.mostVisited')}</h2>
        {stats.most_visited.length === 0 ? (
          <p className="text-sm text-muted">{t('stats.noPlacesVisited')}</p>
        ) : (
          <ol className="space-y-2">
            {stats.most_visited.map((place, index) => (
              <li key={place.place_id} className="flex items-baseline gap-3">
                <span className="w-6 shrink-0 text-sm font-semibold text-muted">{index + 1}.</span>
                <div className="flex flex-1 flex-wrap items-baseline justify-between gap-2">
                  <p>
                    <Link to={`/lugares/${place.place_id}`} className="font-medium text-primary hover:underline">
                      {place.place_name}
                    </Link>
                    <span className="text-sm text-muted"> [<PlaceTypeLabel type={place.place_type} />]</span>
                  </p>
                  <span className="text-sm text-muted">
                    {place.visit_count} {t(place.visit_count === 1 ? 'units.visit.one' : 'units.visit.other')}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
        </>
      )}
    </PageShell>
  )
}
