import { lazy, Suspense } from 'react'
import { useTranslation } from '@/i18n'
import type { MapMarker, MapPolygon } from './MapViewInner'

const MapViewInner = lazy(() => import('./MapViewInner'))

export type { MapMarker, MapPolygon }

interface MapViewProps {
  markers?: MapMarker[]
  polygons?: MapPolygon[]
  height?: string
  connectMarkers?: boolean
  zoomable?: boolean
  fullBleed?: boolean
}

function MapLoading({ height, fullBleed }: { height: string; fullBleed?: boolean }) {
  const { t } = useTranslation()
  return (
    <div
      style={{ height }}
      className={`flex w-full items-center justify-center bg-surface text-sm text-muted ${
        fullBleed ? '' : 'rounded-card border border-line'
      }`}
      role="status"
    >
      {t('map.loading')}
    </div>
  )
}

export function MapView(props: MapViewProps) {
  const height = props.height || '350px'
  return (
    <Suspense fallback={<MapLoading height={height} fullBleed={props.fullBleed} />}>
      <MapViewInner {...props} />
    </Suspense>
  )
}
