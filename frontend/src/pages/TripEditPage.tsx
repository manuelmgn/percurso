import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { HardDrive, Image as ImageIcon, Layers, Loader2, MapPin, PenLine, Plus, Star, Users, X } from 'lucide-react'
import { api } from '@/api'
import { getErrorMessage } from '@/hooks/useApiResource'
import { useDirtyForm } from '@/hooks/useDirtyForm'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import type { PickedPlace } from '@/components/PlacePicker'
import { TripStopsEditor } from '@/components/TripStopsEditor'
import { NotesEditor } from '@/components/NotesEditor'
import { InfoTooltip } from '@/components/ui/InfoTooltip'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { DateInput } from '@/components/ui/DateInput'
import { PageShell } from '@/components/PageShell'
import { PillChecklist } from '@/components/ui/PillChecklist'
import { VisibilitySelect, VisibleUsersField } from '@/components/VisibilityFields'
import { TripCreateExtras } from '@/components/TripCreateExtras'
import { ImmichAlbumPickerModal } from '@/components/ImmichGallery'
import { formatDate, formatTripDateRange, toIsoDate } from '@/utils/format'
import { toggleId, parseCompanionsText } from '@/utils/forms'
import type { ImmichAlbumPreview, ImmichAlbumSummary, ImmichPlaceSuggestion, ImmichStatus, ProjectListItem, SavedCompanion, Trip, TripCreationMode, UserDirectoryItem, Visibility } from '@/types'

type CompanionSuggestion =
  | { kind: 'user'; user: UserDirectoryItem }
  | { kind: 'saved'; name: string }
  | { kind: 'create'; name: string }

export function TripEditPage() {
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const presetProjectId = Number(searchParams.get('projeto')) || null

  const [title, setTitle] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [endDateEdited, setEndDateEdited] = useState(false)
  const [notes, setNotes] = useState('')
  const [otherCompanions, setOtherCompanions] = useState<string[]>([])
  const [companionInput, setCompanionInput] = useState('')
  const [savedCompanions, setSavedCompanions] = useState<SavedCompanion[]>([])
  const [visibility, setVisibility] = useState<Visibility>('all')
  const [places, setPlaces] = useState<PickedPlace[]>([])
  const [participantIds, setParticipantIds] = useState<number[]>([])
  const [visibleUserIds, setVisibleUserIds] = useState<number[]>([])
  const [users, setUsers] = useState<UserDirectoryItem[]>([])
  const [companionHighlight, setCompanionHighlight] = useState(0)
  const [companionsOpen, setCompanionsOpen] = useState(false)
  const [projects, setProjects] = useState<ProjectListItem[]>([])
  const [projectIds, setProjectIds] = useState<number[]>(presetProjectId ? [presetProjectId] : [])
  const [externalLinks, setExternalLinks] = useState<string[]>([])
  const [linkDraft, setLinkDraft] = useState('')
  const [pendingPhotos, setPendingPhotos] = useState<File[]>([])
  const [loadedTrip, setLoadedTrip] = useState<Trip | null>(null)
  const [existingPhotosCount, setExistingPhotosCount] = useState(0)
  const [immichStatus, setImmichStatus] = useState<ImmichStatus | null>(null)
  const [creationMode, setCreationMode] = useState<TripCreationMode>(
    !isEdit && user?.default_trip_mode === 'immich' ? 'immich' : 'manual',
  )
  const [isImmichPickerOpen, setIsImmichPickerOpen] = useState(false)
  const [initialImmichAlbumId, setInitialImmichAlbumId] = useState<string | null>(null)
  const [selectedImmichAlbum, setSelectedImmichAlbum] = useState<ImmichAlbumSummary | null>(null)
  const [immichPreview, setImmichPreview] = useState<ImmichAlbumPreview | null>(null)
  const [isLoadingImmichPreview, setIsLoadingImmichPreview] = useState(false)
  const [coverImmichAssetId, setCoverImmichAssetId] = useState<string | null>(null)
  const [dismissedPlaceKeys, setDismissedPlaceKeys] = useState<string[]>([])
  const [addingPlaceKey, setAddingPlaceKey] = useState<string | null>(null)
  const [isAddingAllPlaces, setIsAddingAllPlaces] = useState(false)
  const [placeSuggestionError, setPlaceSuggestionError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  const isDirty = useDirtyForm(
    {
      title, startDate, endDate, notes, otherCompanions, companionInput, visibility,
      places, participantIds, visibleUserIds, projectIds,
      externalLinks, linkDraft, pendingPhotoCount: pendingPhotos.length,
      immichAlbumId: selectedImmichAlbum?.id ?? null,
      coverImmichAssetId,
    },
    isLoading,
    isSubmitting,
  )

  useEffect(() => {
    // Cancellation guard: a slow response for trip A must never repopulate
    // the form after a fast navigation to trip B.
    let cancelled = false
    const load = async () => {
      try {
        const [allUsers, projectList, myCompanions, immich] = await Promise.all([
          api.users.directory(),
          api.projects.list(),
          api.me.companions(),
          api.immich.status().catch(() => null),
        ])
        if (cancelled) return
        setUsers(allUsers.filter((u) => u.id !== user?.id))
        // Smart projects are dynamic and never linked manually to trips.
        setProjects(projectList.filter((p) => !p.is_smart))
        setSavedCompanions(myCompanions)
        setImmichStatus(immich)
        if (!isEdit) {
          setCreationMode(
            immich?.server_configured && user?.default_trip_mode === 'immich' ? 'immich' : 'manual',
          )
        }

        if (isEdit) {
          const tripId = Number(id)
          const [trip, tripPhotos] = await Promise.all([
            api.trips.get(tripId),
            api.photos.list(tripId).catch(() => []),
          ])
          if (cancelled) return
          setLoadedTrip(trip)
          setExistingPhotosCount(tripPhotos.length)
          setTitle(trip.title || '')
          setStartDate(trip.start_date)
          setEndDate(trip.end_date)
          setEndDateEdited(trip.end_date !== trip.start_date)
          setNotes(trip.notes || '')
          setOtherCompanions(parseCompanionsText(trip.companions_text))
          setCompanionInput('')
          setExternalLinks(trip.external_links.map((l) => l.url))
          setLinkDraft('')
          setInitialImmichAlbumId(trip.immich_album_id)
          if (trip.immich_album_id) {
            const albumDetail = immich?.server_configured
              ? await api.immich.tripAlbum(tripId).catch(() => null)
              : null
            if (cancelled) return
            setSelectedImmichAlbum({
              id: trip.immich_album_id,
              name: albumDetail?.name ?? t('trip.immichTitle'),
              asset_count: albumDetail?.asset_count ?? 0,
              thumbnail_asset_id: albumDetail?.assets[0]?.id ?? null,
              thumbnail_url: albumDetail?.assets[0]?.thumbnail_url ?? null,
              start_date: null,
              end_date: null,
            })
          } else {
            setSelectedImmichAlbum(null)
          }
          setVisibility(trip.visibility)
          setPlaces(
            trip.places.map((p) => ({
              id: p.place_id,
              name: p.place_name,
              place_type: p.place_type,
              hierarchy: p.place_hierarchy,
              visit_dates: p.visit_dates ?? [],
            }))
          )
          setParticipantIds(trip.participants.map((u) => u.id))
          setVisibleUserIds(trip.visible_users.map((u) => u.id))
          setProjectIds(trip.projects.map((p) => p.id))
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, t('tripEdit.loadError')))
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    setIsLoading(true)
    load()
    return () => { cancelled = true }
  }, [id, isEdit, user?.id, user?.default_trip_mode, t])

  // Load album preview (thumbnails, EXIF place suggestions, tagged people)
  // whenever an album is picked in Immich creation mode.
  useEffect(() => {
    if (isEdit || !selectedImmichAlbum || !immichStatus?.enabled) {
      setImmichPreview(null)
      setIsLoadingImmichPreview(false)
      return
    }
    let cancelled = false
    setIsLoadingImmichPreview(true)
    setPlaceSuggestionError('')
    api.immich
      .albumPreview(selectedImmichAlbum.id)
      .then((preview) => {
        if (cancelled) return
        setImmichPreview(preview)
        setCoverImmichAssetId((prev) => prev ?? preview.thumbnail_asset_id ?? preview.preview_assets[0]?.id ?? null)
      })
      .catch(() => {
        if (!cancelled) setImmichPreview(null)
      })
      .finally(() => {
        if (!cancelled) setIsLoadingImmichPreview(false)
      })
    return () => {
      cancelled = true
    }
  }, [isEdit, selectedImmichAlbum?.id, immichStatus?.enabled])

  // The ?projeto= preset can change while the create form stays mounted
  // (same route, new query). Re-apply it only while the form is untouched
  // so it never clobbers the user's own project selection.
  useEffect(() => {
    if (isEdit || !presetProjectId || isDirty) return
    setProjectIds((prev) => (prev.includes(presetProjectId) ? prev : [...prev, presetProjectId]))
  }, [isEdit, presetProjectId, isDirty])

  // Unified "Companhia" field: existing users are tagged with an "@" prefix
  // and non-user people are tagged as plain names (saved per user for future
  // suggestions). Typing "@" narrows suggestions to app users only.
  const companions = users.filter((u) => participantIds.includes(u.id))
  const rawCompanionTrimmed = companionInput.trim()
  const isUserOnlyQuery = rawCompanionTrimmed.startsWith('@')
  const companionQuery = (isUserOnlyQuery ? rawCompanionTrimmed.slice(1) : rawCompanionTrimmed).toLowerCase()
  const selectedOtherKeys = new Set(otherCompanions.map((n) => n.toLowerCase()))

  const userSuggestions: CompanionSuggestion[] = users
    .filter(
      (u) =>
        !participantIds.includes(u.id) &&
        (!companionQuery || u.username.toLowerCase().includes(companionQuery))
    )
    .slice(0, isUserOnlyQuery ? 8 : 5)
    .map((u) => ({ kind: 'user', user: u }))

  const savedSuggestions: CompanionSuggestion[] = isUserOnlyQuery
    ? []
    : savedCompanions
        .filter(
          (c) =>
            !selectedOtherKeys.has(c.name.toLowerCase()) &&
            (!companionQuery || c.name.toLowerCase().includes(companionQuery))
        )
        .slice(0, 5)
        .map((c) => ({ kind: 'saved', name: c.name }))

  const suggestions: CompanionSuggestion[] = [...userSuggestions, ...savedSuggestions]
  const cleanNewName = !isUserOnlyQuery ? rawCompanionTrimmed.replace(/,/g, '').trim().slice(0, 100) : ''
  if (
    cleanNewName &&
    !selectedOtherKeys.has(cleanNewName.toLowerCase()) &&
    !savedSuggestions.some((s) => s.kind === 'saved' && s.name.toLowerCase() === cleanNewName.toLowerCase())
  ) {
    suggestions.push({ kind: 'create', name: cleanNewName })
  }

  const addOtherCompanion = (rawName: string) => {
    const cleaned = rawName.trim().slice(0, 100)
    if (!cleaned) return
    setOtherCompanions((prev) =>
      prev.some((n) => n.toLowerCase() === cleaned.toLowerCase()) ? prev : [...prev, cleaned]
    )
  }

  const pickCompanionSuggestion = (item: CompanionSuggestion | undefined) => {
    if (!item) return
    if (item.kind === 'user') {
      setParticipantIds((prev) => (prev.includes(item.user.id) ? prev : [...prev, item.user.id]))
    } else {
      addOtherCompanion(item.name)
    }
    setCompanionInput('')
    setCompanionHighlight(0)
    setCompanionsOpen(false)
  }

  // Free-text notes (create mode) become simple HTML so the trip page renders
  // them like editor content; kept minimal so sanitisation is trivial.
  const notesToHtml = (text: string): string | undefined => {
    const trimmed = text.trim()
    if (!trimmed) return undefined
    const escaped = trimmed.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return escaped.split('\n').join('<br>')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!startDate) {
      setError(t('tripEdit.invalidDate'))
      return
    }
    if (endDate && endDate < startDate) {
      setError(t('tripEdit.endBeforeStart'))
      return
    }
    // Include a typed-but-unsubmitted link so clicking Save directly never
    // silently drops it.
    let finalLinks = externalLinks
    if (linkDraft.trim()) {
      const url = linkDraft.trim()
      let parsed: URL | null = null
      try {
        const candidate = new URL(url)
        if (candidate.protocol === 'http:' || candidate.protocol === 'https:') {
          parsed = candidate
        }
      } catch {
        parsed = null
      }
      if (!parsed) {
        setError(t('trip.linkErrorInvalid'))
        return
      }
      if (externalLinks.length >= 3) {
        setError(t('trip.linkErrorMax'))
        return
      }
      const dedupKey = (raw: string) => {
        try {
          const u = new URL(raw)
          return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`
        } catch {
          return raw.replace(/\/+$/, '')
        }
      }
      const key = dedupKey(url)
      if (!externalLinks.some((l) => dedupKey(l) === key)) {
        finalLinks = [...externalLinks, url]
      }
    }

    setIsSubmitting(true)

    // Merge any unconfirmed text left in the companion input so typing a name
    // and clicking Save without pressing Enter never silently drops it.
    let finalParticipantIds = participantIds
    let finalOtherCompanions = otherCompanions
    const pendingTrimmed = companionInput.trim()
    if (pendingTrimmed) {
      if (pendingTrimmed.startsWith('@')) {
        const matched = users.find((u) => u.username.toLowerCase() === pendingTrimmed.slice(1).toLowerCase())
        if (matched && !finalParticipantIds.includes(matched.id)) {
          finalParticipantIds = [...finalParticipantIds, matched.id]
        }
      } else {
        finalOtherCompanions = parseCompanionsText([...otherCompanions, pendingTrimmed].join(','))
      }
    }

    // Drop visit days left outside the (possibly edited) trip range.
    const effectiveEnd = endDate || startDate
    const data = {
      title: title.trim() || undefined,
      start_date: startDate,
      end_date: effectiveEnd,
      // In edit mode send the raw value: `|| undefined` would drop the key
      // and make clearing notes/companions impossible.
      notes: isEdit ? notes : notesToHtml(notes),
      companions_text: finalOtherCompanions.join(', '),
      visibility,
      stops: places.map((p) => ({
        place_id: p.id,
        visit_dates: (p.visit_dates ?? []).filter((d) => d >= startDate && d <= effectiveEnd),
      })),
      project_ids: projectIds,
      participant_ids: finalParticipantIds,
      visible_user_ids: visibility === 'specific' ? visibleUserIds : [],
      ...(isEdit || finalLinks.length > 0
        ? { external_links: finalLinks.map((url) => ({ url })) }
        : {}),
      ...(isEdit
        ? selectedImmichAlbum && selectedImmichAlbum.id !== initialImmichAlbumId
          ? { immich_album_id: selectedImmichAlbum.id }
          : !selectedImmichAlbum && initialImmichAlbumId
            ? { clear_immich_album: true }
            : {}
        : selectedImmichAlbum
          ? {
              immich_album_id: selectedImmichAlbum.id,
              ...(coverImmichAssetId ? { cover_immich_asset_id: coverImmichAssetId } : {}),
            }
          : {}),
    }

    try {
      const trip = isEdit
        ? await api.trips.update(Number(id), data)
        : await api.trips.create(data)
      if (!isEdit && pendingPhotos.length > 0) {
        try {
          await api.photos.upload(trip.id, pendingPhotos)
        } catch {
          // Trip already exists: navigate to it with a warning instead of
          // leaving the user on the create form where retrying would duplicate it.
          navigate(`/viagens/${trip.id}`, {
            state: { warning: t('tripEdit.photosPartialError') },
          })
          return
        }
      }
      navigate(`/viagens/${trip.id}`)
    } catch (err) {
      setError(getErrorMessage(err, t('trips.saveError')))
      setIsSubmitting(false)
    }
  }

  const handleSelectImmichAlbum = (album: ImmichAlbumSummary) => {
    const previousDescription = selectedImmichAlbum?.description?.trim() ?? ''
    setSelectedImmichAlbum(album)
    setCoverImmichAssetId(album.thumbnail_asset_id ?? null)
    setDismissedPlaceKeys([])
    setPlaceSuggestionError('')
    setTitle(album.name.slice(0, 255))

    const rawStart = toIsoDate(album.start_date, user)
    const rawEnd = toIsoDate(album.end_date, user)
    if (rawStart && rawEnd) {
      const [earliest, latest] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart]
      setStartDate(earliest)
      setEndDate(latest)
      setEndDateEdited(latest !== earliest)
    } else if (rawStart || rawEnd) {
      const single = (rawStart ?? rawEnd)!
      setStartDate(single)
      setEndDate(single)
      setEndDateEdited(false)
    }

    const nextDescription = album.description?.trim() ?? ''
    if (nextDescription) {
      setNotes(nextDescription)
    } else if (previousDescription && notes.trim() === previousDescription) {
      setNotes('')
    }
  }

  const placeSuggestionKey = (s: ImmichPlaceSuggestion) =>
    `${s.name.toLowerCase()}|${(s.country ?? '').toLowerCase()}`

  const filterVisitDatesToTrip = (dates: string[]): string[] => {
    if (!startDate) return dates
    const effectiveEnd = endDate || startDate
    return dates.filter((d) => d >= startDate && d <= effectiveEnd)
  }

  const addSuggestedPlace = async (suggestion: ImmichPlaceSuggestion) => {
    const key = placeSuggestionKey(suggestion)
    setPlaceSuggestionError('')
    setAddingPlaceKey(key)
    try {
      const visitDates = filterVisitDatesToTrip(suggestion.visit_dates)
      if (suggestion.matched_place_id) {
        const matchedId = suggestion.matched_place_id
        setPlaces((prev) =>
          prev.some((p) => p.id === matchedId)
            ? prev
            : [
                ...prev,
                {
                  id: matchedId,
                  name: suggestion.matched_place_name ?? suggestion.name,
                  place_type: suggestion.matched_place_type ?? 'vila/cidade',
                  hierarchy: suggestion.matched_place_hierarchy,
                  visit_dates: visitDates,
                },
              ],
        )
        return
      }
      const results = await api.places.search(suggestion.query || suggestion.name)
      const best = results[0]
      if (!best) {
        setPlaceSuggestionError(t('tripEdit.immichPlaceNotFound', { name: suggestion.name }))
        return
      }
      const imported = await api.places.import(best)
      setPlaces((prev) =>
        prev.some((p) => p.id === imported.id)
          ? prev
          : [
              ...prev,
              {
                id: imported.id,
                name: imported.name,
                place_type: imported.place_type,
                hierarchy: imported.hierarchy,
                visit_dates: visitDates,
              },
            ],
      )
    } catch (err) {
      setPlaceSuggestionError(getErrorMessage(err, t('placePicker.importError')))
    } finally {
      setAddingPlaceKey(null)
    }
  }

  const remainingPlaceSuggestions = (immichPreview?.suggested_places ?? []).filter((s) => {
    const key = placeSuggestionKey(s)
    if (dismissedPlaceKeys.includes(key)) return false
    if (s.matched_place_id && places.some((p) => p.id === s.matched_place_id)) return false
    if (places.some((p) => p.name.toLowerCase() === s.name.toLowerCase())) return false
    return true
  })

  const handleAddAllSuggestedPlaces = async () => {
    if (isAddingAllPlaces || addingPlaceKey) return
    setIsAddingAllPlaces(true)
    try {
      for (const suggestion of remainingPlaceSuggestions) {
        await addSuggestedPlace(suggestion)
      }
    } finally {
      setIsAddingAllPlaces(false)
    }
  }

  const remainingPeopleSuggestions = (immichPreview?.suggested_people ?? []).filter((name) => {
    const cf = name.toLowerCase()
    if (otherCompanions.some((n) => n.toLowerCase() === cf)) return false
    if (companions.some((u) => u.username.toLowerCase() === cf)) return false
    return true
  })

  const addSuggestedPerson = (name: string) => {
    const matchedUser = users.find((u) => u.username.toLowerCase() === name.toLowerCase())
    if (matchedUser) {
      setParticipantIds((prev) => (prev.includes(matchedUser.id) ? prev : [...prev, matchedUser.id]))
    } else {
      addOtherCompanion(name)
    }
  }

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart)
    if (nextStart && (!endDate || !endDateEdited || endDate < nextStart)) {
      setEndDate(nextStart)
    }
  }

  const handleEndDateChange = (nextEnd: string) => {
    setEndDate(nextEnd)
    setEndDateEdited(Boolean(nextEnd) && nextEnd !== startDate)
  }

  const handleCancel = () => {
    navigate(isEdit ? `/viagens/${id}` : '/viagens')
  }

  return (
    <PageShell skeleton="form" isLoading={isLoading} className="space-y-6 pb-6">
      {/* A failed load in edit mode leaves the form blank; rendering it would
          invite saving empty data over the existing trip. Show just the error. */}
      {isEdit && error ? (
        <>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('tripEdit.editTitle')}</h1>
          <ErrorBanner message={error} />
        </>
      ) : (
        <>
      <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{isEdit ? t('tripEdit.editTitle') : t('tripEdit.newTitle')}</h1>

      <div className="w-full max-w-6xl space-y-4">
        <ErrorBanner message={error} />

        <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="space-y-6 lg:col-span-8">
            <div className="card space-y-5">
          {!isEdit && immichStatus?.server_configured && (
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setCreationMode('manual')}
                aria-pressed={creationMode === 'manual'}
                className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                  creationMode === 'manual'
                    ? 'border-primary bg-primary-tint/50 ring-1 ring-primary'
                    : 'border-line bg-bg/50 hover:border-primary/40'
                }`}
              >
                <PenLine
                  size={20}
                  className={creationMode === 'manual' ? 'mt-0.5 shrink-0 text-primary' : 'mt-0.5 shrink-0 text-muted'}
                  aria-hidden="true"
                />
                <div>
                  <p className="font-display text-sm font-semibold text-ink">{t('tripEdit.modeManual')}</p>
                  <p className="mt-0.5 text-xs text-muted">{t('tripEdit.modeManualDesc')}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setCreationMode('immich')}
                aria-pressed={creationMode === 'immich'}
                className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors ${
                  creationMode === 'immich'
                    ? 'border-primary bg-primary-tint/50 ring-1 ring-primary'
                    : 'border-line bg-bg/50 hover:border-primary/40'
                }`}
              >
                <HardDrive
                  size={20}
                  className={creationMode === 'immich' ? 'mt-0.5 shrink-0 text-primary' : 'mt-0.5 shrink-0 text-muted'}
                  aria-hidden="true"
                />
                <div>
                  <p className="font-display text-sm font-semibold text-ink">{t('tripEdit.modeImmich')}</p>
                  <p className="mt-0.5 text-xs text-muted">{t('tripEdit.modeImmichDesc')}</p>
                </div>
              </button>
            </div>
          )}

          {!isEdit && creationMode === 'immich' && immichStatus?.server_configured && (
            <div className="rounded-2xl border border-line bg-bg/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <HardDrive size={15} className="text-primary" aria-hidden="true" />
                  {t('tripEdit.immichModeTitle')}
                </span>
                {immichStatus.enabled && (
                  <Link
                    to="/viagens/importar-immich"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Layers size={13} aria-hidden="true" />
                    {t('tripEdit.immichBatchLink')}
                  </Link>
                )}
              </div>

              {selectedImmichAlbum ? (
                <div className="space-y-3">
                <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5">
                  {selectedImmichAlbum.thumbnail_url ? (
                    <img
                      src={selectedImmichAlbum.thumbnail_url}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-fill text-muted">
                      <ImageIcon size={18} aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{selectedImmichAlbum.name}</p>
                    {selectedImmichAlbum.asset_count > 0 && (
                      <p className="text-xs text-muted">
                        {t(selectedImmichAlbum.asset_count === 1 ? 'trip.immichCount.one' : 'trip.immichCount.other', {
                          count: selectedImmichAlbum.asset_count,
                        })}
                        {selectedImmichAlbum.start_date && selectedImmichAlbum.end_date
                          ? ` · ${formatTripDateRange(selectedImmichAlbum.start_date, selectedImmichAlbum.end_date, user)}`
                          : selectedImmichAlbum.start_date
                            ? ` · ${formatDate(selectedImmichAlbum.start_date, user)}`
                            : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {immichStatus.enabled && (
                      <button
                        type="button"
                        onClick={() => setIsImmichPickerOpen(true)}
                        className="btn-outline px-2.5 py-1 text-xs"
                      >
                        {t('trip.immichChange')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedImmichAlbum(null)
                        setCoverImmichAssetId(null)
                        setImmichPreview(null)
                      }}
                      aria-label={t('trip.immichUnlink')}
                      className="grid h-7 w-7 place-items-center rounded-full text-muted transition-colors hover:bg-red-600/10 hover:text-red-600"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isLoadingImmichPreview ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted">
                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    {t('tripEdit.immichLoadingPreview')}
                  </p>
                ) : immichPreview && immichPreview.preview_assets.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs text-muted">{t('tripEdit.immichCoverHint')}</p>
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                      {immichPreview.preview_assets.slice(0, 6).map((asset) => {
                        const isCover = asset.id === coverImmichAssetId
                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => setCoverImmichAssetId(asset.id)}
                            aria-pressed={isCover}
                            aria-label={isCover ? t('tripEdit.immichCoverSelected') : t('tripEdit.immichSelectAsCover')}
                            className={`group relative aspect-square overflow-hidden rounded-xl border transition-all ${
                              isCover
                                ? 'border-primary ring-2 ring-primary'
                                : 'border-line hover:border-primary/50'
                            }`}
                          >
                            <img
                              src={asset.thumbnail_url}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                            <span
                              className={`absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full transition-opacity ${
                                isCover
                                  ? 'bg-primary text-white opacity-100 shadow'
                                  : 'bg-black/55 text-white opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              <Star size={11} className={isCover ? 'fill-current' : ''} aria-hidden="true" />
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
                </div>
              ) : !immichStatus.enabled ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <p>{t('trip.immichNeedsKey')}</p>
                  <Link to="/ajustes" className="font-medium text-primary hover:underline">
                    {t('trip.immichConfigureLink')}
                  </Link>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted">{t('tripEdit.immichModePrompt')}</p>
                  <button
                    type="button"
                    onClick={() => setIsImmichPickerOpen(true)}
                    className="btn-primary inline-flex items-center gap-1.5 text-xs"
                  >
                    <HardDrive size={14} aria-hidden="true" />
                    {t('tripEdit.immichModeChoose')}
                  </button>
                </div>
              )}
            </div>
          )}

          <div>
            <div className="mb-1 flex items-center gap-2">
              <label className="block text-sm font-medium" htmlFor="title">{t('tripEdit.titleLabel')}</label>
              <InfoTooltip text={t('tripEdit.titleHint')} />
            </div>
            <input
              id="title"
              type="text"
              maxLength={255}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                startDate
                  ? `${t('trips.fallbackTitle')} ${formatTripDateRange(startDate, endDate || startDate, user)}`
                  : t('tripEdit.titlePlaceholder')
              }
              className="input"
            />
          </div>

          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="start_date">{t('tripEdit.startDateLabel')}</label>
              <DateInput id="start_date" required value={startDate} onChange={handleStartDateChange} />
            </div>
            <div>
              <div className="mb-1 flex items-center gap-2">
                <label className="block text-sm font-medium" htmlFor="end_date">{t('tripEdit.endDateLabel')}</label>
                <InfoTooltip text={t('tripEdit.endDateHint')} />
              </div>
              <DateInput id="end_date" value={endDate} min={startDate || undefined} onChange={handleEndDateChange} />
            </div>
          </div>

          <div className="border-t border-line pt-5">
            <div className="mb-1 flex items-center gap-2">
              <label className="block text-sm font-medium">{t('tripEdit.placesLabel')}</label>
              <InfoTooltip text={t('tripStops.hint')} />
            </div>
            {!isEdit && remainingPlaceSuggestions.length > 0 && (
              <div className="mb-3 rounded-2xl border border-line bg-bg/50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
                    <MapPin size={13} className="text-primary" aria-hidden="true" />
                    {t('tripEdit.immichSuggestedPlaces')}
                  </span>
                  {remainingPlaceSuggestions.length > 1 && (
                    <button
                      type="button"
                      disabled={isAddingAllPlaces || addingPlaceKey !== null}
                      onClick={handleAddAllSuggestedPlaces}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {isAddingAllPlaces ? t('tripEdit.immichPlaceAdding') : t('tripEdit.immichAddAllPlaces')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {remainingPlaceSuggestions.map((s) => {
                    const key = placeSuggestionKey(s)
                    const isAdding = addingPlaceKey === key
                    return (
                      <span
                        key={key}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-1 pl-2.5 pr-1 text-xs text-ink"
                      >
                        <button
                          type="button"
                          disabled={addingPlaceKey !== null || isAddingAllPlaces}
                          onClick={() => addSuggestedPlace(s)}
                          className="inline-flex items-center gap-1 font-medium hover:text-primary disabled:opacity-50"
                        >
                          {isAdding ? (
                            <Loader2 size={11} className="animate-spin text-primary" aria-hidden="true" />
                          ) : (
                            <Plus size={11} className="text-primary" aria-hidden="true" />
                          )}
                          <span>{s.matched_place_name ?? s.name}</span>
                          {s.visit_dates.length > 0 && (
                            <span className="text-[11px] font-normal text-muted">
                              ({s.visit_dates.length}d)
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isAdding}
                          onClick={() => setDismissedPlaceKeys((prev) => [...prev, key])}
                          aria-label={t('tripStops.remove', { name: s.name })}
                          className="grid h-5 w-5 place-items-center rounded-full text-muted hover:bg-fill hover:text-ink"
                        >
                          <X size={11} aria-hidden="true" />
                        </button>
                      </span>
                    )
                  })}
                </div>
                {placeSuggestionError && (
                  <p className="text-xs text-red-700 dark:text-red-300">{placeSuggestionError}</p>
                )}
              </div>
            )}
            <TripStopsEditor stops={places} onChange={setPlaces} startDate={startDate} endDate={endDate} />
          </div>

          <div className="border-t border-line pt-5">
            <label className="mb-1 block text-sm font-medium" htmlFor={isEdit ? undefined : 'notes'}>{t('tripEdit.notesLabel')}</label>
            {isEdit ? (
              <NotesEditor value={notes} onChange={setNotes} />
            ) : (
              <textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('notesEditor.placeholder')}
                rows={5}
                className="w-full min-h-[120px] resize-y rounded-2xl border border-line bg-surface px-4 py-3 text-base text-ink placeholder:text-muted transition-colors focus:border-primary/50 focus:ring-4 focus:ring-primary/10 focus:outline-none md:text-sm"
              />
            )}
          </div>

          <div className="border-t border-line pt-5">
          <TripCreateExtras
            trip={isEdit ? loadedTrip : null}
            onTripUpdate={isEdit ? setLoadedTrip : undefined}
            existingPhotosCount={existingPhotosCount}
            onExistingPhotosCountChange={setExistingPhotosCount}
            links={externalLinks}
            onLinksChange={setExternalLinks}
            linkDraft={linkDraft}
            onLinkDraftChange={setLinkDraft}
            photos={pendingPhotos}
            onPhotosChange={setPendingPhotos}
            immichStatus={immichStatus}
            immichAlbum={selectedImmichAlbum}
            onImmichAlbumChange={setSelectedImmichAlbum}
            hideImmich={!isEdit && creationMode === 'immich'}
          />
          </div>
            </div>
          </div>

          <div className="space-y-6 lg:sticky lg:top-6 lg:col-span-4">
            <div className="card space-y-5">
          <div>
            <label className="mb-1 block text-sm font-medium">{t('tripEdit.projectsLabel')}</label>
            {projects.length === 0 ? (
              <p className="text-sm text-muted">{t('tripEdit.noProjectsAvailable')}</p>
            ) : (
              <PillChecklist
                items={projects.map((p) => ({ id: p.id, label: p.name }))}
                selectedIds={projectIds}
                onToggle={(pid) => setProjectIds((prev) => toggleId(prev, pid))}
                emptyMessage={t('tripEdit.noProjectsAvailable')}
              />
            )}
          </div>

          <div className="border-t border-line pt-5">
            <div className="mb-1 flex items-center gap-2">
              <label className="block text-sm font-medium" htmlFor="companions">{t('tripEdit.companionsLabel')}</label>
              <InfoTooltip text={t('tripEdit.companionsHint')} align="end" />
            </div>
            <div className="relative">
              <div
                className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-surface px-3 py-1.5 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 dark:focus-within:ring-offset-bg"
                onBlur={(e) => {
                  // Close the dropdown unless focus moved to one of its
                  // options (option mousedown keeps focus inside).
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setCompanionHighlight(0)
                    setCompanionsOpen(false)
                  }
                }}
              >
                {companions.map((u) => (
                  <span
                    key={`user-${u.id}`}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-100 py-1 pl-3 pr-1 text-sm text-primary-800 dark:border-primary/40 dark:bg-primary-900/30 dark:text-primary-200"
                  >
                    @{u.username}
                    <button
                      type="button"
                      onClick={() => setParticipantIds((prev) => prev.filter((x) => x !== u.id))}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-base leading-none text-primary-700/70 transition-colors hover:bg-primary-100 hover:text-primary-900 dark:text-primary-300/70 dark:hover:bg-primary-900/50 dark:hover:text-primary-100"
                      aria-label={t('tripEdit.removeCompanion', { name: `@${u.username}` })}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {otherCompanions.map((name) => (
                  <span
                    key={`other-${name.toLowerCase()}`}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-fill py-1 pl-3 pr-1 text-sm text-ink"
                  >
                    {name}
                    <button
                      type="button"
                      onClick={() => setOtherCompanions((prev) => prev.filter((x) => x !== name))}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-base leading-none text-muted transition-colors hover:bg-line hover:text-ink"
                      aria-label={t('tripEdit.removeCompanion', { name })}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  id="companions"
                  type="text"
                  className="min-w-[6rem] flex-1 bg-transparent py-1 text-base text-ink outline-none placeholder:text-muted md:text-sm"
                  value={companionInput}
                  onFocus={() => setCompanionsOpen(true)}
                  onChange={(e) => {
                    const val = e.target.value
                    if (val.includes(',')) {
                      const parts = val.split(',')
                      const completed = parts.slice(0, -1)
                      for (const part of completed) {
                        const trimmed = part.trim()
                        if (trimmed && !trimmed.startsWith('@')) {
                          addOtherCompanion(trimmed)
                        }
                      }
                      setCompanionInput(parts[parts.length - 1])
                    } else {
                      setCompanionInput(val)
                    }
                    setCompanionHighlight(0)
                    setCompanionsOpen(true)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' && suggestions.length > 0) {
                      e.preventDefault()
                      setCompanionsOpen(true)
                      setCompanionHighlight((i) => Math.min(i + 1, suggestions.length - 1))
                    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
                      e.preventDefault()
                      setCompanionHighlight((i) => Math.max(i - 1, 0))
                    } else if (e.key === 'Enter') {
                      if (companionsOpen && suggestions.length > 0) {
                        e.preventDefault()
                        pickCompanionSuggestion(suggestions[Math.min(companionHighlight, suggestions.length - 1)])
                      } else if (cleanNewName) {
                        e.preventDefault()
                        addOtherCompanion(cleanNewName)
                        setCompanionInput('')
                        setCompanionHighlight(0)
                        setCompanionsOpen(false)
                      } else if (rawCompanionTrimmed) {
                        // Do not submit the form while typing an unfinished @mention.
                        e.preventDefault()
                      }
                    } else if (e.key === 'Escape') {
                      setCompanionsOpen(false)
                    } else if (e.key === 'Backspace' && companionInput === '') {
                      if (otherCompanions.length > 0) {
                        setOtherCompanions((prev) => prev.slice(0, -1))
                      } else if (companions.length > 0) {
                        setParticipantIds((prev) => prev.slice(0, -1))
                      }
                    }
                  }}
                  placeholder={t('tripEdit.companionsPlaceholder')}
                  autoComplete="off"
                />
              </div>
              {companionsOpen && suggestions.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-pop">
                  {suggestions.map((item, i) => {
                    const key =
                      item.kind === 'user'
                        ? `user-${item.user.id}`
                        : item.kind === 'saved'
                          ? `saved-${item.name.toLowerCase()}`
                          : `create-${item.name.toLowerCase()}`
                    const isHighlighted = i === Math.min(companionHighlight, suggestions.length - 1)
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          // Keep focus in the input while picking a suggestion.
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pickCompanionSuggestion(item)}
                          className={`flex w-full items-center gap-2 px-4 py-2 text-left text-sm transition-colors ${
                            isHighlighted
                              ? 'bg-primary-tint text-ink dark:bg-primary-900/30'
                              : 'text-ink hover:bg-line/50 dark:hover:bg-fill'
                          }`}
                        >
                          {item.kind === 'user' && (
                            <span className="font-medium text-primary">@{item.user.username}</span>
                          )}
                          {item.kind === 'saved' && <span>{item.name}</span>}
                          {item.kind === 'create' && (
                            <span className="text-muted">+ {t('tripEdit.addCompanion', { name: item.name })}</span>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            {!isEdit && remainingPeopleSuggestions.length > 0 && (
              <div className="mt-2.5 rounded-2xl border border-line bg-bg/50 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
                    <Users size={13} className="text-primary" aria-hidden="true" />
                    {t('tripEdit.immichSuggestedPeople')}
                  </span>
                  {remainingPeopleSuggestions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => remainingPeopleSuggestions.forEach(addSuggestedPerson)}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {t('tripEdit.immichAddAllPeople')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {remainingPeopleSuggestions.map((person) => {
                    const isAppUser = users.some((u) => u.username.toLowerCase() === person.toLowerCase())
                    return (
                      <button
                        key={person}
                        type="button"
                        onClick={() => addSuggestedPerson(person)}
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-primary/40 hover:text-primary"
                      >
                        <Plus size={11} className="text-primary" aria-hidden="true" />
                        <span>{isAppUser ? `@${person}` : person}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-line pt-5 space-y-4">
            <VisibilitySelect prefix="tripEdit" value={visibility} onChange={setVisibility} />

            {visibility === 'specific' && (
              <VisibleUsersField
                prefix="tripEdit"
                users={users}
                selectedIds={visibleUserIds}
                onToggle={(uid) => setVisibleUserIds((prev) => toggleId(prev, uid))}
              />
            )}
          </div>

          <div className="flex flex-col gap-2 border-t border-line pt-5 sm:flex-row lg:flex-col xl:flex-row">
            <button type="submit" disabled={isSubmitting} className="btn-primary w-full sm:w-auto lg:w-full xl:flex-1">
              {isSubmitting ? t('tripEdit.saving') : t('actions.save')}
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

      {isImmichPickerOpen && (
        <ImmichAlbumPickerModal
          currentAlbumId={selectedImmichAlbum?.id ?? null}
          onSelect={async (album) => {
            handleSelectImmichAlbum(album)
          }}
          onClose={() => setIsImmichPickerOpen(false)}
        />
      )}
    </PageShell>
  )
}
