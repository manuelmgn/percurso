import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, HardDrive, Image as ImageIcon, Link as LinkIcon, Plus, Trash2, Upload, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useTranslation } from '@/i18n'
import { formatDate } from '@/utils/format'
import { ImmichAlbumPickerModal } from '@/components/ImmichGallery'
import { TripPhotos } from '@/components/TripPhotos'
import type { ImmichAlbumSummary, ImmichStatus, Trip } from '@/types'

const MAX_LINKS = 3
const MAX_PHOTO_BYTES = 15 * 1024 * 1024

function linkDedupKey(raw: string): string {
  try {
    const parsed = new URL(raw)
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`
  } catch {
    return raw.replace(/\/+$/, '')
  }
}

interface TripCreateExtrasProps {
  /** Existing trip in edit mode (enables live TripPhotos management). */
  trip?: Trip | null
  onTripUpdate?: (trip: Trip) => void
  existingPhotosCount?: number
  onExistingPhotosCountChange?: (count: number) => void
  links: string[]
  onLinksChange: (links: string[]) => void
  linkDraft: string
  onLinkDraftChange: (value: string) => void
  photos: File[]
  onPhotosChange: (files: File[]) => void
  immichStatus: ImmichStatus | null
  immichAlbum: ImmichAlbumSummary | null
  onImmichAlbumChange: (album: ImmichAlbumSummary | null) => void
  /** Hide the Immich toggle when the parent form renders a dedicated Immich section. */
  hideImmich?: boolean
}

/**
 * Compact toggleable buttons on the trip create/edit form that reveal inline
 * pickers for external links, local photos, and an Immich album.
 */
export function TripCreateExtras({
  trip,
  onTripUpdate,
  existingPhotosCount = 0,
  onExistingPhotosCountChange,
  links,
  onLinksChange,
  linkDraft,
  onLinkDraftChange,
  photos,
  onPhotosChange,
  immichStatus,
  immichAlbum,
  onImmichAlbumChange,
  hideImmich = false,
}: TripCreateExtrasProps) {
  const { user } = useAuth()
  const { t } = useTranslation()

  const [showLinks, setShowLinks] = useState(false)
  const [showPhotos, setShowPhotos] = useState(false)
  const [showImmich, setShowImmich] = useState(false)
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const [linkError, setLinkError] = useState('')
  const [photoError, setPhotoError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const photoPreviews = useMemo(
    () => photos.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [photos],
  )

  useEffect(() => {
    return () => {
      for (const item of photoPreviews) URL.revokeObjectURL(item.url)
    }
  }, [photoPreviews])

  const handleAddLink = () => {
    const url = linkDraft.trim()
    if (!url) return
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      setLinkError(t('trip.linkErrorInvalid'))
      return
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      setLinkError(t('trip.linkErrorInvalid'))
      return
    }
    if (links.length >= MAX_LINKS) {
      setLinkError(t('trip.linkErrorMax'))
      return
    }
    const key = linkDedupKey(url)
    if (links.some((l) => linkDedupKey(l) === key)) {
      setLinkError(t('trip.linkErrorDuplicate'))
      return
    }
    onLinksChange([...links, url])
    onLinkDraftChange('')
    setLinkError('')
  }

  const handleSelectPhotos = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    setPhotoError('')
    const accepted: File[] = []
    for (const file of Array.from(fileList)) {
      if (file.size > MAX_PHOTO_BYTES) {
        setPhotoError(t('tripEdit.photoTooLarge', { name: file.name }))
        continue
      }
      accepted.push(file)
    }
    if (accepted.length > 0) {
      onPhotosChange([...photos, ...accepted])
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const photoCount = trip ? existingPhotosCount : photos.length

  const pillClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
      active
        ? 'border-primary/40 bg-primary-tint text-primary dark:bg-primary-900/30 dark:text-primary-200'
        : 'border-line bg-surface text-muted hover:border-primary/30 hover:text-ink'
    }`

  return (
    <div className="space-y-3">
      <div>
        <span className="mb-1.5 block text-sm font-medium">{t('tripEdit.extrasLabel')}</span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-expanded={showLinks}
            onClick={() => setShowLinks((v) => !v)}
            className={pillClass(showLinks || links.length > 0)}
          >
            <LinkIcon size={13} aria-hidden="true" />
            {t('tripEdit.addLinksBtn')}
            {links.length > 0 && (
              <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold leading-none">
                {links.length}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-expanded={showPhotos}
            onClick={() => setShowPhotos((v) => !v)}
            className={pillClass(showPhotos || photoCount > 0)}
          >
            <ImageIcon size={13} aria-hidden="true" />
            {t('tripEdit.addPhotosBtn')}
            {photoCount > 0 && (
              <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[11px] font-semibold leading-none">
                {photoCount}
              </span>
            )}
          </button>

          {!hideImmich && (immichStatus?.server_configured || immichAlbum !== null) && (
            <button
              type="button"
              aria-expanded={showImmich}
              onClick={() => setShowImmich((v) => !v)}
              className={pillClass(showImmich || immichAlbum !== null)}
            >
              <HardDrive size={13} aria-hidden="true" />
              {t('tripEdit.addImmichBtn')}
              {immichAlbum && <Check size={12} aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>

      {showLinks && (
        <div className="rounded-2xl border border-line bg-bg/50 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <LinkIcon size={14} className="text-primary" aria-hidden="true" />
              {t('trip.linksTitle')}
            </span>
            <span className="text-xs text-muted">{links.length}/{MAX_LINKS}</span>
          </div>

          {links.length > 0 && (
            <ul className="space-y-1.5">
              {links.map((url) => (
                <li key={url} className="flex items-center gap-2 text-sm">
                  <LinkIcon size={13} className="shrink-0 text-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-ink" title={url}>{url}</span>
                  <button
                    type="button"
                    onClick={() => onLinksChange(links.filter((l) => l !== url))}
                    aria-label={t('trip.removeLink')}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-red-600/10 hover:text-red-600"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {linkError && <p className="text-xs text-red-700 dark:text-red-300">{linkError}</p>}

          {links.length < MAX_LINKS && (
            <div className="flex gap-2">
              <input
                type="url"
                value={linkDraft}
                onChange={(e) => {
                  onLinkDraftChange(e.target.value)
                  setLinkError('')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddLink()
                  }
                }}
                placeholder={t('trip.linkPlaceholder')}
                aria-label={t('trip.addLink')}
                className="input min-w-0 flex-1"
              />
              <button
                type="button"
                onClick={handleAddLink}
                disabled={!linkDraft.trim()}
                className="btn-outline inline-flex shrink-0 items-center gap-1.5"
              >
                <Plus size={14} aria-hidden="true" />
                {t('trip.addLink')}
              </button>
            </div>
          )}
        </div>
      )}

      {showPhotos && (
        <div className="rounded-2xl border border-line bg-bg/50 p-4 space-y-3">
          {trip ? (
            <TripPhotos
              trip={trip}
              embedded
              onTripUpdate={onTripUpdate}
              onCountChange={onExistingPhotosCountChange}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <ImageIcon size={14} className="text-primary" aria-hidden="true" />
                  {t('trip.photosTitle')}
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-outline inline-flex items-center gap-1.5 text-xs"
                >
                  <Upload size={13} aria-hidden="true" />
                  {t('tripEdit.selectPhotos')}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handleSelectPhotos(e.target.files)}
                />
              </div>

              {photoError && <p className="text-xs text-red-700 dark:text-red-300">{photoError}</p>}

              {photoPreviews.length > 0 ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {photoPreviews.map(({ file, url }, index) => (
                    <div key={`${file.name}-${file.size}-${index}`} className="group relative aspect-square overflow-hidden rounded-xl border border-line bg-fill">
                      <img
                        src={url}
                        alt={file.name}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => onPhotosChange(photos.filter((_, i) => i !== index))}
                        aria-label={t('tripEdit.removePhoto', { name: file.name })}
                        className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white transition-colors hover:bg-red-600"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted">{t('tripEdit.photosHint')}</p>
              )}
            </>
          )}
        </div>
      )}

      {!hideImmich && showImmich && (immichStatus?.server_configured || immichAlbum !== null) && (
        <div className="rounded-2xl border border-line bg-bg/50 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <HardDrive size={14} className="text-primary" aria-hidden="true" />
              {t('trip.immichTitle')}
            </span>
          </div>

          {immichAlbum ? (
            <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5">
              {immichAlbum.thumbnail_url ? (
                <img
                  src={immichAlbum.thumbnail_url}
                  alt=""
                  className="h-11 w-11 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-fill text-muted">
                  <ImageIcon size={16} aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{immichAlbum.name}</p>
                {immichAlbum.asset_count > 0 && (
                  <p className="text-xs text-muted">
                    {t(immichAlbum.asset_count === 1 ? 'trip.immichCount.one' : 'trip.immichCount.other', {
                      count: immichAlbum.asset_count,
                    })}
                    {immichAlbum.start_date ? ` · ${formatDate(immichAlbum.start_date, user)}` : ''}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {immichStatus?.enabled && (
                  <button
                    type="button"
                    onClick={() => setIsPickerOpen(true)}
                    className="btn-outline px-2.5 py-1 text-xs"
                  >
                    {t('trip.immichChange')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onImmichAlbumChange(null)}
                  aria-label={t('trip.immichUnlink')}
                  className="grid h-7 w-7 place-items-center rounded-full text-muted transition-colors hover:bg-red-600/10 hover:text-red-600"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : !immichStatus?.enabled ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <p>{t('trip.immichNeedsKey')}</p>
              <Link to="/ajustes" className="font-medium text-primary hover:underline">
                {t('trip.immichConfigureLink')}
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">{t('trip.immichEmpty')}</p>
              <button
                type="button"
                onClick={() => setIsPickerOpen(true)}
                className="btn-outline inline-flex items-center gap-1.5 text-xs"
              >
                <HardDrive size={13} aria-hidden="true" />
                {t('trip.immichLink')}
              </button>
            </div>
          )}
        </div>
      )}

      {isPickerOpen && (
        <ImmichAlbumPickerModal
          currentAlbumId={immichAlbum?.id ?? null}
          onSelect={async (album) => {
            onImmichAlbumChange(album)
          }}
          onClose={() => setIsPickerOpen(false)}
        />
      )}
    </div>
  )
}
