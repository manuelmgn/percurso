import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, History } from 'lucide-react'
import { api } from '@/api'
import { useTranslation } from '@/i18n'
import { formatTripDateRange, formatTripTitle, type DatePrefs } from '@/utils/format'
import type { TripListItem } from '@/types'

interface MemoryMatch {
  trip: TripListItem
  yearsAgo: number
}

function toLocalISODate(d: Date): string {
  const y = String(d.getFullYear()).padStart(4, '0')
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Find trips that were active on today, yesterday, or tomorrow N years ago
 * (N = 1, 2, 3, ...), returning each matching trip once.
 */
function findMemories(trips: TripListItem[], now: Date): MemoryMatch[] {
  if (trips.length === 0) return []

  const currentYear = now.getFullYear()
  let earliestYear = currentYear
  for (const trip of trips) {
    const startYear = Number.parseInt(trip.start_date.slice(0, 4), 10)
    if (Number.isFinite(startYear) && startYear < earliestYear) {
      earliestYear = startYear
    }
  }
  const maxYearsBack = currentYear - earliestYear
  if (maxYearsBack < 1) return []

  const seenTripIds = new Set<number>()
  const matches: MemoryMatch[] = []

  for (let yearsAgo = 1; yearsAgo <= maxYearsBack; yearsAgo++) {
    const targetDates = [-1, 0, 1].map((offset) =>
      toLocalISODate(new Date(currentYear - yearsAgo, now.getMonth(), now.getDate() + offset)),
    )
    for (const trip of trips) {
      if (seenTripIds.has(trip.id)) continue
      const isMatch = targetDates.some(
        (target) => trip.start_date <= target && trip.end_date >= target,
      )
      if (isMatch) {
        seenTripIds.add(trip.id)
        matches.push({ trip, yearsAgo })
      }
    }
  }

  return matches
}

function MemoryCard({ trip, yearsAgo, prefs }: { trip: TripListItem; yearsAgo: number; prefs?: DatePrefs | null }) {
  const { t } = useTranslation()
  const [fallbackPhotoUrl, setFallbackPhotoUrl] = useState<string | null>(null)
  const [imgFailed, setImgFailed] = useState(false)

  // If the trip has no explicit cover photo, check whether it has any uploaded
  // photo so memories still surface a picture when available.
  useEffect(() => {
    if (trip.cover_photo_url) return
    let cancelled = false
    api.photos
      .list(trip.id)
      .then((photos) => {
        if (!cancelled && photos.length > 0) {
          setFallbackPhotoUrl(photos[0].url)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [trip.id, trip.cover_photo_url])

  const photoUrl = !imgFailed ? (trip.cover_photo_url ?? fallbackPhotoUrl) : null
  const agoLabel = t(yearsAgo === 1 ? 'dashboard.memoriesAgo.one' : 'dashboard.memoriesAgo.other', {
    count: yearsAgo,
  })
  const title = formatTripTitle(trip, prefs)

  return (
    <Link
      to={`/viagens/${trip.id}`}
      className="card group flex h-full flex-col gap-3 p-3 hover:translate-y-0 hover:shadow-card active:scale-100 dark:hover:shadow-none"
    >
      {photoUrl && (
        <div className="relative overflow-hidden rounded-2xl">
          <img
            src={photoUrl}
            alt={title}
            className="h-40 w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] dark:brightness-[0.85]"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
          <span className="status-chip absolute left-3 top-3 bg-white/80 text-ink backdrop-blur-sm dark:bg-black/60 dark:text-white">
            {agoLabel}
          </span>
        </div>
      )}

      <div className="flex flex-1 flex-col gap-1.5 px-2 pb-1.5 pt-0.5">
        {!photoUrl && (
          <div>
            <span className="status-chip bg-primary-tint text-primary dark:bg-primary/20 dark:text-primary-300">
              {agoLabel}
            </span>
          </div>
        )}
        <h3 className="truncate font-display text-[17px] font-bold leading-[1.375]" title={title}>
          {title}
        </h3>
        <div className="relative h-5">
          <div className="flex h-full items-center gap-1.5 text-[13px] text-muted transition-opacity duration-200 group-hover:opacity-0">
            <CalendarDays size={13} className="shrink-0" aria-hidden="true" />
            <span className="truncate tabular-nums">
              {formatTripDateRange(trip.start_date, trip.end_date, prefs, true)}
            </span>
          </div>
          <span className="pointer-events-none absolute inset-0 inline-flex items-center gap-1 text-[13px] font-semibold text-primary opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            {t('trips.viewRoute')} <ArrowRight size={13} aria-hidden="true" />
          </span>
        </div>
      </div>
    </Link>
  )
}

export function MemoriesSection({ trips, prefs }: { trips: TripListItem[]; prefs?: DatePrefs | null }) {
  const { t } = useTranslation()
  const memories = useMemo(() => findMemories(trips, new Date()), [trips])

  if (memories.length === 0) return null

  return (
    <section>
      <div className="mb-5 flex items-center gap-2">
        <History size={20} className="text-primary" aria-hidden="true" />
        <h2 className="font-display text-[22px] font-bold">{t('dashboard.memories')}</h2>
      </div>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {memories.map(({ trip, yearsAgo }, i) => (
          <div
            key={trip.id}
            className="animate-fade-up"
            style={{ animationDelay: `${i * 40}ms` }}
          >
            <MemoryCard trip={trip} yearsAgo={yearsAgo} prefs={prefs} />
          </div>
        ))}
      </div>
    </section>
  )
}
