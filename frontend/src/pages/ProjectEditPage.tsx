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
import { toggleId } from '@/utils/forms'
import type { MapMode, PlaceType, UserDirectoryItem, Visibility } from '@/types'
import { isPolygonMode } from '@/types'
export function ProjectEditPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const { t } = useTranslation()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<Visibility>('all')
  const [mapMode, setMapMode] = useState<MapMode>('auto')
  const [placeTypes, setPlaceTypes] = useState<PlaceType[]>([])
  const [participantIds, setParticipantIds] = useState<number[]>([])
  const [visibleUserIds, setVisibleUserIds] = useState<number[]>([])
  const [users, setUsers] = useState<UserDirectoryItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  useDirtyForm(
    { name, description, visibility, mapMode, participantIds, visibleUserIds },
    isLoading,
    isSubmitting,
  )

  useEffect(() => {
    // Cancellation guard: a slow response for project A must never
    // repopulate the form after a fast navigation to project B.
    let cancelled = false
    const load = async () => {
      try {
        const allUsers = await api.users.directory()
        if (cancelled) return
        setUsers(allUsers.filter((u) => u.id !== user?.id))

        if (isEdit) {
          const project = await api.projects.get(Number(id))
          if (cancelled) return
          setName(project.name)
          setDescription(project.description || '')
          setVisibility(project.visibility)
          const types = project.places.map((p) => p.place_type)
          setPlaceTypes(types)
          // Resolve 'auto' to a concrete mode for the toggle; mixed types
          // stay points (toggle hidden — spec §6.1).
          setMapMode(isPolygonMode(project.map_mode, types) ? 'polygons' : 'points')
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

  // Mixed place types force points mode and hide the toggle (spec §6.1)
  const mixedTypes = new Set(placeTypes).size > 1

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsSubmitting(true)

    const data = {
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
        ? await api.projects.update(Number(id), data)
        : await api.projects.create(data)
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
      <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{isEdit ? t('projectEdit.editTitle') : t('projectEdit.newTitle')}</h1>

      <div className="card w-full max-w-3xl">
        <ErrorBanner className="mb-4" message={error} />

        <form onSubmit={handleSubmit} className="space-y-4">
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
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="input"
            />
          </div>

          <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
            <VisibilitySelect prefix="projectEdit" value={visibility} onChange={setVisibility} />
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
                  {!isEdit && <option value="auto">{t('projectEdit.mapModeAuto')}</option>}
                </select>
              </div>
            )}
          </div>

          {visibility === 'specific' && (
            <VisibleUsersField
              prefix="projectEdit"
              users={users}
              selectedIds={visibleUserIds}
              onToggle={(uid) => setVisibleUserIds((prev) => toggleId(prev, uid))}
            />
          )}

          <div className="border-t border-line pt-4">
            <label className="mb-1 block text-sm font-medium">{t('projectEdit.participantsLabel')}</label>
            <PillChecklist
              items={users.map((u) => ({ id: u.id, label: u.username }))}
              selectedIds={participantIds}
              onToggle={(uid) => setParticipantIds((prev) => toggleId(prev, uid))}
              emptyMessage={t('projectEdit.noOtherUsers')}
            />
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row">
            <button type="submit" disabled={isSubmitting} className="btn-primary w-full sm:w-auto">
              {isSubmitting ? t('projectEdit.saving') : t('actions.save')}
            </button>
            <button type="button" onClick={handleCancel} className="btn-outline w-full sm:w-auto">
              {t('actions.cancel')}
            </button>
          </div>
        </form>
      </div>
        </>
      )}
    </PageShell>
  )
}
