import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Image as ImageIcon } from 'lucide-react'
import { api } from '@/api'
import { getErrorMessage } from '@/hooks/useApiResource'
import { useTranslation } from '@/i18n'
import { ErrorBanner } from '@/components/ui/ErrorBanner'
import { Lightbox } from '@/components/ui/Lightbox'
import type { ProjectPhotoItem } from '@/types'

const PREVIEW_LIMIT = 12

export function ProjectAlbum({ projectId }: { projectId: number }) {
  const { t } = useTranslation()
  const [photos, setPhotos] = useState<ProjectPhotoItem[] | null>(null)
  const [error, setError] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    setPhotos(null)
    setError('')
    setShowAll(false)
    setLightboxIndex(null)
    api.projects
      .photos(projectId)
      .then((list) => {
        if (!cancelled) setPhotos(list)
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, t('projects.albumLoadError')))
      })
    return () => {
      cancelled = true
    }
  }, [projectId, t])

  if (error) {
    return (
      <div className="card">
        <ErrorBanner message={error} />
      </div>
    )
  }

  if (!photos || photos.length === 0) return null

  const visiblePhotos = showAll ? photos : photos.slice(0, PREVIEW_LIMIT)

  return (
    <div className="card">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImageIcon size={18} className="text-primary" aria-hidden="true" />
          <h3 className="font-display text-lg font-semibold">{t('projects.albumTitle')}</h3>
        </div>
        <span className="text-xs font-medium text-muted">
          {t(photos.length === 1 ? 'trip.immichCount.one' : 'trip.immichCount.other', {
            count: photos.length,
          })}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {visiblePhotos.map((photo, index) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setLightboxIndex(index)}
            title={photo.trip_title ?? undefined}
            aria-label={photo.caption || photo.trip_title || t('trip.openPhoto')}
            className="group relative overflow-hidden rounded-2xl bg-fill/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <img
              src={photo.thumbnail_url}
              alt={photo.caption ?? photo.trip_title ?? t('projects.albumTitle')}
              loading="lazy"
              className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] dark:brightness-[0.9]"
            />
          </button>
        ))}
      </div>

      {photos.length > PREVIEW_LIMIT && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="btn-outline inline-flex items-center gap-1.5 text-sm"
          >
            {showAll ? (
              <>
                <ChevronUp size={15} aria-hidden="true" />
                {t('trip.immichShowLess')}
              </>
            ) : (
              <>
                <ChevronDown size={15} aria-hidden="true" />
                {t('trip.immichShowAll', { count: photos.length })}
              </>
            )}
          </button>
        </div>
      )}

      {lightboxIndex !== null && (
        <Lightbox
          photos={photos}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  )
}
