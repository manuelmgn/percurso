import { useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from '@/i18n'
import { useAuth } from '@/context/AuthContext'
import { api } from '@/api'
import { useApiResource, usePersistentFilters } from '@/hooks/useApiResource'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { CreateButton } from '@/components/ui/CreateButton'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { PageShell } from '@/components/PageShell'
import { ListResultsShell, ListSearchField, ListSelectField } from '@/components/ui/ListFilters'
import { visibilityLabelKey } from '@/utils/format'
import type { ProjectListItem } from '@/types'
import { CircleCheck, Sparkles } from 'lucide-react'

type ProjectSort = 'recent' | 'alpha' | 'progress'
type ProjectStatusFilter = 'todos' | 'ativos' | 'concluidos'

interface ProjectFilters {
  query: string
  sort: ProjectSort
  status: ProjectStatusFilter
}

const DEFAULT_FILTERS: ProjectFilters = { query: '', sort: 'recent', status: 'todos' }

const STATUS_FILTERS: ProjectStatusFilter[] = ['todos', 'ativos', 'concluidos']

function resolveProjectStatusParam(raw: string | null): ProjectStatusFilter | null {
  if (!raw) return null
  const lower = raw.trim().toLowerCase()
  if (lower === 'ativos') return 'ativos'
  if (lower === 'completados' || lower === 'concluidos' || lower === 'concluídos') return 'concluidos'
  if (lower === 'todos') return 'todos'
  return null
}

export function ProjectsPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { data: projects, isLoading, error } = useApiResource<ProjectListItem[]>(
    () => api.projects.list(),
    [],
    [],
  )
  // Filters survive navigation, scoped per user (shared hook).
  const [filters, setFilters] = usePersistentFilters<ProjectFilters>('projetos:filters', user?.id, DEFAULT_FILTERS)
  const [searchParams, setSearchParams] = useSearchParams()
  const tipoParam = resolveProjectStatusParam(searchParams.get('tipo'))
  useEffect(() => {
    if (tipoParam) {
      setFilters({ ...DEFAULT_FILTERS, status: tipoParam })
    }
  }, [tipoParam, setFilters])

  const visibleProjects = useMemo(() => {
    const query = filters.query.trim().toLowerCase()
    const filtered = projects.filter((project) => {
      if (filters.status === 'ativos' && project.is_completed) return false
      if (filters.status === 'concluidos' && !project.is_completed) return false
      if (!query) return true
      return project.name.toLowerCase().includes(query) || (project.description ?? '').toLowerCase().includes(query)
    })
    return [...filtered].sort((a, b) => {
      switch (filters.sort) {
        case 'alpha':
          return a.name.localeCompare(b.name, 'pt')
        case 'progress':
          return b.progress_percent - a.progress_percent || a.name.localeCompare(b.name, 'pt')
        case 'recent':
        default:
          return b.updated_at.localeCompare(a.updated_at)
      }
    })
  }, [projects, filters])

  const hasActiveFilters = filters.query.trim() !== '' || filters.status !== 'todos'

  return (
    <PageShell skeleton="list" isLoading={isLoading}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('projects.title')}</h1>
        <CreateButton to="/projetos/novo" label={t('projects.create')} shortLabel={t('projects.createShort')} />
      </div>
      <ErrorBanner message={error} />

      {projects.length === 0 && !error ? (
        <div className="card flex flex-col items-center py-12 text-center">
          <CircleCheck size={48} strokeWidth={1.5} className="text-muted" aria-hidden="true" />

          <h3 className="mt-4 font-display text-lg font-semibold">{t('projects.empty.title')}</h3>
          <p className="mt-1 max-w-sm text-sm text-muted">
            {t('projects.empty.description')}
          </p>
          <Link to="/projetos/novo" className="btn-primary mt-6">
            {t('projects.empty.cta')}
          </Link>
        </div>
      ) : (
        <>
          <div className="card grid gap-3 p-4 sm:grid-cols-2">
            <ListSearchField
              id="projects-search"
              label={t('projects.searchLabel')}
              placeholder={t('projects.searchPlaceholder')}
              value={filters.query}
              onChange={(value) => setFilters((prev) => ({ ...prev, query: value }))}
            />
            <ListSelectField<ProjectSort>
              id="projects-sort"
              label={t('projects.sortLabel')}
              value={filters.sort}
              onChange={(value) => setFilters((prev) => ({ ...prev, sort: value }))}
              options={[
                { value: 'recent', label: t('places.sortRecent') },
                { value: 'alpha', label: t('places.sortAlpha') },
                { value: 'progress', label: t('projects.progress') },
              ]}
            />
          </div>

          <ListResultsShell
            totalCount={visibleProjects.length}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={() => {
              setFilters(DEFAULT_FILTERS)
              if (searchParams.has('tipo')) setSearchParams({}, { replace: true })
            }}
            noResultsMessage={t('projects.noResults')}
            toolbarLeft={
              <nav className="flex flex-wrap gap-2" aria-label={t('projects.filters')}>
                {STATUS_FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    className="chip"
                    data-active={filters.status === f}
                    onClick={() => {
                      setFilters((prev) => ({ ...prev, status: f }))
                      if (searchParams.has('tipo')) setSearchParams({}, { replace: true })
                    }}
                  >
                    {t(`projects.filter.${f}`)}
                  </button>
                ))}
              </nav>
            }
          >
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleProjects.map((project) => (
                <Link
                  key={project.id}
                  to={`/projetos/${project.id}`}
                  className="card flex h-full flex-col"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-display font-semibold text-ink">
                      {project.name}
                    </p>
                    {project.is_smart ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary-tint px-2 py-1 text-xs font-medium text-primary">
                        <Sparkles size={11} aria-hidden="true" />
                        {t('projects.smartBadge')}
                      </span>
                    ) : project.is_completed ? (
                      <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-700 dark:bg-green-900/20 dark:text-green-300">
                        {t('projects.completedBadge')}
                      </span>
                    ) : null}
                  </div>
                  {project.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted">
                      {project.description}
                    </p>
                  )}
                  <div className="mt-auto pt-4">
                    {project.is_smart ? (
                      <p className="text-xs text-muted">
                        {t('projects.smartSubtitle')} · {t(visibilityLabelKey(project.visibility))}
                      </p>
                    ) : (
                      <>
                        <ProgressBar percent={project.progress_percent} heightClass="h-2" roundedClass="rounded-full" fillClass="bg-primary-600" />
                        <p className="mt-2 text-xs text-muted">
                          {t('projects.progressText', { visited: project.visited_places, total: project.total_places })} · {Math.round(project.progress_percent)}% ·{' '}
                          {t(visibilityLabelKey(project.visibility))}
                        </p>
                      </>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          </ListResultsShell>
        </>
      )}
    </PageShell>
  )
}
