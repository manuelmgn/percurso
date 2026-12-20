import { NavLink } from 'react-router-dom'
import { Briefcase, Compass, Home, MapPin, PieChart } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { prefetchRoute } from '@/routes'

const items = [
  { to: '/', icon: Home, key: 'nav.home', end: true },
  { to: '/viagens', icon: Compass, key: 'nav.trips' },
  { to: '/lugares', icon: MapPin, key: 'nav.places' },
  { to: '/projetos', icon: Briefcase, key: 'nav.projects' },
  { to: '/estatisticas', icon: PieChart, key: 'nav.stats' },
]

export function MobileNav() {
  const { t } = useTranslation()

  return (
    <nav
      className="fixed inset-x-3 z-40 flex items-stretch justify-between gap-0.5 rounded-[28px] bg-surface px-1.5 py-1.5 shadow-pop md:hidden dark:border dark:border-line"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      aria-label={t('nav.main')}
    >
      {items.map(({ to, icon: Icon, key, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onTouchStart={() => prefetchRoute(to)}
          onFocus={() => prefetchRoute(to)}
          className={({ isActive }) =>
            `flex min-h-[48px] flex-1 flex-col items-center justify-center gap-1 rounded-pill px-1 py-1.5 text-[10px] font-medium leading-none transition-colors ${
              isActive
                ? 'bg-primary-tint font-semibold text-primary dark:bg-primary/20'
                : 'text-muted hover:text-ink'
            }`
          }
        >
          <Icon size={20} strokeWidth={2} aria-hidden="true" />
          <span className="max-w-full truncate">{t(key)}</span>
        </NavLink>
      ))}
    </nav>
  )
}
