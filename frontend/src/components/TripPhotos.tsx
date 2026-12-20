import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, Plus, Star, Trash2 } from 'lucide-react'
import { api } from '@/api'
import { getErrorMessage } from '@/hooks/useApiResource'
import { useAuth } from '@/context/AuthContext'
import { canEditEntity } from '@/utils/permissions'
import { useTranslation } from '@/i18n'
import { Lightbox } from '@/components/ui/Lightbox'
import type { Photo, Trip } from '@/types'

interface TripPhotosProps {
  trip: Trip
  /** When true, renders bare (no card frame or heading) for embedding in forms. */
  embedded?: boolean
  onTripUpdate?: (trip: Trip) => void
  onCountChange?: (count: number) => void
}

export function TripPhotos({ trip, embedded = false, onTripUpdate, onCountChange }: TripPhotosProps) {
  const { user } = useAuth()
  const { t } = useTranslation()

  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [error, setError] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  // Reorder arrows stay disabled while a PUT is in flight: two quick clicks
  // would send concurrent PUTs whose responses can arrive out of order,
  // leaving the grid showing an order the server does not have.
  const [isReordering, setIsReordering] = useState(false)
  // Photo delete in flight: a second click would fire a duplicate DELETE
  // that 404s and surfaces an error even though the photo was removed.
  const [deletingPhotoId, setDeletingPhotoId] = useState<number | null>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [isUpdatingCover, setIsUpdatingCover] = useState(false)
  // Local fallback override when rendered without an onTripUpdate callback.
  const [coverOverride, setCoverOverride] = useState<number | null | undefined>(undefined)
  const coverPhotoId = onTripUpdate ? trip.cover_photo_id : (coverOverride ?? trip.cover_photo_id)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const canEditTrip = canEditEntity(user, trip)
  const canManage = (photo: Photo) =>
    !!user && canEditTrip && (photo.uploader_id === user.id || trip.creator_id === user.id)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const list = await api.photos.list(trip.id)
        if (!cancelled) setPhotos(list)
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, t('trip.photosLoadError')))
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [trip.id, t])

  useEffect(() => {
    if (photos !== null) onCountChange?.(photos.length)
  }, [photos, onCountChange])

  // Hidden in the trip view when empty; photos can be added from the Edit page.
  if (!embedded && (photos === null || photos.length === 0)) return null

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setError('')
    setIsUploading(true)
    try {
      const created = await api.photos.upload(trip.id, Array.from(files))
      setPhotos((current) => [...(current ?? []), ...created])
    } catch (err) {
      setError(getErrorMessage(err, t('trip.photosUploadError')))
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDelete = async (photo: Photo) => {
    if (deletingPhotoId !== null) return
    setError('')
    setDeletingPhotoId(photo.id)
    try {
      await api.photos.remove(trip.id, photo.id)
      setPhotos((current) => (current ?? []).filter((p) => p.id !== photo.id))
      if (lightboxIndex !== null) setLightboxIndex(null)
    } catch (err) {
      setError(getErrorMessage(err, t('trip.photoDeleteError')))
    } finally {
      setDeletingPhotoId(null)
    }
  }

  const handleSaveCaption = async (photo: Photo, caption: string) => {
    try {
      const updated = await api.photos.updateCaption(trip.id, photo.id, { caption })
      setPhotos((current) => (current ?? []).map((p) => (p.id === photo.id ? updated : p)))
    } catch (err) {
      setError(getErrorMessage(err, t('trip.captionSaveError')))
      throw err
    }
  }

  // Swap a photo with its neighbour and persist the full order. Optimistic
  // local update; on failure the server copy is reloaded.
  const handleMove = async (index: number, delta: number) => {
    if (isReordering) return
    const list = photos ?? []
    const target = index + delta
    if (target < 0 || target >= list.length) return
    const next = [...list]
    ;[next[index], next[target]] = [next[target], next[index]]
    setPhotos(next)
    setError('')
    setIsReordering(true)
    try {
      const ordered = await api.photos.reorder(trip.id, next.map((p) => p.id))
      setPhotos(ordered)
    } catch (err) {
      setError(getErrorMessage(err, t('trip.photosOrderError')))
      try {
        setPhotos(await api.photos.list(trip.id))
      } catch {
        // Keep the optimistic order; the next page load reconciles.
      }
    } finally {
      setIsReordering(false)
    }
  }

  const handleSetCover = async (photo: Photo) => {
    if (isUpdatingCover) return
    setError('')
    setIsUpdatingCover(true)
    try {
      const updated = await api.trips.update(trip.id, { cover_photo_id: photo.id })
      if (onTripUpdate) {
        onTripUpdate(updated)
      } else {
        setCoverOverride(photo.id)
      }
    } catch (err) {
      setError(getErrorMessage(err, t('trip.coverSetError')))
    } finally {
      setIsUpdatingCover(false)
    }
  }

  const handleClearCover = async () => {
    if (isUpdatingCover) return
    setError('')
    setIsUpdatingCover(true)
    try {
      const updated = await api.trips.update(trip.id, { clear_cover: true })
      if (onTripUpdate) {
        onTripUpdate(updated)
      } else {
        setCoverOverride(null)
      }
    } catch (err) {
      setError(getErrorMessage(err, t('trip.coverSetError')))
    } finally {
      setIsUpdatingCover(false)
    }
  }

  const Wrapper = embedded ? 'div' : 'section'
  const frameClass = embedded ? '' : 'card'

  return (
    <Wrapper className={frameClass}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!embedded && (
          <h2 className="flex items-center gap-2 font-display text-xl font-bold">
            <ImageIcon size={16} className="text-primary" aria-hidden="true" /> {t('trip.photosTitle')}
          </h2>
        )}
        {canEditTrip && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              aria-label={t('trip.addPhotos')}
              onChange={(e) => handleFiles(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="btn-outline inline-flex items-center gap-2"
            >
              {isUploading ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Plus size={14} aria-hidden="true" />
              )}
              {isUploading ? t('trip.photosUploading') : t('trip.addPhotos')}
            </button>
          </>
        )}
      </div>

      {error && (
        <p className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>
      )}

      {photos !== null && photos.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t('trip.noPhotos')}</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {(photos ?? []).map((photo, index) => (
            <div key={photo.id} className="group relative">
              <button
                type="button"
                onClick={() => setLightboxIndex(index)}
                className="block w-full overflow-hidden rounded-2xl shadow-card"
                aria-label={photo.caption ?? t('trip.openPhoto')}
              >
                <img
                  src={photo.url}
                  alt={photo.caption ?? ''}
                  loading="lazy"
                  className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] dark:brightness-[0.85]"
                />
              </button>
              {/* Subtle dark gradients keep the white icon buttons legible
                  over bright photos, shown only where controls exist. */}
              {(canEditTrip || canManage(photo) || coverPhotoId === photo.id) && (
                <div
                  className={`pointer-events-none absolute inset-x-0 top-0 h-14 rounded-t-2xl bg-gradient-to-b from-black/35 to-transparent transition-opacity ${
                    coverPhotoId === photo.id ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                  }`}
                  aria-hidden="true"
                />
              )}
              {canEditTrip && (photos ?? []).length > 1 && (
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-14 rounded-b-2xl bg-gradient-to-t from-black/35 to-transparent opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                  aria-hidden="true"
                />
              )}
              {coverPhotoId === photo.id &&
                (canEditTrip ? (
                  <button
                    type="button"
                    onClick={() => handleClearCover()}
                    aria-label={t('trip.clearCover')}
                    title={t('trip.coverPhoto')}
                    className="absolute left-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-primary text-white shadow-pop"
                  >
                    <Star size={15} fill="currentColor" aria-hidden="true" />
                  </button>
                ) : (
                  <span
                    className="absolute left-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-primary text-white shadow-pop"
                    title={t('trip.coverPhoto')}
                  >
                    <Star size={15} fill="currentColor" aria-hidden="true" />
                  </span>
                ))}
              {canManage(photo) && (
                <button
                  type="button"
                  onClick={() => handleDelete(photo)}
                  disabled={deletingPhotoId !== null}
                  aria-label={t('trip.deletePhoto')}
                  title={t('trip.deletePhoto')}
                  className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white opacity-100 shadow-pop backdrop-blur-sm transition-opacity hover:bg-red-600 focus:opacity-100 disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
              {canEditTrip && coverPhotoId !== photo.id && (
                <button
                  type="button"
                  onClick={() => handleSetCover(photo)}
                  aria-label={t('trip.setAsCover')}
                  title={t('trip.setAsCover')}
                  className="absolute left-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white opacity-100 shadow-pop backdrop-blur-sm transition-opacity hover:bg-primary focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Star size={15} aria-hidden="true" />
                </button>
              )}
              {canEditTrip && (photos ?? []).length > 1 && (
                <span className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 opacity-100 shadow-pop transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => handleMove(index, -1)}
                    disabled={index === 0 || isReordering}
                    aria-label={t('trip.movePhotoLeft')}
                    className="grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm transition-colors hover:bg-primary disabled:opacity-40"
                  >
                    <ChevronLeft size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(index, 1)}
                    disabled={index === (photos ?? []).length - 1 || isReordering}
                    aria-label={t('trip.movePhotoRight')}
                    className="grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm transition-colors hover:bg-primary disabled:opacity-40"
                  >
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {lightboxIndex !== null && photos && (
        <Lightbox
          photos={photos}
          initialIndex={lightboxIndex}
          canEdit={canManage}
          onClose={() => setLightboxIndex(null)}
          onSaveCaption={handleSaveCaption}
        />
      )}
    </Wrapper>
  )
}
