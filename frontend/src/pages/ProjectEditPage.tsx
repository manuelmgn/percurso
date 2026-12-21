import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '@/api'
import { getErrorMessage } from '@/hooks/useApiResource'
import { useDirtyForm } from '@/hooks/useDirtyForm'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import { PillChecklist } from '@/components/ui/PillChecklist'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { PageShell } from '@/components/PageShell'
import { VisibilitySelect, VisibleUsersField } from '@/components/VisibilityFields'
import { DEFAULT_SMART_RULES, SmartProjectRulesEditor } from '@/components/SmartProjectRulesEditor'
import { toggleId } from '@/utils/forms'
import type {
  MapMode,
  PlaceType,
  SavedCompanion,
  SmartFilterOptions,
  SmartProjectRules,
  UserDirectoryItem,
  Visibility,
} from '@/types'
import { isPolygonMode } from '@/types'
import { FolderKanban, Sparkles } from 'lucide-react'

export function ProjectEditPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const { t } = useTranslation()

  const [isSmart, setIsSmart] = useState(false)
  const [smartRules, setSmartRules] = useState<SmartProjectRules>(DEFAULT_SMART_RULES)
  const [smartOptions, setSmartOptions] = useState<SmartFilterOptions | null>(null)
  const [savedCompanions, setSavedCompanions] = useState<SavedCompanion[]>([])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<Visibility>('all')
  const [mapMode, setMapMode] = useState<MapMode>('auto')
  const [placeTypes, setPlaceTypes] = useState<PlaceType[]>([])
  const [participantIds, setParticipantIds] = useState<number[]>([])
  const [visibleUserIds, setVisibleUserIds] = useState<number[]>([])
  const [allUsers, setAllUsers] = useState<UserDirectoryItem[]>([])
  const [users, setUsers] = useState<UserDirectoryItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  useDirtyForm(
    { isSmart, smartRules, name, description, visibility, mapMode, participantIds, visibleUserIds },
    isLoading,
    isSubmitting,
  )

  useEffect(() => {
    // Cancellation guard: a slow response for project A must never
    // repopulate the form after a fast navigation to project B.
    let cancelled = false
    const load = async () => {
      try {
        const [directory, options, companions] = await Promise.all([
          api.users.directory(),
          api.projects.smartOptions().catch(() => null),
          api.me.companions().catch(() => []),
        ])
        if (cancelled) return
        setAllUsers(directory)
        setUsers(directory.filter((u) => u.id !== user?.id))
        setSmartOptions(options)
        setSavedCompanions(companions)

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
          } else {
            const types = project.places.map((p) => p.place_type)
            setPlaceTypes(types)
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
    load()
    return () => { cancelled = true }
  }, [id, isEdit, user?.id, t])

  // Mixed place types force points mode and hide the toggle (spec §6.1).
  // For smart projects grouped by an administrative level (countries, regions…),
  // results are homogeneous so polygons/points are always selectable.
  const mixedTypes = isSmart
    ? smartRules.group_by === 'places' && smartRules.place_types.length !== 1
    : new Set(placeTypes).size > 1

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

    try {
      const project = isEdit
        ? await api.projects.update(Number(id), isSmart ? { ...baseData, smart_rules: smartRules } : baseData)
        : await api.projects.create(
            isSmart
              ? { ...baseData, is_smart: true, smart_rules: smartRules }
              : { ...baseData, is_smart: false },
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

            {isSmart && (
              <div className="card">
                <SmartProjectRulesEditor
                  rules={smartRules}
                  onChange={setSmartRules}
                  allUsers={allUsers}
                  savedCompanions={savedCompanions}
                  options={smartOptions}
                />
              </div>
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
