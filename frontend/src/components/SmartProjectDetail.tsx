import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapView, type MapMarker, type MapPolygon } from '@/components/MapView'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import { useTranslation } from '@/i18n'
import {
  isPolygonMode,
  type Project,
  type SmartProjectItem,
  type User,
  type UserDirectoryItem,
} from '@/types'
import {
  formatDate as formatUserDate,
  formatHierarchy,
  formatPlaceType,
  formatTripDateRange,
  formatTripTitle,
  visibilityLabelKey,
} from '@/utils/format'
import type { Geometry } from 'geojson'
import { Calendar, ChevronDown, ChevronUp, Home, MapPin, Repeat, Sparkles } from 'lucide-react'

const VISITED_COLOR = '#f59e0b'
const INITIAL_TRIPS_VISIBLE = 5

interface SmartProjectDetailProps {
  project: Project
  user: User | null
  usersById: Map<number, UserDirectoryItem>
  canEdit: boolean
}

function SmartItemCard({
  item,
  user,
  showTypeAndHierarchy,
}: {
  item: SmartProjectItem
  user: User | null
  showTypeAndHierarchy: boolean
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)

  const hierarchyText = showTypeAndHierarchy ? formatHierarchy(item.hierarchy) : ''
  const visibleTrips = expanded ? item.trips : item.trips.slice(0, INITIAL_TRIPS_VISIBLE)
  const hiddenCount = Math.max(0, item.trips.length - INITIAL_TRIPS_VISIBLE)

  const relationYears =
    item.relation?.year_from && item.relation?.year_to
      ? item.relation.year_from === item.relation.year_to
        ? `${item.relation.year_from}`
        : `${item.relation.year_from}–${item.relation.year_to}`
      : item.relation?.year_from
        ? `${item.relation.year_from}–`
        : item.relation?.year_to
          ? `–${item.relation.year_to}`
          : ''

  return (
    <li className="rounded-2xl border border-line bg-bg/50 p-4 dark:bg-fill/30">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {item.place_id ? (
              <Link
                to={`/lugares/${item.place_id}`}
                className="font-display text-base font-semibold text-ink hover:text-primary hover:underline"
              >
                {item.name}
              </Link>
            ) : (
              <span className="font-display text-base font-semibold text-ink">{item.name}</span>
            )}
            {item.relation && (
              <span className="inline-flex items-center gap-1 rounded-pill bg-primary-tint px-2 py-0.5 text-[11px] font-semibold text-primary">
                {item.relation.kind === 'residence' ? (
                  <Home size={11} aria-hidden="true" />
                ) : (
                  <Repeat size={11} aria-hidden="true" />
                )}
                {t(
                  item.relation.kind === 'residence'
                    ? 'places.relation.residence'
                    : 'places.relation.frequent',
                )}
                {relationYears ? ` (${relationYears})` : ''}
              </span>
            )}
          </div>
          {showTypeAndHierarchy && (
            <p className="mt-0.5 text-xs text-muted">
              <PlaceTypeLabel type={item.place_type} />
              {hierarchyText ? ` · ${hierarchyText}` : ''}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-muted">
          {item.trip_count > 0 && (
            <span className="rounded-pill bg-surface px-2.5 py-1 font-medium text-ink shadow-xs dark:border dark:border-line">
              {t(
                item.trip_count === 1
                  ? 'smartProjects.tripsCount.one'
                  : 'smartProjects.tripsCount.other',
                { count: item.trip_count },
              )}
            </span>
          )}
          {item.last_visited_at && (
            <span className="hidden sm:inline">
              {formatUserDate(item.last_visited_at, user)}
            </span>
          )}
        </div>
      </div>

      {item.trips.length > 0 ? (
        <ul className="mt-3 space-y-1.5 border-t border-line/70 pt-2.5">
          {visibleTrips.map((trip) => (
            <li key={trip.id}>
              <Link
                to={`/viagens/${trip.id}`}
                className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-sm transition-colors hover:bg-surface dark:hover:bg-fill/60"
              >
                <span className="truncate font-medium text-ink">
                  {formatTripTitle(trip, user)}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
                  <Calendar size={12} aria-hidden="true" />
                  {formatTripDateRange(trip.start_date, trip.end_date, user)}
                </span>
              </Link>
            </li>
          ))}
          {hiddenCount > 0 && (
            <li>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-primary hover:underline"
              >
                {expanded ? (
                  <>
                    <ChevronUp size={13} aria-hidden="true" />
                    {t('smartProjects.showLessTrips')}
                  </>
                ) : (
                  <>
                    <ChevronDown size={13} aria-hidden="true" />
                    {t('smartProjects.showMoreTrips', { count: hiddenCount })}
                  </>
                )}
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p className="mt-2.5 border-t border-line/70 pt-2 text-xs text-muted">
          {t('smartProjects.noTripsRelationOnly')}
        </p>
      )}
    </li>
  )
}

export function SmartProjectDetail({
  project,
  user,
  usersById,
  canEdit,
}: SmartProjectDetailProps) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')

  const rules = project.smart_rules
  const data = project.smart_data
  const items = data?.items ?? []
  const groupBy = rules?.group_by ?? 'places'

  const { mapMarkers, mapPolygons } = useMemo(() => {
    const markers: MapMarker[] = []
    const polygons: MapPolygon[] = []
    const mappable = items.filter((i) => i.lat !== null && i.lon !== null)
    const types = mappable.map((i) => i.place_type)
    const usePolygons = isPolygonMode(project.map_mode, types)

    for (const item of mappable) {
      const subtitle =
        item.trip_count > 0
          ? t(
              item.trip_count === 1
                ? 'smartProjects.tripsCount.one'
                : 'smartProjects.tripsCount.other',
              { count: item.trip_count },
            )
          : item.relation
            ? t(
                item.relation.kind === 'residence'
                  ? 'places.relation.residence'
                  : 'places.relation.frequent',
              )
            : ''
      const href = item.place_id ? `/lugares/${item.place_id}` : undefined

      if (usePolygons && item.polygon) {
        polygons.push({
          id: item.place_id ?? item.key,
          geojson: item.polygon as unknown as Geometry,
          title: item.name,
          subtitle,
          href,
          visited: true,
        })
      } else if (item.lat !== null && item.lon !== null) {
        markers.push({
          id: item.place_id ?? item.key,
          lat: item.lat,
          lon: item.lon,
          title: item.name,
          subtitle,
          href,
          color: VISITED_COLOR,
        })
      }
    }
    return { mapMarkers: markers, mapPolygons: polygons }
  }, [items, project.map_mode, t])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        formatHierarchy(item.hierarchy).toLowerCase().includes(q),
    )
  }, [items, query])

  const ruleChips = useMemo(() => {
    if (!rules) return []
    const chips: string[] = []
    chips.push(t(`smartProjects.groupBy.${rules.group_by}`))
    for (const s of rules.scopes) {
      chips.push(`${t(`smartProjects.scopeLevel.${s.level}`)}: ${s.value}`)
    }
    const personLabels: string[] = [
      ...rules.user_ids.map((uid) => usersById.get(uid)?.username ?? `#${uid}`),
      ...rules.companion_names,
    ]
    if (personLabels.length > 0) {
      const sep = rules.person_match === 'all' ? ' + ' : ' / '
      chips.push(personLabels.join(sep))
    }
    if (rules.year_from !== null || rules.year_to !== null) {
      if (rules.year_from !== null && rules.year_to !== null) {
        chips.push(
          rules.year_from === rules.year_to
            ? `${rules.year_from}`
            : `${rules.year_from}–${rules.year_to}`,
        )
      } else if (rules.year_from !== null) {
        chips.push(`≥ ${rules.year_from}`)
      } else if (rules.year_to !== null) {
        chips.push(`≤ ${rules.year_to}`)
      }
    }
    for (const pt of rules.place_types) {
      chips.push(formatPlaceType(pt))
    }
    return chips
  }, [rules, usersById, t])

  const yearsLabel =
    data?.min_year && data?.max_year
      ? data.min_year === data.max_year
        ? `${data.min_year}`
        : `${data.min_year}–${data.max_year}`
      : '—'

  const mapModeLabelKey: Record<Project['map_mode'], string> = {
    points: 'projects.mapPoints',
    polygons: 'projects.mapPolygons',
    auto: 'projects.mapAuto',
  }

  return (
    <>
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
            {project.name}
          </h1>
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-primary-tint px-3 py-1 text-xs font-semibold text-primary">
            <Sparkles size={13} aria-hidden="true" />
            {t('projects.smartBadge')}
          </span>
        </div>

        {project.description && (
          <p className="mt-2 whitespace-pre-line text-ink">{project.description}</p>
        )}

        <p className="mt-3 text-sm text-muted">
          {t('projects.visibility')}: {t(visibilityLabelKey(project.visibility))} · {t('projects.map')}:{' '}
          {t(mapModeLabelKey[project.map_mode])} ·{' '}
          {t('projects.createdBy', { username: project.creator_username })} ·{' '}
          {t('projects.updatedAt')} {formatUserDate(project.updated_at, user)}
        </p>

        {project.participants.length > 0 && (
          <p className="mt-1 text-sm text-muted">
            {t('projects.participants')}: {project.participants.map((u) => u.username).join(', ')}
          </p>
        )}

        {/* Active filter chips */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted">
            {t('smartProjects.activeRulesLabel')}:
          </span>
          {ruleChips.length > 0 ? (
            ruleChips.map((chip, idx) => (
              <span
                key={`${chip}-${idx}`}
                className="rounded-pill border border-line bg-bg/80 px-2.5 py-0.5 text-xs font-medium text-ink dark:bg-fill/40"
              >
                {chip}
              </span>
            ))
          ) : (
            <span className="text-xs text-muted">{t('smartProjects.noRulesSummary')}</span>
          )}
        </div>

        {/* Summary KPIs */}
        <div className="mt-4 grid grid-cols-3 gap-2.5 tabular-nums sm:gap-4">
          <div className="rounded-2xl bg-bg/80 p-3 text-center dark:bg-fill/40">
            <p className="font-display text-xl font-bold text-primary sm:text-2xl">
              {data?.item_count ?? 0}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {t(`smartProjects.kpiLabel.${groupBy}`)}
            </p>
          </div>
          <div className="rounded-2xl bg-bg/80 p-3 text-center dark:bg-fill/40">
            <p className="font-display text-xl font-bold sm:text-2xl">
              {data?.trip_count ?? 0}
            </p>
            <p className="mt-0.5 text-xs text-muted">{t('smartProjects.kpiTrips')}</p>
          </div>
          <div className="rounded-2xl bg-bg/80 p-3 text-center dark:bg-fill/40">
            <p className="font-display text-xl font-bold sm:text-2xl">{yearsLabel}</p>
            <p className="mt-0.5 text-xs text-muted">{t('smartProjects.kpiYears')}</p>
          </div>
        </div>
      </div>

      {(mapMarkers.length > 0 || mapPolygons.length > 0) && (
        <div className="card">
          <h3 className="mb-3 font-display text-lg font-semibold">{t('projects.mapTitle')}</h3>
          <MapView markers={mapMarkers} polygons={mapPolygons} zoomable />
        </div>
      )}

      <div className="card">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="font-display text-lg font-semibold">
            {t('smartProjects.resultsTitle')} ({items.length})
          </h3>
          {items.length > 6 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('smartProjects.searchResultsPlaceholder')}
              className="input w-full sm:w-64"
            />
          )}
        </div>

        {items.length === 0 ? (
          <div className="flex flex-col items-center py-8 text-center">
            <MapPin size={36} strokeWidth={1.5} className="text-muted" aria-hidden="true" />
            <p className="mt-3 font-display font-semibold text-ink">
              {t('smartProjects.emptyTitle')}
            </p>
            <p className="mt-1 max-w-md text-sm text-muted">
              {t('smartProjects.emptyDescription')}
            </p>
            {canEdit && (
              <Link to={`/projetos/${project.id}/editar`} className="btn-secondary mt-4">
                {t('smartProjects.editRules')}
              </Link>
            )}
          </div>
        ) : filteredItems.length === 0 ? (
          <p className="py-4 text-sm text-muted">{t('projects.noResults')}</p>
        ) : (
          <ul className="space-y-3">
            {filteredItems.map((item) => (
              <SmartItemCard
                key={item.key}
                item={item}
                user={user}
                showTypeAndHierarchy={groupBy === 'places'}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  )
}
