import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '@/api'
import { getErrorMessage } from '@/hooks/useApiResource'
import { useDirtyForm } from '@/hooks/useDirtyForm'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import { PlacePicker, type PickedPlace } from '@/components/PlacePicker'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import { PillChecklist } from '@/components/ui/PillChecklist'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { PageShell } from '@/components/PageShell'
import { VisibilitySelect, VisibleUsersField } from '@/components/VisibilityFields'
import { DEFAULT_SMART_RULES, SmartProjectRulesEditor } from '@/components/SmartProjectRulesEditor'
import { formatHierarchy, formatTripDateRange, formatTripTitle } from '@/utils/format'
import { toggleId } from '@/utils/forms'
import type {
  MapMode,
  SavedCompanion,
  SmartFilterOptions,
  SmartProjectRules,
  TripListItem,
  UserDirectoryItem,
  Visibility,
} from '@/types'
import { isPolygonMode } from '@/types'
import { FolderKanban, Search, Sparkles, X } from 'lucide-react'

export function ProjectEditPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const { t, pluralize } = useTranslation()

  const [isSmart, setIsSmart] = useState(false)
  const [smartRules, setSmartRules] = useState<SmartProjectRules>(DEFAULT_SMART_RULES)
  const [smartOptions, setSmartOptions] = useState<SmartFilterOptions | null>(null)
  const [savedCompanions, setSavedCompanions] = useState<SavedCompanion[]>([])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<Visibility>('all')
  const [mapMode, setMapMode] = useState<MapMode>('auto')
  const [places, setPlaces] = useState<PickedPlace[]>([])
  const [allTrips, setAllTrips] = useState<TripListItem[]>([])
  const [tripIds, setTripIds] = useState<number[]>([])
  const [tripSearch, setTripSearch] = useState('')
  const [participantIds, setParticipantIds] = useState<number[]>([])
  const [visibleUserIds, setVisibleUserIds] = useState<number[]>([])
  const [allUsers, setAllUsers] = useState<UserDirectoryItem[]>([])
  const [users, setUsers] = useState<UserDirectoryItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  useDirtyForm(
    { isSmart, smartRules, name, description, visibility, mapMode, places, tripIds, participantIds, visibleUserIds },
    isLoading,
    isSubmitting,
  )

  useEffect(() => {
    // Cancellation guard: a slow response for project A must never
    // repopulate the form after a fast navigation to project B.
    let cancelled = false
    const load = async () => {
      try {
        const [directory, options, companions, tripsList] = await Promise.all([
          api.users.directory(),
          api.projects.smartOptions().catch(() => null),
          api.me.companions().catch(() => []),
          api.trips.list(),
        ])
        if (cancelled) return
        setAllUsers(directory)
        setUsers(directory.filter((u) => u.id !== user?.id))
        setSmartOptions(options)
        setSavedCompanions(companions)
        setAllTrips(tripsList)

        if (isEdit) {
          const project = await api.projects.get(Number(id))
          if (cancelled) return
          setIsSmart(project.is_smart)
          setSmartRules(project.smart_rules ?? DEFAULT_SMART_RULES)
          setName(project.name)
          setDescription(project.description || '')
          setVisibility(project.visibility)
          if (project.is_smart) {
            setMapMode(project.map_mode)
            setPlaces([])
            setTripIds([])
          } else {
            const types = project.places.map((p) => p.place_type)
            setPlaces(
              project.places.map((p) => ({
                id: p.place_id,
                name: p.place_name,
                place_type: p.place_type,
                hierarchy: p.place_hierarchy,
              })),
            )
            setTripIds(project.trips.map((tr) => tr.id))
            // Resolve 'auto' to a concrete mode for the toggle; mixed types
            // stay points (toggle hidden — spec §6.1).
            setMapMode(isPolygonMode(project.map_mode, types) ? 'polygons' : 'points')
          }
          setParticipantIds(project.participants.map((u) => u.id))
          setVisibleUserIds(project.visible_users.map((u) => u.id))
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, t('projectEdit.loadError')))
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    setIsLoading(true)
    setTripSearch('')
    if (!isEdit) {
      setPlaces([])
      setTripIds([])
    }
    load()
    return () => { cancelled = true }
  }, [id, isEdit, user?.id, t])

  const selectedTrips = useMemo(() => {
    const selectedSet = new Set(tripIds)
    return allTrips.filter((tr) => selectedSet.has(tr.id))
  }, [allTrips, tripIds])

  const filteredTrips = useMemo(() => {
    const query = tripSearch.trim().toLowerCase()
    if (!query) return allTrips
    return allTrips.filter((tr) => {
      const title = formatTripTitle(tr, user).toLowerCase()
      const dates = formatTripDateRange(tr.start_date, tr.end_date, user).toLowerCase()
      return title.includes(query) || dates.includes(query) || tr.start_date.includes(query)
    })
  }, [allTrips, tripSearch, user])

  // Mixed place types force points mode and hide the toggle (spec §6.1).
  // For smart projects grouped by an administrative level (countries, regions…),
  // results are homogeneous so polygons/points are always selectable.
  const mixedTypes = isSmart
    ? smartRules.group_by === 'places' && smartRules.place_types.length !== 1
    : new Set(places.map((p) => p.place_type)).size > 1

  const yearsInvalid =
    isSmart &&
    smartRules.year_from !== null &&
    smartRules.year_to !== null &&
    smartRules.year_from > smartRules.year_to

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (yearsInvalid) {
      setError(t('smartProjects.yearsInvalid'))
      return
    }
    setError('')
    setIsSubmitting(true)

    const baseData = {
      name,
      // Send the raw value: `|| undefined` would drop the key and make
      // clearing the description impossible.
      description,
      visibility,
      map_mode: (mixedTypes ? 'points' : mapMode) as MapMode,
      participant_ids: participantIds,
      visible_user_ids: visibility === 'specific' ? visibleUserIds : [],
    }
    const regularLinks = {
      place_ids: places.map((p) => p.id),
      trip_ids: tripIds,
    }

    try {
      const project = isEdit
        ? await api.projects.update(
            Number(id),
            isSmart ? { ...baseData, smart_rules: smartRules } : { ...baseData, ...regularLinks },
          )
        : await api.projects.create(
            isSmart
              ? { ...baseData, is_smart: true, smart_rules: smartRules }
              : { ...baseData, is_smart: false, ...regularLinks },
          )
      navigate(`/projetos/${project.id}`)
    } catch (err) {
      setError(getErrorMessage(err, t('projects.saveError')))
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate(isEdit ? `/projetos/${id}` : '/projetos')
  }

  return (
    <PageShell skeleton="form" isLoading={isLoading} className="space-y-6 pb-6">
      {/* A failed load in edit mode leaves the form blank; rendering it would
          invite saving empty data over the existing project. Show just the error. */}
      {isEdit && error ? (
        <>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('projectEdit.editTitle')}</h1>
          <ErrorBanner message={error} />
        </>
      ) : (
        <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
          {isEdit ? t('projectEdit.editTitle') : t('projectEdit.newTitle')}
        </h1>
        {isEdit && isSmart && (
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-primary-tint px-3 py-1 text-xs font-semibold text-primary">
            <Sparkles size={13} aria-hidden="true" />
            {t('projects.smartBadge')}
          </span>
        )}
      </div>

      <div className="w-full max-w-6xl space-y-4">
        <ErrorBanner message={error} />

        <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Primary content column */}
          <div className="space-y-6 lg:col-span-8">
            <div className="card space-y-5">
              {!isEdit && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setIsSmart(false)}
                    aria-pressed={!isSmart}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      !isSmart
                        ? 'border-primary bg-primary-tint/50 ring-1 ring-primary'
                        : 'border-line bg-bg/50 hover:border-primary/40'
                    }`}
                  >
                    <FolderKanban size={20} className={!isSmart ? 'mt-0.5 shrink-0 text-primary' : 'mt-0.5 shrink-0 text-muted'} aria-hidden="true" />
                    <div>
                      <p className="font-display text-sm font-semibold text-ink">{t('smartProjects.typeNormal')}</p>
                      <p className="mt-0.5 text-xs text-muted">{t('smartProjects.typeNormalDesc')}</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSmart(true)}
                    aria-pressed={isSmart}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                      isSmart
                        ? 'border-primary bg-primary-tint/50 ring-1 ring-primary'
                        : 'border-line bg-bg/50 hover:border-primary/40'
                    }`}
                  >
                    <Sparkles size={20} className={isSmart ? 'mt-0.5 shrink-0 text-primary' : 'mt-0.5 shrink-0 text-muted'} aria-hidden="true" />
                    <div>
                      <p className="font-display text-sm font-semibold text-ink">{t('smartProjects.typeSmart')}</p>
                      <p className="mt-0.5 text-xs text-muted">{t('smartProjects.typeSmartDesc')}</p>
                    </div>
                  </button>
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium" htmlFor="name">{t('projectEdit.nameLabel')}</label>
                <input
                  id="name"
                  type="text"
                  required
                  maxLength={255}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium" htmlFor="description">{t('projectEdit.descriptionLabel')}</label>
                <textarea
                  id="description"
                  rows={5}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="input"
                />
              </div>
            </div>

            {isSmart ? (
              <div className="card">
                <SmartProjectRulesEditor
                  rules={smartRules}
                  onChange={setSmartRules}
                  allUsers={allUsers}
                  savedCompanions={savedCompanions}
                  options={smartOptions}
                />
              </div>
            ) : (
              <>
                <div className="card space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold text-ink">
                        {t('projectEdit.placesLabel')}
                      </h2>
                      <p className="mt-0.5 text-xs text-muted">{t('projectEdit.placesHint')}</p>
                    </div>
                    {places.length > 0 && (
                      <span className="rounded-full border border-line px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted">
                        {places.length} {pluralize(places.length, 'units.place.one', 'units.place.other')}
                      </span>
                    )}
                  </div>

                  <PlacePicker selected={places} onChange={setPlaces} hideSelected />

                  {places.length === 0 ? (
                    <p className="text-sm text-muted">{t('projectEdit.noPlaces')}</p>
                  ) : (
                    <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
                      {places.map((place) => {
                        const hierarchy = formatHierarchy(place.hierarchy)
                        return (
                          <li
                            key={place.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-fill/40"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-ink">{place.name}</p>
                              <p className="truncate text-xs text-muted">
                                {hierarchy && `${hierarchy} · `}
                                <PlaceTypeLabel type={place.place_type} />
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPlaces((prev) => prev.filter((p) => p.id !== place.id))}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-900/30 dark:hover:text-red-300"
                              aria-label={t('projectEdit.removePlaceAria', { name: place.name })}
                            >
                              <X size={16} aria-hidden="true" />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>

                <div className="card space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold text-ink">
                        {t('projectEdit.tripsLabel')}
                      </h2>
                      <p className="mt-0.5 text-xs text-muted">{t('projectEdit.tripsHint')}</p>
                    </div>
                    {tripIds.length > 0 && (
                      <span className="rounded-full border border-line px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted">
                        {tripIds.length} {pluralize(tripIds.length, 'units.trip.one', 'units.trip.other')}
                      </span>
                    )}
                  </div>

                  {selectedTrips.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {selectedTrips.map((trip) => {
                        const label = formatTripTitle(trip, user)
                        return (
                          <span
                            key={trip.id}
                            className="inline-flex items-center gap-1 rounded-full bg-primary-100 py-1 pl-3 pr-1.5 text-sm text-primary-800 dark:bg-primary-900/30 dark:text-primary-200"
                          >
                            <span className="max-w-[220px] truncate">{label}</span>
                            <button
                              type="button"
                              onClick={() => setTripIds((prev) => prev.filter((tid) => tid !== trip.id))}
                              className="ml-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-base leading-none text-primary-600 transition-colors hover:bg-primary-200/60 hover:text-primary-900 dark:text-primary-300 dark:hover:bg-primary-800/60 dark:hover:text-primary-100"
                              aria-label={t('projectEdit.removeTripAria', { name: label })}
                            >
                              ×
                            </button>
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {allTrips.length === 0 ? (
                    <p className="text-sm text-muted">{t('projectEdit.noTrips')}</p>
                  ) : (
                    <>
                      <div className="relative">
                        <Search
                          size={15}
                          aria-hidden="true"
                          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
                        />
                        <input
                          type="search"
                          value={tripSearch}
                          onChange={(e) => setTripSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.preventDefault()
                          }}
                          placeholder={t('projectEdit.tripsSearchPlaceholder')}
                          aria-label={t('projectEdit.tripsSearchAria')}
                          className="input pl-9"
                        />
                      </div>

                      {filteredTrips.length === 0 ? (
                        <p className="text-sm text-muted">{t('projectEdit.noMatchingTrips')}</p>
                      ) : (
                        <div className="max-h-64 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
                          {filteredTrips.map((trip) => {
                            const checked = tripIds.includes(trip.id)
                            const label = formatTripTitle(trip, user)
                            const dates = formatTripDateRange(trip.start_date, trip.end_date, user)
                            return (
                              <label
                                key={trip.id}
                                className={`flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors ${
                                  checked
                                    ? 'bg-primary-tint/40 dark:bg-primary-900/20'
                                    : 'hover:bg-fill/40'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => setTripIds((prev) => toggleId(prev, trip.id))}
                                  className="h-4 w-4 shrink-0 rounded border-line text-primary-600 focus:ring-primary"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium text-ink">{label}</p>
                                  <p className="truncate text-xs tabular-nums text-muted">
                                    {trip.title?.trim() ? `${dates} · ` : ''}
                                    {trip.place_count} {pluralize(trip.place_count, 'units.place.one', 'units.place.other')}
                                  </p>
                                </div>
                              </label>
                            )
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Sticky sidebar settings + actions */}
          <div className="space-y-6 lg:sticky lg:top-6 lg:col-span-4">
            <div className="card space-y-5">
              <div>
                {mixedTypes ? (
                  <div>
                    <label className="mb-1 block text-sm font-medium">{t('projectEdit.mapModeLabel')}</label>
                    <p className="rounded-lg border border-line bg-line/40 px-4 py-2 text-sm text-muted">
                      {t('projectEdit.mapModeMixedTypes')}
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-sm font-medium" htmlFor="map_mode">{t('projectEdit.mapModeLabel')}</label>
                    <select
                      id="map_mode"
                      value={mapMode}
                      onChange={(e) => setMapMode(e.target.value as MapMode)}
                      className="input"
                    >
                      <option value="points">{t('projectEdit.mapModePoints')}</option>
                      <option value="polygons">{t('projectEdit.mapModePolygons')}</option>
                      {(!isEdit || isSmart) && <option value="auto">{t('projectEdit.mapModeAuto')}</option>}
                    </select>
                  </div>
                )}
              </div>

              <div className="border-t border-line pt-5">
                <label className="mb-1 block text-sm font-medium">{t('projectEdit.participantsLabel')}</label>
                <PillChecklist
                  items={users.map((u) => ({ id: u.id, label: u.username }))}
                  selectedIds={participantIds}
                  onToggle={(uid) => setParticipantIds((prev) => toggleId(prev, uid))}
                  emptyMessage={t('projectEdit.noOtherUsers')}
                />
              </div>

              <div className="space-y-4 border-t border-line pt-5">
                <VisibilitySelect prefix="projectEdit" value={visibility} onChange={setVisibility} />

                {visibility === 'specific' && (
                  <VisibleUsersField
                    prefix="projectEdit"
                    users={users}
                    selectedIds={visibleUserIds}
                    onToggle={(uid) => setVisibleUserIds((prev) => toggleId(prev, uid))}
                  />
                )}
              </div>

              <div className="flex flex-col gap-2 border-t border-line pt-5 sm:flex-row lg:flex-col xl:flex-row">
                <button type="submit" disabled={isSubmitting || yearsInvalid} className="btn-primary w-full sm:w-auto lg:w-full xl:flex-1">
                  {isSubmitting ? t('projectEdit.saving') : t('actions.save')}
                </button>
                <button type="button" onClick={handleCancel} className="btn-outline w-full sm:w-auto lg:w-full xl:flex-1">
                  {t('actions.cancel')}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
        </>
      )}
    </PageShell>
  )
}
