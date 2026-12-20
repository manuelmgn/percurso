import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Pencil, X } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { useAuth } from '@/context/AuthContext'
import { useModalA11y } from '@/hooks/useModalA11y'
import { formatDateTime } from '@/utils/format'

export interface LightboxPhoto {
  id: number | string
  url: string
  caption?: string | null
  taken_at?: string | null
  lat?: number | null
  lon?: number | null
}

const MIN_ZOOM = 1
const MAX_ZOOM = 4
/** Double-click toggles between this level and fit-to-view. */
const TOGGLE_ZOOM = 2.5
const SWIPE_MIN_X = 50
const SWIPE_MAX_Y = 70

interface LightboxProps<T extends LightboxPhoto = LightboxPhoto> {
  photos: T[]
  initialIndex: number
  /** Whether the current user may edit this photo's caption. */
  canEdit?: (photo: T) => boolean
  onClose: () => void
  onSaveCaption?: (photo: T, caption: string) => Promise<void>
}

export function Lightbox<T extends LightboxPhoto = LightboxPhoto>({
  photos,
  initialIndex,
  canEdit,
  onClose,
  onSaveCaption,
}: LightboxProps<T>) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [index, setIndex] = useState(initialIndex)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; baseX: number; baseY: number } | null>(null)
  const swipeRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null)

  const photo = photos[index]

  // Esc + focus trap + scroll lock from the shared hook.
  const containerRef = useModalA11y<HTMLDivElement>(onClose)

  const resetView = useCallback(() => {
    setZoom(MIN_ZOOM)
    setPan({ x: 0, y: 0 })
  }, [])

  const goTo = useCallback(
    (next: number) => {
      setIndex(((next % photos.length) + photos.length) % photos.length)
      setEditing(false)
      resetView()
    },
    [photos.length, resetView]
  )

  // Keyboard handling lives in useModalA11y (Esc); arrow navigation stays here.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never steal arrow keys from text fields: caption drafts would be
      // discarded by an accidental photo switch mid-editing.
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      if (e.key === 'ArrowLeft') goTo(index - 1)
      if (e.key === 'ArrowRight') goTo(index + 1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [index, goTo])

  // Wheel zoom needs a non-passive listener to stop the page from zooming
  // or scrolling behind the lightbox.
  const figureRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = figureRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setZoom((current) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current - e.deltaY * 0.002))
        // Back at fit-to-view: drop any leftover pan, matching resetView.
        if (next === MIN_ZOOM) setPan({ x: 0, y: 0 })
        return next
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  // Pointer events cover mouse drag and single-finger touch: panning while
  // zoomed in, horizontal swipe to change photo while at fit-to-view.
  const onPointerDown = (e: React.PointerEvent) => {
    // Ignore secondary fingers: on touch screens a second finger means a
    // pinch attempt, which must not register as a pan or a photo swipe.
    if (!e.isPrimary) {
      dragRef.current = null
      swipeRef.current = null
      return
    }
    if (zoom > MIN_ZOOM) {
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        baseX: pan.x,
        baseY: pan.y,
      }
      setIsDragging(true)
    } else {
      swipeRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    setPan({ x: drag.baseX + e.clientX - drag.startX, y: drag.baseY + e.clientY - drag.startY })
  }

  const onPointerUp = (e: React.PointerEvent) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null
      setIsDragging(false)
    }
    const swipe = swipeRef.current
    if (swipe && swipe.pointerId === e.pointerId) {
      swipeRef.current = null
      if (photos.length > 1 && zoom === MIN_ZOOM) {
        const dx = e.clientX - swipe.startX
        const dy = e.clientY - swipe.startY
        if (Math.abs(dx) >= SWIPE_MIN_X && Math.abs(dy) <= SWIPE_MAX_Y) {
          goTo(dx < 0 ? index + 1 : index - 1)
        }
      }
    }
  }

  // Double-click zooms in; a second double-click (or the wheel back to 1x)
  // returns to fit-to-view.
  const onImageClick = () => {
    if (zoom === MIN_ZOOM) {
      setZoom(TOGGLE_ZOOM)
    } else {
      resetView()
    }
  }

  const startEditing = () => {
    setDraft(photo.caption ?? '')
    setEditing(true)
  }

  const saveCaption = async () => {
    if (!onSaveCaption) return
    setIsSaving(true)
    try {
      await onSaveCaption(photo, draft.trim())
      setEditing(false)
    } finally {
      setIsSaving(false)
    }
  }

  if (!photo) return null

  const navButton =
    'grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 disabled:opacity-30'

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-black/95 focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={t('lightbox.title')}
      onClick={onClose}
    >
      {/* Top bar: counter + close, clear of the status bar notch. */}
      <div
        className="relative z-10 flex items-center justify-between gap-3 px-4 pb-2"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-sm tabular-nums text-white/70">
          {index + 1} / {photos.length}
          {zoom > MIN_ZOOM && ` · ${Math.round(zoom * 100)}%`}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('lightbox.close')}
          className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
        >
          <X size={22} aria-hidden="true" />
        </button>
      </div>

      <div
        className="flex min-h-0 flex-1 items-center justify-center gap-2 px-2 sm:px-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          disabled={photos.length < 2}
          aria-label={t('lightbox.previous')}
          className={`${navButton} hidden sm:grid`}
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>

        <figure ref={figureRef} className="flex max-h-full w-full min-w-0 flex-col items-center overflow-hidden sm:w-auto">
          <img
            src={photo.url}
            alt={photo.caption ?? t('lightbox.title')}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              // Keep the backdrop's close-on-click working everywhere else.
              e.stopPropagation()
              onImageClick()
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            draggable={false}
            className={`max-h-[68vh] w-full touch-none select-none rounded-2xl object-contain shadow-pop sm:max-h-[72vh] sm:w-auto sm:max-w-full ${
              isDragging ? '' : 'transition-transform duration-200'
            } ${
              zoom > MIN_ZOOM ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
            }`}
            style={{ transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)` }}
          />
          <figcaption className="mt-3 max-w-lg px-2 text-center">
            {editing ? (
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    // Esc cancels the edit; without stopPropagation the
                    // document-level handler (useModalA11y) would also close
                    // the whole lightbox, discarding the draft.
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setEditing(false)
                    } else if (e.key === 'Enter') {
                      e.preventDefault()
                      e.stopPropagation()
                      saveCaption()
                    }
                  }}
                  placeholder={t('lightbox.captionPlaceholder')}
                  maxLength={512}
                  className="w-64 max-w-full rounded-pill bg-white/10 px-4 py-2 text-base text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-primary sm:text-sm"
                />
                <button
                  type="button"
                  onClick={saveCaption}
                  disabled={isSaving}
                  aria-label={t('actions.save')}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-white transition-opacity disabled:opacity-50"
                >
                  <Check size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={isSaving}
                  aria-label={t('actions.cancel')}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-2 text-sm text-white/85">
                {photo.caption ?? ''}
                {canEdit?.(photo) && onSaveCaption && (
                  <button
                    type="button"
                    onClick={startEditing}
                    aria-label={t('lightbox.editCaption')}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white/70 transition-colors hover:bg-white/20 hover:text-white"
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                )}
              </span>
            )}
            {(photo.taken_at || photo.lat != null) && (
              <span className="mt-1 block text-xs text-white/50">
                {photo.taken_at ? formatDateTime(photo.taken_at, user) : ''}
                {photo.taken_at && photo.lat != null && ' · '}
                {photo.lat != null && photo.lon != null
                  ? `${photo.lat.toFixed(5)}, ${photo.lon.toFixed(5)}`
                  : ''}
              </span>
            )}
            {photos.length > 1 && (
              <span className="mt-1 block text-[11px] text-white/40 sm:hidden">
                {t('lightbox.swipeHint')}
              </span>
            )}
          </figcaption>
        </figure>

        <button
          type="button"
          onClick={() => goTo(index + 1)}
          disabled={photos.length < 2}
          aria-label={t('lightbox.next')}
          className={`${navButton} hidden sm:grid`}
        >
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>

      {/* Mobile bottom navigation (the side arrows are hidden below sm). */}
      {photos.length > 1 && (
        <div
          className="flex items-center justify-center gap-6 px-4 pt-3 sm:hidden"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            aria-label={t('lightbox.previous')}
            className="grid h-12 w-12 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            aria-label={t('lightbox.next')}
            className="grid h-12 w-12 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  )
}
