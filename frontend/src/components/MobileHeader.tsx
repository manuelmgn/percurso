import { Link, NavLink } from 'react-router-dom'
import { Bell, Search, ShieldCheck } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { useAuth } from '@/context/AuthContext'
import { useUnreadCount } from '@/context/UnreadCountContext'
import { prefetchRoute } from '@/routes'

const iconButtonClass = (isActive: boolean) =>
  `relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors ${
    isActive
      ? 'bg-primary-tint text-primary dark:bg-primary/20'
      : 'bg-bg text-ink hover:bg-line/60 dark:bg-fill/60 dark:hover:bg-fill'
  }`

/**
 * Mobile-only top bar, always visible above the content: app logo + wordmark
 * on the left, quick actions (search, notifications, admin, profile) on the
 * right so every section is reachable from any screen. Sticky so it stays put
 * while scrolling; safe-area inset keeps it clear of notches.
 */
export function MobileHeader() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { unreadCount } = useUnreadCount()

  const prefetch = (to: string) => () => prefetchRoute(to)

  return (
    <header
      className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-line bg-surface/90 px-4 py-2.5 backdrop-blur-md md:hidden"
      style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))' }}
    >
      <Link
        to="/"
        className="flex min-w-0 items-center gap-2.5 rounded-2xl pr-2 transition-opacity hover:opacity-85"
        aria-label={t('nav.home')}
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-tint dark:bg-primary/20">
          <img src="/images/percurso-icono.svg" alt="" className="h-6 w-6" />
        </span>
        <span className="truncate font-display text-lg font-bold tracking-tight text-primary">{t('app.name')}</span>
      </Link>

      <div className="flex shrink-0 items-center gap-1.5">
        <NavLink
          to="/pesquisa"
          onTouchStart={prefetch('/pesquisa')}
          onFocus={prefetch('/pesquisa')}
          aria-label={t('nav.search')}
          title={t('nav.search')}
          className={({ isActive }) => iconButtonClass(isActive)}
        >
          <Search size={19} aria-hidden="true" />
        </NavLink>

        <NavLink
          to="/notificacoes"
          onTouchStart={prefetch('/notificacoes')}
          onFocus={prefetch('/notificacoes')}
          aria-label={t('nav.notifications')}
          title={t('nav.notifications')}
          className={({ isActive }) => iconButtonClass(isActive)}
        >
          <Bell size={19} aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </NavLink>

        {user?.role === 'admin' && (
          <NavLink
            to="/admin"
            onTouchStart={prefetch('/admin')}
            onFocus={prefetch('/admin')}
            aria-label={t('nav.admin')}
            title={t('nav.admin')}
            className={({ isActive }) => iconButtonClass(isActive)}
          >
            <ShieldCheck size={19} aria-hidden="true" />
          </NavLink>
        )}

        <NavLink
          to="/definicoes"
          onTouchStart={prefetch('/definicoes')}
          onFocus={prefetch('/definicoes')}
          aria-label={t('nav.settings')}
          title={t('nav.settings')}
          className={({ isActive }) =>
            `grid h-10 w-10 shrink-0 place-items-center rounded-full p-0 transition-opacity hover:opacity-85 ${
              isActive ? 'ring-2 ring-primary ring-offset-2 ring-offset-surface' : ''
            }`
          }
        >
          {user?.avatar_url ? (
            <img
              src={user.avatar_url}
              alt=""
              className="h-9 w-9 rounded-full object-cover ring-2 ring-primary/20"
            />
          ) : (
            <span className="grid h-9 w-9 place-items-center rounded-full bg-brand font-display text-sm font-bold text-white">
              {user?.username.charAt(0).toUpperCase() ?? '?'}
            </span>
          )}
        </NavLink>
      </div>
    </header>
  )
}
