import { Link, NavLink } from 'react-router-dom'
import {
  Bell,
  Briefcase,
  Compass,
  Home,
  LogOut,
  MapPin,
  PieChart,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { useTranslation } from '@/i18n'
import { useAuth } from '@/context/AuthContext'
import { useUnreadCount } from '@/context/UnreadCountContext'
import { prefetchRoute } from '@/routes'

const principalItems = [
  { to: '/', icon: Home, key: 'nav.home', end: true },
  { to: '/viagens', icon: Compass, key: 'nav.trips' },
  { to: '/projetos', icon: Briefcase, key: 'nav.projects' },
  { to: '/lugares', icon: MapPin, key: 'nav.places' },
]

const exploreItems = [
  { to: '/estatisticas', icon: PieChart, key: 'nav.stats' },
  { to: '/pesquisa', icon: Search, key: 'nav.search' },
  { to: '/notificacoes', icon: Bell, key: 'nav.notifications' },
]

export function Sidebar() {
  const { t } = useTranslation()
  const { user, logout } = useAuth()
  const { unreadCount } = useUnreadCount()

  const renderItem = ({ to, icon: Icon, key, end }: { to: string; icon: typeof Home; key: string; end?: boolean }) => (
    <NavLink
      key={to}
      to={to}
      end={end}
      onMouseEnter={() => prefetchRoute(to)}
      onFocus={() => prefetchRoute(to)}
      onTouchStart={() => prefetchRoute(to)}
      className={({ isActive }) =>
        `nav-item ${isActive ? 'bg-primary-tint font-semibold text-primary dark:bg-primary/20' : ''}`
      }
    >
      {({ isActive }) => (
        <>
          <span className="relative">
            <Icon size={18} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
            {to === '/notificacoes' && unreadCount > 0 && (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </span>
          {t(key)}
        </>
      )}
    </NavLink>
  )

  return (
    <aside className="sticky top-6 m-6 hidden h-[calc(100vh-3rem)] w-[232px] shrink-0 flex-col rounded-card bg-surface p-4 shadow-card md:flex dark:border dark:border-line">
      {/* Logo: clicking it returns to the dashboard, like a wordmark link */}
      <Link
        to="/"
        className="flex items-center gap-3 rounded-2xl px-2 pt-2 transition-colors hover:opacity-85"
        aria-label={t('nav.home')}
      >
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary-tint dark:bg-primary/20">
          <img src="/images/percurso-icono.svg" alt="" className="h-7 w-7" />
        </div>
        <span className="font-display text-xl font-bold tracking-tight text-primary">{t('app.name')}</span>
      </Link>

      <Link
        to="/viagens/novo"
        onMouseEnter={() => prefetchRoute('/viagens/novo')}
        onFocus={() => prefetchRoute('/viagens/novo')}
        onTouchStart={() => prefetchRoute('/viagens/novo')}
        className="btn-primary mt-5 w-full"
      >
        <Plus size={16} aria-hidden="true" />
        {t('trips.create')}
      </Link>

      {/* Navigation, grouped in two sections for scannability */}
      <nav className="mt-5 flex flex-1 flex-col gap-1 overflow-y-auto" aria-label={t('nav.main')}>
        <p className="px-4 pb-1 text-[11px] font-bold uppercase tracking-[1.2px] text-muted">
          {t('sidebar.principal')}
        </p>
        {principalItems.map(renderItem)}

        <p className="mt-4 px-4 pb-1 text-[11px] font-bold uppercase tracking-[1.2px] text-muted">
          {t('sidebar.explore')}
        </p>
        {exploreItems.map(renderItem)}

        {user?.role === 'admin' && (
          <NavLink
            to="/admin"
            onMouseEnter={() => prefetchRoute('/admin')}
            onFocus={() => prefetchRoute('/admin')}
            onTouchStart={() => prefetchRoute('/admin')}
            className={({ isActive }) =>
              `nav-item ${isActive ? 'bg-primary-tint font-semibold text-primary dark:bg-primary/20' : ''}`
            }
          >
            {({ isActive }) => (
              <>
                <ShieldCheck size={18} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                {t('nav.admin')}
              </>
            )}
          </NavLink>
        )}
      </nav>

      {/* User */}
      <div className="mt-auto flex items-center gap-1 rounded-2xl bg-bg p-2 dark:border dark:border-line/60">
        <Link
          to="/definicoes"
          onMouseEnter={() => prefetchRoute('/definicoes')}
          onFocus={() => prefetchRoute('/definicoes')}
          onTouchStart={() => prefetchRoute('/definicoes')}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 transition-opacity hover:opacity-80"
        >
          {user?.avatar_url ? (
            <img src={user.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" />
          ) : (
            <div
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand font-display text-[13px] font-bold text-white"
              aria-hidden="true"
            >
              {user?.username.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{user?.username}</p>
            <p className="text-xs text-muted">{t('nav.profile')}</p>
          </div>
        </Link>
        <button
          onClick={logout}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-line/50 hover:text-ink dark:hover:bg-fill"
          aria-label={t('sidebar.logoutAria')}
          title={t('nav.logout')}
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  )
}
