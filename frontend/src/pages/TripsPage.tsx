import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Layers, Route } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { api } from '@/api'
import { useApiResource, usePersistentFilters } from '@/hooks/useApiResource'
import { useAuth } from '@/context/AuthContext'
import { TripCard } from '@/components/ui/TripCard'
import { CreateButton } from '@/components/ui/CreateButton'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { PageShell } from '@/components/PageShell'
import { ListResultsShell, ListSearchField, ListSelectField } from '@/components/ui/ListFilters'
import { formatTripTitle } from '@/utils/format'
import { getTripStatus, type TripStatus } from '@/utils/tripStatus'
import type { TripListItem } from '@/types'

type TripSort = 'recent' | 'alpha' | 'startDate'
type TripStatusFilter = 'todas' | TripStatus

interface TripFilters {
  query: string
  sort: TripSort
  status: TripStatusFilter
}

const DEFAULT_FILTERS: TripFilters = { query: '', sort: 'recent', status: 'todas' }

const STATUS_FILTERS: TripStatusFilter[] = ['todas', 'planeada', 'em_curso', 'concluida']

export function TripsPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { data: trips, isLoading, error } = useApiResource<TripListItem[]>(
    () => api.trips.list(),
    [],
    [],
  )
  // Filters survive navigation, scoped per user (shared hook).
  const [filters, setFilters] = usePersistentFilters<TripFilters>('viagens:filters', user?.id, DEFAULT_FILTERS)
  const [immichEnabled, setImmichEnabled] = useState(false)

  useEffect(() => {
    let cancelled = false
    api.immich
      .status()
      .then((res) => {
        if (!cancelled) setImmichEnabled(res.enabled)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const visibleTrips = useMemo(() => {
    const query = filters.query.trim().toLowerCase()
    const filtered = trips.filter((trip) => {
      if (filters.status !== 'todas' && getTripStatus(trip.start_date, trip.end_date) !== filters.status) {
        return false
      }
      if (!query) return true
      const title = formatTripTitle(trip, user).toLowerCase()
      return title.includes(query)
    })
    return [...filtered].sort((a, b) => {
      switch (filters.sort) {
        case 'alpha':
          return formatTripTitle(a, user).localeCompare(formatTripTitle(b, user), 'pt')
        case 'startDate':
          return b.start_date.localeCompare(a.start_date)
        case 'recent':
        default:
          return b.updated_at.localeCompare(a.updated_at)
      }
    })
  }, [trips, filters, user])

  const hasActiveFilters = filters.query.trim() !== '' || filters.status !== 'todas'

  return (
    <PageShell skeleton="list" isLoading={isLoading}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('trips.title')}</h1>
        <div className="flex items-center gap-2">
          {immichEnabled && (
            <Link
              to="/viagens/importar-immich"
              className="btn-outline inline-flex items-center gap-1.5 text-sm"
            >
              <Layers size={15} aria-hidden="true" />
              <span className="hidden sm:inline">{t('immichImport.entryBtn')}</span>
            </Link>
          )}
          <CreateButton to="/viagens/novo" label={t('trips.create')} shortLabel={t('trips.createShort')} />
        </div>
      </div>
      <ErrorBanner message={error} />

      {trips.length === 0 && !error ? (
        <div className="card flex flex-col items-center py-12 text-center">
          <Route size={48} className="text-muted" aria-hidden="true" />
          <h3 className="mt-4 font-display text-lg font-semibold">{t('trips.empty.title')}</h3>
          <p className="mt-1 max-w-sm text-sm text-muted">
            {t('trips.empty.description')}
          </p>
          <Link to="/viagens/novo" className="btn-primary mt-6">
            {t('trips.empty.cta')}
          </Link>
        </div>
      ) : (
        <>
          <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
            <ListSearchField
              className="flex-1"
              id="trips-search"
              label={t('trips.searchLabel')}
              placeholder={t('trips.searchPlaceholder')}
              value={filters.query}
              onChange={(value) => setFilters((prev) => ({ ...prev, query: value }))}
            />
            <ListSelectField<TripSort>
              className="sm:w-56"
              id="trips-sort"
              label={t('trips.sortLabel')}
              value={filters.sort}
              onChange={(value) => setFilters((prev) => ({ ...prev, sort: value }))}
              options={[
                { value: 'recent', label: t('places.sortRecent') },
                { value: 'startDate', label: t('tripEdit.startDateLabel') },
                { value: 'alpha', label: t('places.sortAlpha') },
              ]}
            />
          </div>

          <ListResultsShell
            totalCount={visibleTrips.length}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={() => setFilters(DEFAULT_FILTERS)}
            noResultsMessage={t('trips.noResults')}
            toolbarLeft={
              <nav className="flex flex-wrap gap-2" aria-label={t('trips.filters')}>
                {STATUS_FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    className="chip"
                    data-active={filters.status === f}
                    onClick={() => setFilters((prev) => ({ ...prev, status: f }))}
                  >
                    {t(`trips.filter.${f}`)}
                  </button>
                ))}
              </nav>
            }
          >
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              {visibleTrips.map((trip, i) => (
                <div
                  key={trip.id}
                  className="animate-fade-up"
                  style={{ animationDelay: `${i * 40}ms` }}
                >
                  <TripCard trip={trip} prefs={user} coverUrl={trip.cover_photo_url ?? undefined} />
                </div>
              ))}
            </div>
          </ListResultsShell>
        </>
      )}
    </PageShell>
  )
}
