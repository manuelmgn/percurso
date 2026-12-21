import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, X } from 'lucide-react'
import { MapView, type MapMarker } from '@/components/MapView'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useTranslation } from '@/i18n'
import { formatPlaceType, placeTypeTitle } from '@/utils/format'
import type { Place } from '@/types'

type PlaceMarkerSource = Pick<Place, 'id' | 'lat' | 'lon' | 'name' | 'place_type'>

/**
 * Build the shared markers for the visited-places map (dashboard and places
 * page). List callsites memoise the result so Leaflet never rebuilds layers
 * on unrelated re-renders.
 */
export function toPlaceMarkers(places: PlaceMarkerSource[]): MapMarker[] {
  return places.map((place) => ({
    id: place.id,
    lat: place.lat,
    lon: place.lon,
    title: place.name,
    subtitle: formatPlaceType(place.place_type),
    subtitleTitle: placeTypeTitle(place.place_type),
    href: `/lugares/${place.id}`,
  }))
}

interface VisitedPlacesMapProps {
  markers: MapMarker[]
  /** Height / grid classes for the embedded map container. */
  className?: string
  /** Optional overlay content inside the embedded map (e.g. next-trip card). */
  children?: ReactNode
}

function FullscreenMapDialog({ markers, onClose }: { markers: MapMarker[]; onClose: () => void }) {
  const { t } = useTranslation()
  const dialogRef = useModalA11y<HTMLDivElement>(onClose)

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('map.fullscreen')}
      tabIndex={-1}
      className="fixed inset-0 z-50 bg-bg focus:outline-none"
    >
      <MapView height="100%" markers={markers} zoomable fullBleed />
      {/* Leaflet's panes and controls sit at z-index 400–800, so the close
          button needs to climb above them. */}
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-[1000] inline-flex items-center gap-1.5 rounded-pill bg-surface px-4 py-2 text-sm font-semibold text-ink shadow-pop transition-opacity hover:opacity-90"
      >
        <X size={16} aria-hidden="true" />
        {t('map.exitFullscreen')}
      </button>
    </div>,
    document.body,
  )
}

export function VisitedPlacesMap({ markers, className = '', children }: VisitedPlacesMapProps) {
  const { t } = useTranslation()
  const [isFullscreen, setIsFullscreen] = useState(false)

  return (
    <>
      <div
        className={`relative isolate overflow-hidden rounded-card shadow-card dark:border dark:border-line dark:shadow-none ${className}`}
      >
        {/* Embedded map stays non-zoomable so the page keeps its scroll. */}
        <MapView height="100%" markers={markers} />
        <button
          type="button"
          onClick={() => setIsFullscreen(true)}
          className="absolute right-4 top-4 z-10 inline-flex items-center gap-1.5 rounded-pill bg-surface px-4 py-2 text-sm font-semibold text-primary shadow-pop transition-opacity hover:opacity-90"
        >
          <Maximize2 size={14} aria-hidden="true" />
          {t('map.fullscreen')}
        </button>
        {children}
      </div>
      {isFullscreen && (
        <FullscreenMapDialog markers={markers} onClose={() => setIsFullscreen(false)} />
      )}
    </>
  )
}
