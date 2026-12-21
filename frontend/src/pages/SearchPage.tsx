import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Compass, FolderOpen, MapPin, Search } from 'lucide-react'
import { api } from '@/api'
import { PageShell } from '@/components/PageShell'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { useAuth } from '@/context/AuthContext'
import { useApiResource } from '@/hooks/useApiResource'
import { useTranslation } from '@/i18n'
import { formatHierarchy, formatTripDateRange, formatTripTitle } from '@/utils/format'
import type { Place, ProjectListItem, SearchResult, TripListItem, User } from '@/types'

function PlacesSection({
  title,
  places,
  showCount = false,
}: {
  title: string
  places: Place[]
  showCount?: boolean
}) {
  if (places.length === 0) return null
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
        <MapPin size={17} className="text-plum dark:text-plum-tint" aria-hidden="true" />
        {title}{' '}
        {showCount && (
          <span className="text-sm font-medium tabular-nums text-muted">({places.length})</span>
        )}
      </h3>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {places.map((place) => (
          <Link key={place.id} to={`/lugares/${place.id}`} className="card block">
            <p className="font-display font-semibold text-ink">{place.name}</p>
            <p className="mt-2 text-sm text-muted">
              <PlaceTypeLabel type={place.place_type} />
              {formatHierarchy(place.hierarchy) && ` · ${formatHierarchy(place.hierarchy)}`}
            </p>
          </Link>
        ))}
      </div>
    </section>
  )
}

function TripsSection({
  title,
  trips,
  user,
  showCount = false,
}: {
  title: string
  trips: TripListItem[]
  user: User | null
  showCount?: boolean
}) {
  const { pluralize } = useTranslation()
  if (trips.length === 0) return null
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
        <Compass size={17} className="text-primary" aria-hidden="true" />
        {title}{' '}
        {showCount && (
          <span className="text-sm font-medium tabular-nums text-muted">({trips.length})</span>
        )}
      </h3>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {trips.map((trip) => (
          <Link key={trip.id} to={`/viagens/${trip.id}`} className="card block">
            <p className="font-display font-semibold text-ink">{formatTripTitle(trip, user)}</p>
            <p className="mt-2 text-sm text-muted">
              {formatTripDateRange(trip.start_date, trip.end_date, user)}
              {' · '}
              {trip.place_count} {pluralize(trip.place_count, 'units.place.one', 'units.place.other')}
            </p>
          </Link>
        ))}
      </div>
    </section>
  )
}

function ProjectsSection({
  title,
  projects,
  showCount = false,
}: {
  title: string
  projects: ProjectListItem[]
  showCount?: boolean
}) {
  const { t } = useTranslation()
  if (projects.length === 0) return null
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
        <FolderOpen size={17} className="text-coral" aria-hidden="true" />
        {title}{' '}
        {showCount && (
          <span className="text-sm font-medium tabular-nums text-muted">({projects.length})</span>
        )}
      </h3>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {projects.map((project) => (
          <Link key={project.id} to={`/projetos/${project.id}`} className="card block">
            <p className="font-display font-semibold text-ink">{project.name}</p>
            {project.is_smart ? (
              <p className="mt-2 text-sm text-muted">{t('projects.smartSubtitle')}</p>
            ) : (
              <div className="mt-3">
                <ProgressBar
                  percent={project.progress_percent}
                  heightClass="h-2"
                  roundedClass="rounded-full"
                  fillClass="bg-primary-600"
                />
                <p className="mt-2 text-sm text-muted tabular-nums">
                  {t('search.projectProgress', {
                    visited: project.visited_places,
                    total: project.total_places,
                  })}
                  {' · '}
                  {Math.round(project.progress_percent)}%
                </p>
              </div>
            )}
          </Link>
        ))}
      </div>
    </section>
  )
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  const { t } = useTranslation()
  const q = (searchParams.get('q') || '').trim()

  const { data: featured, isLoading: featuredLoading } = useApiResource<SearchResult>(
    () => api.search.featured(),
    [],
  )

  const [results, setResults] = useState<SearchResult | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // React's autoFocus is unreliable after client-side navigation on mobile,
  // so focus the input explicitly when the page mounts.
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (q.length < 2) {
      setResults(null)
      setError('')
      setIsLoading(false)
      return
    }

    let cancelled = false
    // Debounce the API call so each keystroke doesn't hit /api/search/.
    const timer = window.setTimeout(() => {
      setIsLoading(true)
      setError('')
      api.search
        .query(q)
        .then((data) => {
          if (!cancelled) setResults(data)
        })
        .catch(() => {
          if (!cancelled) setError(t('errors.generic'))
        })
        .finally(() => {
          if (!cancelled) setIsLoading(false)
        })
    }, 300)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [q, t])

  const hasFeatured =
    featured !== null &&
    (featured.places.length > 0 || featured.trips.length > 0 || featured.projects.length > 0)

  const isEmpty =
    results !== null &&
    results.trips.length === 0 &&
    results.projects.length === 0 &&
    results.places.length === 0

  return (
    <PageShell skeleton="search">
      <div className="search-pill w-full">
        <Search size={18} className="shrink-0 text-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={q}
          onChange={(e) =>
            setSearchParams(e.target.value ? { q: e.target.value } : {}, { replace: true })
          }
          placeholder={t('search.placeholder')}
          aria-label={t('search.title')}
          inputMode="search"
          enterKeyHint="search"
          className="w-full bg-transparent text-base text-ink outline-none placeholder:text-muted focus-visible:ring-0 focus-visible:ring-offset-0 dark:placeholder:text-muted"
        />
      </div>

      <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('search.title')}</h1>

      {q.length === 0 ? (
        hasFeatured && featured ? (
          <div className="space-y-8">
            <PlacesSection title={t('search.featuredPlaces')} places={featured.places} />
            <TripsSection title={t('search.featuredTrips')} trips={featured.trips} user={user} />
            <ProjectsSection title={t('search.featuredProjects')} projects={featured.projects} />
          </div>
        ) : !featuredLoading ? (
          <div className="card py-8 text-center">
            <p className="text-sm text-muted">{t('search.queryTooShort')}</p>
          </div>
        ) : null
      ) : q.length < 2 ? (
        <div className="card py-8 text-center">
          <p className="text-sm text-muted">{t('search.queryTooShort')}</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">
            {t('search.resultsFor')} <span className="font-medium text-ink">«{q}»</span>
          </p>
          <ErrorBanner message={error} />

          {isLoading && (
            <div className="card py-8 text-center">
              <p className="text-sm text-muted">{t('search.searching')}</p>
            </div>
          )}

          {!isLoading && !error && isEmpty && (
            <div className="card py-8 text-center">
              <p className="text-sm text-muted">{t('search.noResults', { q })}</p>
            </div>
          )}

          {!isLoading && !error && results && (
            <>
              <TripsSection title={t('nav.trips')} trips={results.trips} user={user} showCount />
              <ProjectsSection title={t('nav.projects')} projects={results.projects} showCount />
              <PlacesSection title={t('nav.places')} places={results.places} showCount />
            </>
          )}
        </>
      )}
    </PageShell>
  )
}
