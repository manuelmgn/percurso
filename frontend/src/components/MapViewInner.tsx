import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Geometry } from 'geojson'
import { useNavigate } from 'react-router-dom'
import { useTheme } from '@/components/ThemeProvider'
import { useTranslation } from '@/i18n'

const TILE_LAYERS = {
  light: {
    url: '/api/tiles/light/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
  },
  dark: {
    url: '/api/tiles/dark/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> &middot; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>',
  },
} as const

export interface MapMarker {
  id: number | string
  lat: number
  lon: number
  title: string
  subtitle?: string
  subtitleTitle?: string
  href?: string
  color?: string
}

export interface MapPolygon {
  id: number | string
  geojson: Geometry
  title: string
  subtitle?: string
  subtitleTitle?: string
  href?: string
  visited?: boolean
}

interface MapViewInnerProps {
  markers?: MapMarker[]
  polygons?: MapPolygon[]
  height?: string
  /** Draw a dashed animated route connecting the markers in order (trip maps). */
  connectMarkers?: boolean
  /** Allow zooming via controls, wheel, double-click, pinch, and keyboard. */
  zoomable?: boolean
  /** Omit card rounding and border (used for fullscreen overlays). */
  fullBleed?: boolean
}

// Brand pin colours, rotating by marker order (spec §6.5): magenta, coral,
// plum. Markers with an explicit color always win.
const MARKER_COLORS = ['#C1075D', '#E06F56', '#6B21A8']

// Polygon styling — edit these values freely to retune the project maps.
// borderWeight: border thickness (same for visited and pending).
// borderColor/fillColor: outline and interior colours for each state.
// fillOpacity: interior opacity (0 = fully transparent, 1 = solid).
export const POLYGON_STYLE = {
  borderWeight: 3,
  visited: { borderColor: '#0284c7', fillColor: '#0284c7', fillOpacity: 0.7 },
  pending: { borderColor: '#f2a5b8', fillColor: '#f2a5b8', fillOpacity: 0.5 },
}

// Stable empty defaults: `markers = []` in the props destructuring would
// create a fresh array on every render and retrigger the [markers, polygons]
// effect (clearLayers + refit bounds) with no actual change.
const EMPTY_MARKERS: MapMarker[] = []
const EMPTY_POLYGONS: MapPolygon[] = []

// Escape user/OSM-sourced strings before dropping them into popup innerHTML.
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function popupHtml(
  title: string,
  subtitle: string | undefined,
  subtitleTitle: string | undefined,
  href: string | undefined,
  viewPageText: string,
): string {
  let html = `<strong>${escapeHtml(title)}</strong>`
  if (subtitle) {
    const titleAttr = subtitleTitle ? ` title="${escapeHtml(subtitleTitle)}"` : ''
    html += `<br><span${titleAttr}>${escapeHtml(subtitle)}</span>`
  }
  // href is always an internal router path built by us, never user input.
  if (href) html += `<br><a href="${href}">${viewPageText}</a>`
  return html
}

export default function MapViewInner({
  markers = EMPTY_MARKERS,
  polygons = EMPTY_POLYGONS,
  height = '350px',
  connectMarkers = false,
  zoomable = false,
  fullBleed = false,
}: MapViewInnerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const navigate = useNavigate()
  const { resolvedTheme } = useTheme()
  const { t } = useTranslation()

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      attributionControl: false,
      zoomControl: false,
      scrollWheelZoom: zoomable,
      doubleClickZoom: zoomable,
      touchZoom: zoomable,
      boxZoom: zoomable,
      keyboard: zoomable,
      dragging: true,
    } as L.MapOptions)

    // Drop the default Leaflet + flag prefix so only the compact tile credit remains.
    L.control.attribution({ prefix: false }).addTo(map)

    if (zoomable) {
      L.control
        .zoom({
          position: 'topleft',
          zoomInTitle: t('map.zoomIn'),
          zoomOutTitle: t('map.zoomOut'),
        })
        .addTo(map)
    }

    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    const initTimeout = window.setTimeout(() => map.invalidateSize(), 0)

    // Leaflet caches its size at init; without this the map renders grey
    // whenever it is mounted before its container gets real dimensions —
    // animation-based page transitions and mobile sidebar swaps both do.
    // ResizeObserver catches every such change; the initial setTimeout
    // above remains as a belt-and-braces for the very first paint.
    let raf = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => map.invalidateSize())
    })
    observer.observe(containerRef.current)

    // Popup anchors carry plain hrefs, which would trigger a full document
    // navigation and reload the SPA. Intercept internal links and route them
    // through react-router instead.
    const onPopupOpen = (e: L.PopupEvent) => {
      const element = e.popup.getElement()
      element?.querySelectorAll('a[href^="/"]').forEach((anchor) => {
        anchor.addEventListener('click', (event) => {
          event.preventDefault()
          const href = anchor.getAttribute('href')
          if (href) navigate(href)
        })
      })
    }
    map.on('popupopen', onPopupOpen)

    return () => {
      window.clearTimeout(initTimeout)
      observer.disconnect()
      cancelAnimationFrame(raf)
      map.off('popupopen', onPopupOpen)
      map.remove()
      mapRef.current = null
      layerRef.current = null
      tileLayerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Swap the base tile layer when the theme changes.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const config = TILE_LAYERS[resolvedTheme]
    if (tileLayerRef.current) map.removeLayer(tileLayerRef.current)
    tileLayerRef.current = L.tileLayer(config.url, {
      attribution: config.attribution,
      maxZoom: 19,
    }).addTo(map)
  }, [resolvedTheme])

  useEffect(() => {
    const map = mapRef.current
    const group = layerRef.current
    if (!map || !group) return

    group.clearLayers()
    const bounds: L.LatLngExpression[] = []

    if (connectMarkers && markers.length >= 2) {
      L.polyline(
        markers.map((marker) => [marker.lat, marker.lon] as L.LatLngExpression),
        { color: '#C1075D', weight: 3, dashArray: '6 8', className: 'route-dash' },
      ).addTo(group)
    }

    for (const [index, marker] of markers.entries()) {
      const color = marker.color || MARKER_COLORS[index % MARKER_COLORS.length]
      L.circleMarker([marker.lat, marker.lon], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.9,
      })
        .bindPopup(popupHtml(marker.title, marker.subtitle, marker.subtitleTitle, marker.href, t('map.popup.viewPage')))
        .addTo(group)
      bounds.push([marker.lat, marker.lon])
    }

    for (const polygon of polygons) {
      const style = polygon.visited ? POLYGON_STYLE.visited : POLYGON_STYLE.pending
      const layer = L.geoJSON(polygon.geojson, {
        style: {
          color: style.borderColor,
          weight: POLYGON_STYLE.borderWeight,
          opacity: 1,
          fillColor: style.fillColor,
          fillOpacity: style.fillOpacity,
        },
      })
      layer.bindPopup(popupHtml(polygon.title, polygon.subtitle, polygon.subtitleTitle, polygon.href, t('map.popup.viewPage')))
      group.addLayer(layer)
      const polygonBounds = layer.getBounds()
      if (polygonBounds.isValid()) {
        bounds.push(polygonBounds.getSouthWest(), polygonBounds.getNorthEast())
      }
    }

    if (bounds.length === 0) return

    const latLngBounds = L.latLngBounds(bounds)
    const isSinglePoint = latLngBounds.getSouthWest().equals(latLngBounds.getNorthEast())
    if (isSinglePoint) {
      map.setView(latLngBounds.getCenter(), 10)
    } else {
      map.fitBounds(latLngBounds, { padding: [24, 24] })
    }
  }, [markers, polygons, t])

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className={`relative z-0 w-full overflow-hidden ${fullBleed ? '' : 'rounded-card border border-line'}`}
      role="application"
      aria-label={t('map.ariaLabel')}
    />
  )
}
