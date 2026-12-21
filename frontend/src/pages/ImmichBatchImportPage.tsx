import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/api'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import { getErrorMessage } from '@/hooks/useApiResource'
import { PageShell } from '@/components/PageShell'
import { ErrorBanner, AlertBanner } from '@/components/ui/ErrorBanner'
import { DateInput } from '@/components/ui/DateInput'
import { formatDate, formatTripDateRange, toIsoDate } from '@/utils/format'
import type { ImmichAlbumSummary, ImmichStatus, Visibility } from '@/types'

interface StagedPlace {
  id: number
  name: string
  visit_dates: string[]
}

interface StagedTripDraft {
  albumId: string
  albumName: string
  thumbnailUrl: string | null
  assetCount: number
  included: boolean
  title: string
  startDate: string
  endDate: string
  notes: string
  visibility: Visibility
  companionsText: string
  coverImmichAssetId: string | null
  places: StagedPlace[]
  suggestionsLoaded: boolean
}

interface CreationOutcome {
  albumId: string
  title: string
  tripId?: number
  error?: string
}

type Step = 'select' | 'review' | 'done'

function storageKey(userId: number | undefined): string {
  return `percursos:immich-batch-drafts:v1:${userId ?? 'anon'}`
}

function loadLimboDrafts(userId: number | undefined): StagedTripDraft[] {
  if (!userId) return []
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object' && typeof d.albumId === 'string'))
      .map((d) => ({
        albumId: String(d.albumId),
        albumName: String(d.albumName ?? ''),
        thumbnailUrl: typeof d.thumbnailUrl === 'string' ? d.thumbnailUrl : null,
        assetCount: Number(d.assetCount ?? 0),
        included: d.included !== false,
        title: String(d.title ?? ''),
        startDate: String(d.startDate ?? ''),
        endDate: String(d.endDate ?? ''),
        notes: String(d.notes ?? ''),
        visibility: d.visibility === 'private' ? 'private' : 'all',
        companionsText: String(d.companionsText ?? ''),
        coverImmichAssetId: typeof d.coverImmichAssetId === 'string' ? d.coverImmichAssetId : null,
        places: Array.isArray(d.places) ? (d.places as StagedPlace[]) : [],
        suggestionsLoaded: Boolean(d.suggestionsLoaded),
      }))
  } catch {
    return []
  }
}

function saveLimboDrafts(userId: number | undefined, drafts: StagedTripDraft[]): void {
  if (!userId) return
  try {
    if (drafts.length === 0) {
      localStorage.removeItem(storageKey(userId))
    } else {
      localStorage.setItem(storageKey(userId), JSON.stringify(drafts))
    }
  } catch {
    // Ignore storage quota errors
  }
}

function notesToHtml(text: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const escaped = trimmed.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return escaped.split('\n').join('<br>')
}

export function ImmichBatchImportPage() {
  const { user } = useAuth()
  const { t } = useTranslation()

  const [immichStatus, setImmichStatus] = useState<ImmichStatus | null>(null)
  const [albums, setAlbums] = useState<ImmichAlbumSummary[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [step, setStep] = useState<Step>('select')
  const [query, setQuery] = useState('')
  const [onlyUnlinked, setOnlyUnlinked] = useState(true)
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  // Staged drafts kept in "limbo" (localStorage) until explicitly confirmed.
  const [drafts, setDrafts] = useState<StagedTripDraft[]>([])
  const [hydratedUserId, setHydratedUserId] = useState<number | null>(null)
  const [bulkVisibility, setBulkVisibility] = useState<Visibility>('all')
  const [loadingSuggestionAlbumId, setLoadingSuggestionAlbumId] = useState<string | null>(null)
  const [reviewError, setReviewError] = useState('')

  const [isCreating, setIsCreating] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [outcomes, setOutcomes] = useState<CreationOutcome[]>([])

  // Restore any drafts left in limbo for this user.
  useEffect(() => {
    if (!user?.id || hydratedUserId === user.id) return
    const saved = loadLimboDrafts(user.id)
    setDrafts(saved)
    if (saved.length > 0) {
      setStep('review')
    }
    setHydratedUserId(user.id)
  }, [user?.id, hydratedUserId])

  // Keep limbo persisted whenever drafts change after hydration.
  useEffect(() => {
    if (!user?.id || hydratedUserId !== user.id) return
    saveLimboDrafts(user.id, drafts)
  }, [user?.id, hydratedUserId, drafts])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        setIsLoading(true)
        setLoadError('')
        const status = await api.immich.status()
        if (cancelled) return
        setImmichStatus(status)
        if (status.enabled) {
          const list = await api.immich.albums()
          if (cancelled) return
          setAlbums(list)
        }
      } catch (err) {
        if (!cancelled) setLoadError(getErrorMessage(err, t('trip.immichLoadError')))
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [t])

  const stagedAlbumIds = useMemo(() => new Set(drafts.map((d) => d.albumId)), [drafts])

  const filteredAlbums = useMemo(() => {
    const q = query.trim().toLowerCase()
    return albums.filter((a) => {
      if (onlyUnlinked && a.linked_trip_id) return false
      if (!q) return true
      return a.name.toLowerCase().includes(q)
    })
  }, [albums, query, onlyUnlinked])

  const toggleSelect = (albumId: string) => {
    setSelectedIds((prev) =>
      prev.includes(albumId) ? prev.filter((id) => id !== albumId) : [...prev, albumId],
    )
  }

  const handleSelectAllUnlinked = () => {
    const ids = filteredAlbums
      .filter((a) => !a.linked_trip_id && !stagedAlbumIds.has(a.id))
      .map((a) => a.id)
    setSelectedIds(ids)
  }

  const albumToDraft = (album: ImmichAlbumSummary): StagedTripDraft => {
    const rawStart = toIsoDate(album.start_date, user)
    const rawEnd = toIsoDate(album.end_date, user)
    let startDate = ''
    let endDate = ''
    if (rawStart && rawEnd) {
      const [earliest, latest] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart]
      startDate = earliest
      endDate = latest
    } else if (rawStart || rawEnd) {
      startDate = (rawStart ?? rawEnd)!
      endDate = startDate
    }
    return {
      albumId: album.id,
      albumName: album.name,
      thumbnailUrl: album.thumbnail_url,
      assetCount: album.asset_count,
      included: true,
      title: album.name.slice(0, 255),
      startDate,
      endDate,
      notes: album.description?.trim() ?? '',
      visibility: 'all',
      companionsText: '',
      coverImmichAssetId: album.thumbnail_asset_id,
      places: [],
      suggestionsLoaded: false,
    }
  }

  const handlePrepareReview = () => {
    if (selectedIds.length === 0) return
    const selectedSet = new Set(selectedIds)
    const toAdd = albums
      .filter((a) => selectedSet.has(a.id) && !stagedAlbumIds.has(a.id))
      .map(albumToDraft)
    setDrafts((prev) => [...prev, ...toAdd])
    setSelectedIds([])
    setReviewError('')
    setStep('review')
  }

  const updateDraft = (albumId: string, patch: Partial<StagedTripDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.albumId === albumId ? { ...d, ...patch } : d)))
    setReviewError('')
  }

  const removeDraft = (albumId: string) => {
    setDrafts((prev) => prev.filter((d) => d.albumId !== albumId))
  }

  const handleApplyBulkVisibility = () => {
    setDrafts((prev) => prev.map((d) => ({ ...d, visibility: bulkVisibility })))
  }

  const handleLoadDraftSuggestions = async (draft: StagedTripDraft) => {
    if (loadingSuggestionAlbumId) return
    setLoadingSuggestionAlbumId(draft.albumId)
    try {
      const preview = await api.immich.albumPreview(draft.albumId)
      const matchedPlaces: StagedPlace[] = []
      const seenPlaceIds = new Set<number>()
      for (const s of preview.suggested_places) {
        if (s.matched_place_id && !seenPlaceIds.has(s.matched_place_id)) {
          seenPlaceIds.add(s.matched_place_id)
          const effectiveEnd = draft.endDate || draft.startDate
          const validDates = draft.startDate
            ? s.visit_dates.filter((d) => d >= draft.startDate && d <= effectiveEnd)
            : s.visit_dates
          matchedPlaces.push({
            id: s.matched_place_id,
            name: s.matched_place_name ?? s.name,
            visit_dates: validDates,
          })
        }
      }
      const existingNames = draft.companionsText
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean)
      const existingKeys = new Set(existingNames.map((n) => n.toLowerCase()))
      const mergedCompanions = [...existingNames]
      for (const person of preview.suggested_people) {
        if (!existingKeys.has(person.toLowerCase())) {
          existingKeys.add(person.toLowerCase())
          mergedCompanions.push(person)
        }
      }
      updateDraft(draft.albumId, {
        places: matchedPlaces,
        companionsText: mergedCompanions.join(', '),
        suggestionsLoaded: true,
      })
    } catch {
      // Non-fatal: user can still edit manually
    } finally {
      setLoadingSuggestionAlbumId(null)
    }
  }

  const includedDrafts = useMemo(() => drafts.filter((d) => d.included), [drafts])

  const getDraftDateError = (d: StagedTripDraft): string | null => {
    if (!d.startDate) return t('immichImport.missingDate')
    if (d.endDate && d.endDate < d.startDate) return t('immichImport.invalidRange')
    return null
  }

  const hasInvalidIncluded = includedDrafts.some((d) => getDraftDateError(d) !== null)

  const handleConfirmCreate = async () => {
    if (isCreating || includedDrafts.length === 0) return
    if (hasInvalidIncluded) {
      setReviewError(t('immichImport.fixValidation'))
      return
    }
    setReviewError('')
    setIsCreating(true)
    setProgress({ done: 0, total: includedDrafts.length })
    const results: CreationOutcome[] = []
    const createdAlbumIds = new Set<string>()

    for (let i = 0; i < includedDrafts.length; i++) {
      const d = includedDrafts[i]
      const effectiveEnd = d.endDate || d.startDate
      try {
        const trip = await api.trips.create({
          title: d.title.trim() || undefined,
          start_date: d.startDate,
          end_date: effectiveEnd,
          notes: notesToHtml(d.notes),
          companions_text: d.companionsText.trim() || undefined,
          visibility: d.visibility,
          immich_album_id: d.albumId,
          ...(d.coverImmichAssetId ? { cover_immich_asset_id: d.coverImmichAssetId } : {}),
          ...(d.places.length > 0
            ? {
                stops: d.places.map((p) => ({
                  place_id: p.id,
                  visit_dates: p.visit_dates.filter((dt) => dt >= d.startDate && dt <= effectiveEnd),
                })),
              }
            : {}),
        })
        createdAlbumIds.add(d.albumId)
        results.push({ albumId: d.albumId, title: d.title.trim() || d.albumName, tripId: trip.id })
      } catch (err) {
        results.push({
          albumId: d.albumId,
          title: d.title.trim() || d.albumName,
          error: getErrorMessage(err, t('trips.saveError')),
        })
      }
      setProgress({ done: i + 1, total: includedDrafts.length })
    }

    // Remove successfully created drafts from limbo; keep failed or excluded ones.
    setDrafts((prev) => prev.filter((d) => !createdAlbumIds.has(d.albumId)))
    setOutcomes(results)
    setIsCreating(false)
    setStep('done')
    // Refresh albums list in background so linked_trip_id updates if user returns to select.
    api.immich.albums().then(setAlbums).catch(() => {})
  }

  const createdCount = outcomes.filter((o) => o.tripId !== undefined).length
  const failedCount = outcomes.filter((o) => o.error !== undefined).length

  return (
    <PageShell skeleton="list" isLoading={isLoading} className="space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/viagens"
            className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
          >
            <ArrowLeft size={13} aria-hidden="true" />
            {t('trips.back')}
          </Link>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">
            <Layers size={24} className="text-primary" aria-hidden="true" />
            {t('immichImport.title')}
          </h1>
          <p className="mt-1 text-sm text-muted">{t('immichImport.subtitle')}</p>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium">
          <span
            className={`rounded-full px-3 py-1 ${
              step === 'select' ? 'bg-primary text-white' : 'bg-fill text-muted'
            }`}
          >
            {t('immichImport.stepSelect')}
          </span>
          <span
            className={`rounded-full px-3 py-1 ${
              step === 'review' ? 'bg-primary text-white' : 'bg-fill text-muted'
            }`}
          >
            {t('immichImport.stepReview')}
          </span>
          <span
            className={`rounded-full px-3 py-1 ${
              step === 'done' ? 'bg-primary text-white' : 'bg-fill text-muted'
            }`}
          >
            {t('immichImport.stepDone')}
          </span>
        </div>
      </div>

      <ErrorBanner message={loadError} />

      {!immichStatus?.server_configured ? (
        <div className="card p-6 text-sm text-muted">{t('trip.immichUnconfigured')}</div>
      ) : !immichStatus.enabled ? (
        <div className="card flex flex-wrap items-center justify-between gap-4 p-6">
          <p className="text-sm text-muted">{t('trip.immichNeedsKey')}</p>
          <Link to="/definicoes" className="btn-primary">
            {t('trip.immichConfigureLink')}
          </Link>
        </div>
      ) : step === 'select' ? (
        <div className="space-y-4">
          {drafts.length > 0 && (
            <div className="card flex flex-wrap items-center justify-between gap-3 border-primary/40 bg-primary-tint/40 p-4">
              <p className="text-sm font-medium text-ink">
                {t('immichImport.resumeLimbo', { count: drafts.length })}
              </p>
              <button type="button" onClick={() => setStep('review')} className="btn-primary text-xs">
                {t('immichImport.stepReview')} ({drafts.length})
              </button>
            </div>
          )}

          <div className="card space-y-4 p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('trip.immichSearchPlaceholder')}
                  className="input w-full pl-9"
                />
              </div>
              <button
                type="button"
                className="chip"
                data-active={onlyUnlinked}
                onClick={() => setOnlyUnlinked((v) => !v)}
              >
                {t('trip.immichOnlyUnlinked')}
              </button>
              <button type="button" onClick={handleSelectAllUnlinked} className="btn-outline text-xs">
                {t('immichImport.selectAllUnlinked')}
              </button>
              {selectedIds.length > 0 && (
                <button type="button" onClick={() => setSelectedIds([])} className="btn-outline text-xs">
                  {t('immichImport.clearSelection')}
                </button>
              )}
            </div>

            {filteredAlbums.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted">{t('trip.immichNoAlbums')}</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredAlbums.map((album) => {
                  const isSelected = selectedIds.includes(album.id)
                  const isStaged = stagedAlbumIds.has(album.id)
                  const countKey = album.asset_count === 1 ? 'trip.immichCount.one' : 'trip.immichCount.other'
                  return (
                    <button
                      key={album.id}
                      type="button"
                      disabled={isStaged}
                      onClick={() => toggleSelect(album.id)}
                      className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition-all disabled:opacity-60 ${
                        isSelected
                          ? 'border-primary bg-primary-tint/50 ring-1 ring-primary'
                          : 'border-line bg-bg/50 hover:border-primary/40 hover:bg-fill'
                      }`}
                    >
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                          isSelected || isStaged
                            ? 'border-primary bg-primary text-white'
                            : 'border-line bg-surface'
                        }`}
                      >
                        {(isSelected || isStaged) && <Check size={13} aria-hidden="true" />}
                      </span>
                      {album.thumbnail_url ? (
                        <img
                          src={album.thumbnail_url}
                          alt=""
                          loading="lazy"
                          className="h-12 w-12 shrink-0 rounded-xl object-cover"
                        />
                      ) : (
                        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-fill text-muted">
                          <ImageIcon size={18} aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{album.name}</p>
                        <p className="text-xs text-muted">
                          {t(countKey, { count: album.asset_count })}
                          {album.start_date && album.end_date
                            ? ` · ${formatTripDateRange(album.start_date, album.end_date, user)}`
                            : album.start_date
                              ? ` · ${formatDate(album.start_date, user)}`
                              : ''}
                        </p>
                        {isStaged ? (
                          <span className="mt-1 inline-block rounded-full bg-primary-tint px-2 py-0.5 text-[11px] font-medium text-primary">
                            {t('immichImport.inReviewBadge')}
                          </span>
                        ) : album.linked_trip_id ? (
                          <span className="mt-1 inline-block rounded-full border border-line bg-fill px-2 py-0.5 text-[11px] font-medium text-muted">
                            {t('trip.immichAlreadyLinked')}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <span className="text-sm text-muted">
                {t(selectedIds.length === 1 ? 'immichImport.selectedCount.one' : 'immichImport.selectedCount.other', {
                  count: selectedIds.length,
                })}
              </span>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={handlePrepareReview}
                className="btn-primary inline-flex items-center gap-2"
              >
                <HardDrive size={15} aria-hidden="true" />
                {t('immichImport.prepareReview', { count: selectedIds.length })}
              </button>
            </div>
          </div>
        </div>
      ) : step === 'review' ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
            <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{t('immichImport.limboNotice')}</p>
          </div>

          <AlertBanner message={reviewError} />

          {drafts.length === 0 ? (
            <div className="card flex flex-col items-center gap-4 py-10 text-center">
              <p className="text-sm text-muted">{t('immichImport.noDrafts')}</p>
              <button type="button" onClick={() => setStep('select')} className="btn-primary">
                {t('immichImport.backToSelect')}
              </button>
            </div>
          ) : (
            <>
              <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="bulk-visibility" className="text-xs font-medium text-muted">
                    {t('immichImport.bulkVisibility')}:
                  </label>
                  <select
                    id="bulk-visibility"
                    value={bulkVisibility}
                    onChange={(e) => setBulkVisibility(e.target.value as Visibility)}
                    className="input w-auto py-1.5 text-xs"
                  >
                    <option value="all">{t('visibility.optionAll')}</option>
                    <option value="private">{t('visibility.optionPrivate')}</option>
                  </select>
                  <button type="button" onClick={handleApplyBulkVisibility} className="btn-outline px-3 py-1.5 text-xs">
                    {t('immichImport.bulkApply')}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isCreating}
                    onClick={() => setStep('select')}
                    className="btn-outline inline-flex items-center gap-1.5 text-xs"
                  >
                    <Plus size={13} aria-hidden="true" />
                    {t('immichImport.addMoreAlbums')}
                  </button>
                  <button
                    type="button"
                    disabled={isCreating}
                    onClick={() => {
                      setDrafts([])
                      setStep('select')
                    }}
                    className="btn-outline text-xs text-muted hover:text-red-600"
                  >
                    {t('immichImport.discardAll')}
                  </button>
                  <button
                    type="button"
                    disabled={isCreating || includedDrafts.length === 0 || hasInvalidIncluded}
                    onClick={handleConfirmCreate}
                    className="btn-primary inline-flex items-center gap-2 text-xs"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                        {t('immichImport.creating', { done: progress.done, total: progress.total })}
                      </>
                    ) : (
                      <>
                        <Check size={14} aria-hidden="true" />
                        {t('immichImport.confirmCreate', { count: includedDrafts.length })}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                {drafts.map((draft) => {
                  const dateError = draft.included ? getDraftDateError(draft) : null
                  const isLoadingSugg = loadingSuggestionAlbumId === draft.albumId
                  return (
                    <div
                      key={draft.albumId}
                      className={`card space-y-4 p-4 transition-opacity ${
                        draft.included ? '' : 'opacity-60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="checkbox"
                          checked={draft.included}
                          disabled={isCreating}
                          onChange={(e) => updateDraft(draft.albumId, { included: e.target.checked })}
                          aria-label={t('immichImport.includeLabel')}
                          className="h-4 w-4 accent-primary"
                        />
                        {draft.thumbnailUrl ? (
                          <img
                            src={draft.thumbnailUrl}
                            alt=""
                            className="h-11 w-11 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-fill text-muted">
                            <ImageIcon size={16} aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink">{draft.albumName}</p>
                          <p className="text-xs text-muted">
                            {t(draft.assetCount === 1 ? 'trip.immichCount.one' : 'trip.immichCount.other', {
                              count: draft.assetCount,
                            })}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {draft.suggestionsLoaded ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary-tint px-2.5 py-1 text-xs font-medium text-primary">
                              <MapPin size={12} aria-hidden="true" />
                              {t('immichImport.suggestionsLoaded', {
                                places: draft.places.length,
                                people: draft.companionsText ? draft.companionsText.split(',').filter(Boolean).length : 0,
                              })}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isCreating || loadingSuggestionAlbumId !== null}
                              onClick={() => handleLoadDraftSuggestions(draft)}
                              className="btn-outline inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
                            >
                              {isLoadingSugg ? (
                                <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Sparkles size={12} aria-hidden="true" />
                              )}
                              {isLoadingSugg ? t('immichImport.loadingSuggestions') : t('immichImport.loadSuggestions')}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isCreating}
                            onClick={() => removeDraft(draft.albumId)}
                            aria-label={t('immichImport.removeDraft')}
                            className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:bg-red-600/10 hover:text-red-600"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted">
                            {t('tripEdit.titleLabel')}
                          </label>
                          <input
                            type="text"
                            maxLength={255}
                            disabled={isCreating}
                            value={draft.title}
                            onChange={(e) => updateDraft(draft.albumId, { title: e.target.value })}
                            className="input"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted">
                            {t('tripEdit.startDateLabel')}
                          </label>
                          <DateInput
                            value={draft.startDate}
                            onChange={(val) =>
                              updateDraft(draft.albumId, {
                                startDate: val,
                                endDate: !draft.endDate || draft.endDate < val ? val : draft.endDate,
                              })
                            }
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted">
                            {t('tripEdit.endDateLabel')}
                          </label>
                          <DateInput
                            value={draft.endDate}
                            min={draft.startDate || undefined}
                            onChange={(val) => updateDraft(draft.albumId, { endDate: val })}
                          />
                        </div>
                      </div>

                      {dateError && <p className="text-xs font-medium text-red-700 dark:text-red-300">{dateError}</p>}

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted">
                            {t('tripEdit.visibilityLabel')}
                          </label>
                          <select
                            disabled={isCreating}
                            value={draft.visibility}
                            onChange={(e) => updateDraft(draft.albumId, { visibility: e.target.value as Visibility })}
                            className="input"
                          >
                            <option value="all">{t('visibility.optionAll')}</option>
                            <option value="private">{t('visibility.optionPrivate')}</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted">
                            {t('tripEdit.companionsLabel')}
                          </label>
                          <input
                            type="text"
                            maxLength={512}
                            disabled={isCreating}
                            value={draft.companionsText}
                            onChange={(e) => updateDraft(draft.albumId, { companionsText: e.target.value })}
                            placeholder={t('tripEdit.companionsPlaceholder')}
                            className="input"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-muted">
                          {t('tripEdit.notesLabel')}
                        </label>
                        <textarea
                          rows={2}
                          disabled={isCreating}
                          value={draft.notes}
                          onChange={(e) => updateDraft(draft.albumId, { notes: e.target.value })}
                          placeholder={t('notesEditor.placeholder')}
                          className="input min-h-[64px] resize-y"
                        />
                      </div>

                      {draft.places.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {draft.places.map((p) => (
                            <span
                              key={p.id}
                              className="inline-flex items-center gap-1 rounded-full border border-line bg-fill py-0.5 pl-2.5 pr-1 text-xs text-ink"
                            >
                              <MapPin size={11} className="text-primary" aria-hidden="true" />
                              <span>{p.name}</span>
                              <button
                                type="button"
                                disabled={isCreating}
                                onClick={() =>
                                  updateDraft(draft.albumId, {
                                    places: draft.places.filter((x) => x.id !== p.id),
                                  })
                                }
                                aria-label={t('tripStops.remove', { name: p.name })}
                                className="grid h-4 w-4 place-items-center rounded-full text-muted hover:bg-line hover:text-ink"
                              >
                                <X size={10} aria-hidden="true" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="card space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">{t('immichImport.doneTitle')}</h2>
              <p className="text-sm text-muted">
                {t('immichImport.doneSummary', { created: createdCount, failed: failedCount })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {failedCount > 0 && drafts.length > 0 && (
                <button type="button" onClick={() => setStep('review')} className="btn-outline">
                  {t('immichImport.retryFailed')}
                </button>
              )}
              <Link to="/viagens" className="btn-primary">
                {t('immichImport.backToTrips')}
              </Link>
            </div>
          </div>

          <ul className="divide-y divide-line">
            {outcomes.map((item) => (
              <li key={item.albumId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.tripId ? (
                    <CheckCircle2 size={16} className="shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
                  ) : (
                    <AlertCircle size={16} className="shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{item.title}</p>
                    {item.error && <p className="text-xs text-red-700 dark:text-red-300">{item.error}</p>}
                  </div>
                </div>
                {item.tripId && (
                  <Link to={`/viagens/${item.tripId}`} className="text-xs font-medium text-primary hover:underline">
                    {t('immichImport.openTrip')}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </PageShell>
  )
}
