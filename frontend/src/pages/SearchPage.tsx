import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Compass, FolderOpen, MapPin, Search } from 'lucide-react'
import { api } from '@/api'
import { PageShell } from '@/components/PageShell'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import { formatHierarchy, formatTripDateRange, formatTripTitle } from '@/utils/format'
import type { SearchResult } from '@/types'

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { user } = useAuth()
  const { t, pluralize } = useTranslation()
  const q = (searchParams.get('q') || '').trim()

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

      {q.length < 2 ? (
        <div className="card py-8 text-center">
          <p className="text-sm text-muted">
            {t('search.queryTooShort')}
          </p>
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
              <p className="text-sm text-muted">
                {t('search.noResults', { q })}
              </p>
            </div>
          )}

          {!isLoading && !error && results && results.trips.length > 0 && (
            <section className="space-y-3">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                <Compass size={17} className="text-primary" aria-hidden="true" />
                {t('nav.trips')} <span className="text-sm font-medium tabular-nums text-muted">({results.trips.length})</span>
              </h3>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {results.trips.map((trip) => (
                  <Link key={trip.id} to={`/viagens/${trip.id}`} className="card block">
                    <p className="font-display font-semibold text-ink">
                      {formatTripTitle(trip, user)}
                    </p>
                    <p className="mt-2 text-sm text-muted">
                      {formatTripDateRange(trip.start_date, trip.end_date, user)}
                      {' · '}
                      {trip.place_count} {pluralize(trip.place_count, 'units.place.one', 'units.place.other')}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {!isLoading && !error && results && results.projects.length > 0 && (
            <section className="space-y-3">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                <FolderOpen size={17} className="text-coral" aria-hidden="true" />
                {t('nav.projects')} <span className="text-sm font-medium tabular-nums text-muted">({results.projects.length})</span>
              </h3>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {results.projects.map((project) => (
                  <Link key={project.id} to={`/projetos/${project.id}`} className="card block">
                    <p className="font-display font-semibold text-ink">
                      {project.name}
                    </p>
                    <div className="mt-3">
                      <ProgressBar
                        percent={project.progress_percent}
                        heightClass="h-2"
                        roundedClass="rounded-full"
                        fillClass="bg-primary-600"
                      />
                      <p className="mt-2 text-sm text-muted tabular-nums">
                        {t('search.projectProgress', { visited: project.visited_places, total: project.total_places })}
                        {' · '}
                        {Math.round(project.progress_percent)}%
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {!isLoading && !error && results && results.places.length > 0 && (
            <section className="space-y-3">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                <MapPin size={17} className="text-plum dark:text-plum-tint" aria-hidden="true" />
                {t('nav.places')} <span className="text-sm font-medium tabular-nums text-muted">({results.places.length})</span>
              </h3>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {results.places.map((place) => (
                  <Link key={place.id} to={`/lugares/${place.id}`} className="card block">
                    <p className="font-display font-semibold text-ink">
                      {place.name}
                    </p>
                    <p className="mt-2 text-sm text-muted">
                      <PlaceTypeLabel type={place.place_type} />
                      {formatHierarchy(place.hierarchy) && ` · ${formatHierarchy(place.hierarchy)}`}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </PageShell>
  )
}
