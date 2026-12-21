import { useState, useRef, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from '@/i18n'
import { useAuth } from '@/context/AuthContext'
import { useTheme } from '@/components/ThemeProvider'
import { api } from '@/api'
import { PageShell } from '@/components/PageShell'
import { getErrorMessage } from '@/hooks/useApiResource'
import { useFlashMessage } from '@/hooks/useFlashMessage'
import { useModalA11y } from '@/hooks/useModalA11y'
import { AlertBanner } from '@/components/ui/ErrorBanner'
import { formatDate, formatDateTime, entityDetailPath } from '@/utils/format'
import { isPushEnabled, subscribePush, unsubscribePush } from '@/utils/push'
import type { ActivityItem, ImmichStatus, ThemePreference, TripCreationMode } from '@/types'
import { Sun, Moon, Monitor, CircleUser, ArrowRight, Camera, HardDrive, LogOut, Trash2, Eye, EyeOff, PenLine } from 'lucide-react'

const activityActionKeys: Record<ActivityItem['action'], string> = {
  created: 'dashboard.activityCreated',
  updated: 'dashboard.activityUpdated',
  deleted: 'dashboard.activityDeleted',
}

const activityEntityKeys: Record<ActivityItem['entity_type'], string> = {
  trip: 'dashboard.activityTrip',
  project: 'dashboard.activityProject',
  place: 'dashboard.activityPlace',
  user: 'dashboard.activityUser',
}

function activityEntityPath(activity: ActivityItem): string | null {
  if (activity.action === 'deleted') return null
  return entityDetailPath(activity.entity_type, activity.entity_id)
}

// Curated IANA timezones offered in the preferences selector
const TIMEZONES = [
  'Europe/Lisbon',
  'Atlantic/Azores',
  'Atlantic/Madeira',
  'Europe/Madrid',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Moscow',
  'America/Sao_Paulo',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Mexico_City',
  'America/Argentina/Buenos_Aires',
  'Africa/Luanda',
  'Africa/Maputo',
  'Asia/Macau',
  'Asia/Dili',
  'UTC',
]

// Must match ALLOWED_DATE_FORMATS in backend/app/routers/me.py
const DATE_FORMATS = [
  { value: '%d/%m/%Y', label: 'dd/mm/aaaa' },
  { value: '%m/%d/%Y', label: 'mm/dd/aaaa' },
  { value: '%Y-%m-%d', label: 'aaaa-mm-dd' },
]

function DeleteAccountModal({
  error,
  isDeleting,
  onClose,
  onConfirm,
}: {
  error: string
  isDeleting: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  // Esc, focus trap, scroll lock and focus restore are all in the hook.
  const containerRef = useModalA11y<HTMLDivElement>(onClose)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        className="card w-full max-w-md p-6 shadow-pop focus:outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="delete-modal-title" className="font-display text-lg font-bold text-red-600 dark:text-red-400">
          {t('settings.deleteModalTitle')}
        </h3>
        <p className="mt-2 text-sm text-muted">
          {t('settings.deleteModalWarning')}
        </p>

        <AlertBanner className="mt-3" message={error} />

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="btn-outline"
          >
            {t('actions.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="btn-danger"
          >
            {isDeleting ? t('settings.deleting') : t('settings.deleteConfirm')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function SettingsPage() {
  const { t } = useTranslation()
  const { user, refreshUser, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()

  // Profile - Username
  const [usernameInput, setUsernameInput] = useState(user?.username || '')
  const [isSavingUsername, setIsSavingUsername] = useState(false)
  const [usernameMessage, flashUsernameMessage, clearUsernameMessage] = useFlashMessage()
  const [usernameError, setUsernameError] = useState('')

  useEffect(() => {
    if (user?.username) {
      setUsernameInput(user.username)
    }
  }, [user?.username])

  // Profile - Avatar
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false)
  const [avatarError, setAvatarError] = useState('')

  // Preferences
  const [prefsError, setPrefsError] = useState('')
  const [prefsSuccess, flashPrefsSuccess, clearPrefsSuccess] = useFlashMessage(2500)

  // Push notifications
  const [pushState, setPushState] = useState<'checking' | 'enabled' | 'disabled' | 'denied' | 'unsupported'>('checking')
  const [isTogglingPush, setIsTogglingPush] = useState(false)

  // Immich personal API key
  const [immichStatus, setImmichStatus] = useState<ImmichStatus | null>(null)
  const [immichKeyInput, setImmichKeyInput] = useState('')
  const [isSavingImmich, setIsSavingImmich] = useState(false)
  const [isRemovingImmich, setIsRemovingImmich] = useState(false)
  const [isSavingTripMode, setIsSavingTripMode] = useState(false)
  const [immichMessage, flashImmichMessage, clearImmichMessage] = useFlashMessage()
  const [immichError, setImmichError] = useState('')

  useEffect(() => {
    let cancelled = false
    api.immich
      .status()
      .then((res) => {
        if (!cancelled) setImmichStatus(res)
      })
      .catch(() => {
        if (!cancelled) {
          setImmichStatus({ enabled: false, server_configured: false, has_api_key: false, public_url: null })
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const check = async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setPushState('unsupported')
        return
      }
      if (Notification.permission === 'denied') {
        setPushState('denied')
        return
      }
      const enabled = await isPushEnabled()
      setPushState(enabled ? 'enabled' : 'disabled')
    }
    check()
  }, [])

  // Account - Password
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [passwordMessage, flashPasswordMessage, clearPasswordMessage] = useFlashMessage()
  const [passwordError, setPasswordError] = useState('')
  const [isChangingPassword, setIsChangingPassword] = useState(false)

  // Account - Delete
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  // Recent Activity
  const [activities, setActivities] = useState<ActivityItem[]>([])
  const [isLoadingActivities, setIsLoadingActivities] = useState(true)

  useEffect(() => {
    const loadActivities = async () => {
      try {
        setIsLoadingActivities(true)
        const data = await api.activities.list()
        setActivities(data)
      } catch {
        // Silently fail if activities cannot be fetched
      } finally {
        setIsLoadingActivities(false)
      }
    }
    loadActivities()
  }, [])

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setAvatarError('')
    setIsUploadingAvatar(true)
    try {
      await api.me.uploadAvatar(file)
      await refreshUser()
    } catch (err) {
      setAvatarError(getErrorMessage(err, t('profile.avatarError')))
    } finally {
      setIsUploadingAvatar(false)
    }
  }

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = usernameInput.trim().toLowerCase()
    if (!trimmed || trimmed === user?.username) return

    setUsernameError('')
    clearUsernameMessage()
    setIsSavingUsername(true)

    try {
      await api.me.update({ username: trimmed })
      await refreshUser()
      flashUsernameMessage(t('settings.usernameUpdated'))
    } catch (err) {
      setUsernameError(getErrorMessage(err, t('settings.usernameError')))
    } finally {
      setIsSavingUsername(false)
    }
  }

  const handleThemeChange = async (newTheme: ThemePreference) => {
    setTheme(newTheme)
    try {
      await api.me.update({ theme: newTheme })
      await refreshUser()
    } catch {
      // ignore persistence error
    }
  }

  const handlePreferenceChange = async (prefs: { timezone?: string; date_format?: string; yearly_trip_goal?: number }) => {
    setPrefsError('')
    clearPrefsSuccess()
    try {
      await api.me.update(prefs)
      await refreshUser()
      flashPrefsSuccess(t('settings.preferencesSaved'))
    } catch (err) {
      setPrefsError(getErrorMessage(err))
    }
  }

  // The yearly goal commits on blur/Enter, not per keystroke: typing 500 used
  // to fire a PATCH + full refreshUser for every digit.
  const [goalDraft, setGoalDraft] = useState(user?.yearly_trip_goal?.toString() ?? '')
  useEffect(() => {
    setGoalDraft(user?.yearly_trip_goal?.toString() ?? '')
  }, [user?.yearly_trip_goal])
  const commitGoalDraft = () => {
    if (!user) return
    const raw = goalDraft.trim()
    const value = raw === '' ? 0 : Number(raw)
    const invalid = !Number.isFinite(value) || value < 0 || value > 1000
    if (invalid) {
      // Restore the currently saved value; empty means "no goal" (0).
      setGoalDraft((user.yearly_trip_goal ?? '').toString())
      return
    }
    if (value === (user.yearly_trip_goal ?? 0)) return // unchanged → no request
    handlePreferenceChange({ yearly_trip_goal: value })
  }

  const handlePushToggle = async () => {
    setIsTogglingPush(true)
    try {
      if (pushState === 'enabled') {
        await unsubscribePush()
        setPushState('disabled')
      } else {
        await subscribePush()
        setPushState('enabled')
      }
    } catch {
      if (Notification.permission === 'denied') {
        setPushState('denied')
      }
    } finally {
      setIsTogglingPush(false)
    }
  }

  const handleDefaultTripModeChange = async (mode: TripCreationMode) => {
    if (isSavingTripMode || (user?.default_trip_mode ?? 'manual') === mode) return
    setImmichError('')
    clearImmichMessage()
    setIsSavingTripMode(true)
    try {
      await api.me.update({ default_trip_mode: mode })
      await refreshUser()
      flashImmichMessage(t('settings.preferencesSaved'))
    } catch (err) {
      setImmichError(getErrorMessage(err))
    } finally {
      setIsSavingTripMode(false)
    }
  }

  const handleSaveImmichKey = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = immichKeyInput.trim()
    if (!trimmed || isSavingImmich) return
    setImmichError('')
    clearImmichMessage()
    setIsSavingImmich(true)
    try {
      const updated = await api.immich.setKey(trimmed)
      setImmichStatus(updated)
      setImmichKeyInput('')
      flashImmichMessage(t('settings.immichSaved'))
    } catch (err) {
      setImmichError(getErrorMessage(err, t('settings.immichSaveError')))
    } finally {
      setIsSavingImmich(false)
    }
  }

  const handleRemoveImmichKey = async () => {
    if (isRemovingImmich) return
    setImmichError('')
    clearImmichMessage()
    setIsRemovingImmich(true)
    try {
      const updated = await api.immich.deleteKey()
      setImmichStatus(updated)
      flashImmichMessage(t('settings.immichRemoved'))
    } catch (err) {
      setImmichError(getErrorMessage(err, t('settings.immichRemoveError')))
    } finally {
      setIsRemovingImmich(false)
    }
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault()
    clearPasswordMessage()
    setPasswordError('')
    setIsChangingPassword(true)
    try {
      await api.me.changePassword({ current_password: currentPassword, new_password: newPassword })
      flashPasswordMessage(t('profile.passwordChanged'))
      setCurrentPassword('')
      setNewPassword('')
    } catch (err) {
      setPasswordError(getErrorMessage(err, t('profile.passwordError')))
    } finally {
      setIsChangingPassword(false)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleteError('')
    setIsDeletingAccount(true)
    try {
      await api.me.deleteAccount()
      setShowDeleteModal(false)
      await logout()
      navigate('/login')
    } catch (err) {
      setDeleteError(getErrorMessage(err, t('settings.deleteError')))
      setIsDeletingAccount(false)
    }
  }

  const themeOptions: { value: ThemePreference; label: string; icon: React.ReactNode }[] = [
    {
      value: 'light',
      label: t('profile.themeLight'),
      icon: (
        <Sun size={20} />
      ),
    },
    {
      value: 'dark',
      label: t('profile.themeDark'),
      icon: (
        <Moon size={20} />
      ),
    },
    {
      value: 'system',
      label: t('profile.themeSystem'),
      icon: (
        <Monitor size={20} />
      ),
    },
  ]

  return (
    <PageShell skeleton="settings" className="space-y-8 pb-12">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t('settings.title')}</h1>
      </div>

      {/* SECTION 1: PROFILE */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">{t('profile.title')}</h2>
        <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
          {/* Div 1 (left): link to view the profile */}
          <div className="card flex flex-col justify-between">
            <div>
              <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-100 text-primary-700 dark:bg-primary-950/60 dark:text-primary-300">
                <CircleUser size={24} />
              </div>
              <h3 className="font-display text-lg font-semibold text-ink">
                {t('settings.profilePublicTitle')}
              </h3>
              <p className="mt-2 text-sm text-muted">
                {t('settings.profilePublicDescription')}
              </p>
            </div>

            <div className="pt-6">
              <Link
                to={`/utilizadores/${user?.username}`}
                className="btn-primary inline-flex w-full items-center justify-center gap-2 sm:w-auto"
              >
                <span>{t('settings.viewProfile')}</span>
                <ArrowRight size={16} />
              </Link>
            </div>
          </div>

          {/* Div 2 (right): centred image above with hover-to-change + public name field */}
          <div className="card flex flex-col items-center p-6 text-center">
            <AlertBanner className="mb-4 w-full rounded-xl" message={avatarError} />

            {/* Centred image with hover-to-change */}
            <div className="group relative">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={isUploadingAvatar}
                aria-label={t('settings.avatarAria')}
                className="relative block h-28 w-28 rounded-full shadow-md ring-2 ring-primary/20 transition-transform duration-200 focus:outline-none focus:ring-2 focus:ring-primary group-hover:scale-[1.02]"
              >
                {user?.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.username}
                    className="h-full w-full rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-primary-100 font-display text-4xl font-bold text-primary-700 dark:bg-primary-900/40 dark:text-primary-300">
                    {user?.username ? user.username.charAt(0).toUpperCase() : 'U'}
                  </div>
                )}

                {/* Overlay shown on hover (desktop); the camera badge below is
                    always visible so touch users know the photo is editable. */}
                <div className="absolute inset-0 flex flex-col items-center justify-center rounded-full bg-black/60 p-2 text-white opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100">
                  <Camera size={24} />
                  <span className="mt-1 text-xs font-semibold">
                    {isUploadingAvatar ? t('profile.avatarUploading') : t('settings.changePhoto')}
                  </span>
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 grid h-9 w-9 place-items-center rounded-full border-2 border-surface bg-primary text-white shadow-pop">
                  <Camera size={15} aria-hidden="true" />
                </span>
              </button>
            </div>

            <p className="mt-2 text-xs text-muted">
              {t('settings.avatarHint')}
            </p>

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/heic"
              className="hidden"
              onChange={handleAvatarChange}
              aria-hidden="true"
            />

            {/* Editable field for the public name */}
            <form onSubmit={handleSaveUsername} className="mt-5 w-full text-left">
              <label htmlFor="settings-username" className="mb-1 block text-sm font-medium text-ink">
                {t('settings.publicNameLabel')}
              </label>

              <AlertBanner small className="mb-2" message={usernameMessage} variant="success" />
              <AlertBanner small className="mb-2" message={usernameError} />

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="settings-username"
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  required
                  minLength={2}
                  maxLength={64}
                  className="input flex-1"
                  placeholder={t('settings.publicNameLabel')}
                />
                <button
                  type="submit"
                  disabled={isSavingUsername || usernameInput.trim().toLowerCase() === user?.username}
                  className="btn-primary w-full shrink-0 sm:w-auto"
                >
                  {isSavingUsername ? t('settings.saving') : t('actions.save')}
                </button>
              </div>
              <p className="mt-1 text-xs text-muted">
                {t('settings.publicNameHint')}
              </p>
            </form>
          </div>
        </div>
      </section>

      {/* SECTION 2: PREFERENCES */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">{t('profile.preferences')}</h2>
        <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
          {/* Div 1: theme choice */}
          <div className="card space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-ink">
                {t('settings.themeSection')}
              </h3>
              <p className="mt-1 text-sm text-muted">
                {t('settings.themeDescription')}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {themeOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleThemeChange(opt.value)}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl p-3.5 text-sm font-medium transition-all ${
                    theme === opt.value
                      ? 'bg-primary-600 text-white shadow-md ring-2 ring-primary/30'
                      : 'bg-line/40 text-ink hover:bg-line dark:hover:bg-fill'
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Div 2: timezone and date/time formats */}
          <div className="card space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-ink">
                {t('settings.timezoneDatesSection')}
              </h3>
              <p className="mt-1 text-sm text-muted">
                {t('settings.timezoneDatesDescription')}
              </p>
            </div>

            <AlertBanner small message={prefsSuccess} variant="success" />
            <AlertBanner small message={prefsError} />

            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-ink" htmlFor="settings-tz">
                  {t('settings.timezoneLabel')}
                </label>
                <select
                  id="settings-tz"
                  value={user?.timezone || 'Europe/Lisbon'}
                  onChange={(e) => handlePreferenceChange({ timezone: e.target.value })}
                  className="input"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>{tz}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-ink" htmlFor="settings-df">
                  {t('profile.dateFormat')}
                </label>
                <select
                  id="settings-df"
                  value={user?.date_format || '%d/%m/%Y'}
                  onChange={(e) => handlePreferenceChange({ date_format: e.target.value })}
                  className="input"
                >
                  {DATE_FORMATS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label} ({formatDate(new Date(), { date_format: f.value, timezone: user?.timezone })})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-ink" htmlFor="settings-goal">
                  {t('settings.yearlyGoalLabel')}
                </label>
                <input
                  id="settings-goal"
                  type="number"
                  min={0}
                  max={1000}
                  value={goalDraft}
                  placeholder={t('settings.yearlyGoalPlaceholder')}
                  onChange={(e) => setGoalDraft(e.target.value)}
                  onBlur={commitGoalDraft}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                  className="input"
                />
                <p className="mt-1 text-xs text-muted">
                  {t('settings.yearlyGoalHint')}
                </p>
              </div>
            </div>
          </div>

          {/* Div 3 (full width): push notifications */}
          <div className="card space-y-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-base font-semibold text-ink">
                  {t('settings.pushTitle')}
                </h3>
                <p className="mt-1 text-sm text-muted">
                  {pushState === 'denied'
                    ? t('settings.pushDenied')
                    : pushState === 'unsupported'
                      ? t('settings.pushUnsupported')
                      : t('settings.pushDescription')}
                </p>
              </div>
              {pushState !== 'unsupported' && pushState !== 'denied' && pushState !== 'checking' && (
                <button
                  type="button"
                  onClick={handlePushToggle}
                  disabled={isTogglingPush}
                  className={pushState === 'enabled' ? 'btn-outline shrink-0' : 'btn-primary shrink-0'}
                >
                  {isTogglingPush
                    ? t('settings.saving')
                    : pushState === 'enabled'
                      ? t('settings.pushDisable')
                      : t('settings.pushEnable')}
                </button>
              )}
            </div>
            {pushState === 'enabled' && (
              <p className="text-xs text-green-700 dark:text-green-300">{t('settings.pushEnabled')}</p>
            )}
          </div>

          {/* Div 4 (full width): personal Immich API key (shown only when the server has Immich configured) */}
          {immichStatus?.server_configured && (
            <div className="card space-y-4 md:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 font-display text-base font-semibold text-ink">
                    <HardDrive size={16} className="text-primary" aria-hidden="true" />
                    {t('settings.immichTitle')}
                  </h3>
                  <p className="mt-1 text-sm text-muted">
                    {t('settings.immichDescription')}
                  </p>
                </div>
                {immichStatus.has_api_key && (
                  <button
                    type="button"
                    onClick={handleRemoveImmichKey}
                    disabled={isRemovingImmich || isSavingImmich}
                    className="btn-outline shrink-0 text-muted hover:text-red-600"
                  >
                    {isRemovingImmich ? t('settings.saving') : t('settings.immichRemove')}
                  </button>
                )}
              </div>

              {immichStatus.has_api_key && (
                <p className="text-xs text-green-700 dark:text-green-300">{t('settings.immichConfigured')}</p>
              )}

              <AlertBanner small message={immichMessage} variant="success" />
              <AlertBanner small message={immichError} />

              <form onSubmit={handleSaveImmichKey} className="space-y-2">
                <label htmlFor="settings-immich-key" className="block text-sm font-medium text-ink">
                  {t('settings.immichKeyLabel')}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="settings-immich-key"
                    type="password"
                    autoComplete="off"
                    value={immichKeyInput}
                    onChange={(e) => {
                      setImmichKeyInput(e.target.value)
                      setImmichError('')
                    }}
                    placeholder={t('settings.immichKeyPlaceholder')}
                    className="input flex-1"
                    maxLength={512}
                  />
                  <button
                    type="submit"
                    disabled={isSavingImmich || isRemovingImmich || !immichKeyInput.trim()}
                    className="btn-primary shrink-0"
                  >
                    {isSavingImmich ? t('settings.saving') : t('settings.immichSave')}
                  </button>
                </div>
                <p className="text-xs text-muted">{t('settings.immichKeyHint')}</p>
              </form>

              <div className="border-t border-line pt-4 space-y-2.5">
                <div>
                  <p className="text-sm font-medium text-ink">{t('settings.defaultTripModeLabel')}</p>
                  <p className="mt-0.5 text-xs text-muted">{t('settings.defaultTripModeHint')}</p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:max-w-md">
                  <button
                    type="button"
                    disabled={isSavingTripMode}
                    aria-pressed={(user?.default_trip_mode ?? 'manual') === 'manual'}
                    onClick={() => handleDefaultTripModeChange('manual')}
                    className={`flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all disabled:opacity-60 ${
                      (user?.default_trip_mode ?? 'manual') === 'manual'
                        ? 'bg-primary-600 text-white shadow-md ring-2 ring-primary/30'
                        : 'bg-line/40 text-ink hover:bg-line dark:hover:bg-fill'
                    }`}
                  >
                    <PenLine size={16} aria-hidden="true" />
                    <span>{t('settings.defaultTripModeManual')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSavingTripMode}
                    aria-pressed={user?.default_trip_mode === 'immich'}
                    onClick={() => handleDefaultTripModeChange('immich')}
                    className={`flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all disabled:opacity-60 ${
                      user?.default_trip_mode === 'immich'
                        ? 'bg-primary-600 text-white shadow-md ring-2 ring-primary/30'
                        : 'bg-line/40 text-ink hover:bg-line dark:hover:bg-fill'
                    }`}
                  >
                    <HardDrive size={16} aria-hidden="true" />
                    <span>{t('settings.defaultTripModeImmich')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION: RECENT ACTIVITY */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">
          {t('dashboard.recentActivity')}
        </h2>
        <div className="card">
          {isLoadingActivities ? (
            <div className="flex items-center justify-center py-6" role="status">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
          ) : activities.length === 0 ? (
            <p className="text-sm text-muted">
              {t('settings.noActivity')}
            </p>
          ) : (
            <ul className="space-y-3">
              {activities.map((activity) => {
                const path = activityEntityPath(activity)
                return (
                  <li key={activity.id} className="flex flex-col gap-0.5 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                    <p className="text-ink">
                      <span className="font-medium text-ink">
                        {activity.user_username}
                      </span>{' '}
                      {t(activityActionKeys[activity.action])} {t(activityEntityKeys[activity.entity_type])}{' '}
                      {path ? (
                        <Link
                          to={path}
                          className="font-medium text-primary-700 hover:underline dark:text-primary-300"
                        >
                          {activity.entity_name}
                        </Link>
                      ) : (
                        <span className="font-medium">{activity.entity_name}</span>
                      )}
                    </p>
                    <span className="text-xs text-muted sm:shrink-0">
                      {formatDateTime(activity.created_at, user)}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      {/* SECTION 3: ACCOUNT */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-ink">{t('settings.accountSection')}</h2>
        <div className="card space-y-6">
          {/* Subsection: change password */}
          <div>
            <h3 className="font-display text-base font-semibold text-ink">
              {t('settings.passwordSection')}
            </h3>
            <p className="mt-1 text-sm text-muted">
              {t('settings.passwordDescription')}
            </p>

            <AlertBanner className="mt-3" message={passwordMessage} variant="success" />
            <AlertBanner className="mt-3" message={passwordError} />

            <form onSubmit={handlePasswordChange} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="settings-current-password" className="mb-1 block text-sm font-medium text-ink">
                    {t('profile.currentPassword')}
                  </label>
                  <div className="relative">
                    <input
                      id="settings-current-password"
                      type={showCurrentPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="input pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((v) => !v)}
                      aria-label={showCurrentPassword ? t('login.hidePassword') : t('login.showPassword')}
                      aria-pressed={showCurrentPassword}
                      title={showCurrentPassword ? t('login.hidePassword') : t('login.showPassword')}
                      className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted transition-colors hover:bg-fill hover:text-ink"
                    >
                      {showCurrentPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="settings-new-password" className="mb-1 block text-sm font-medium text-ink">
                    {t('profile.newPassword')}
                  </label>
                  <div className="relative">
                    <input
                      id="settings-new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="input pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? t('login.hidePassword') : t('login.showPassword')}
                      aria-pressed={showNewPassword}
                      title={showNewPassword ? t('login.hidePassword') : t('login.showPassword')}
                      className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted transition-colors hover:bg-fill hover:text-ink"
                    >
                      {showNewPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isChangingPassword}
                className="btn-primary"
              >
                {isChangingPassword ? t('settings.changingPassword') : t('profile.passwordButton')}
              </button>
            </form>
          </div>

          {/* Subsection: log out & delete account */}
          <div className="border-t border-line/50 pt-6">
            <h3 className="font-display text-base font-semibold text-ink">
              {t('settings.accountActionsSection')}
            </h3>
            <p className="mt-1 text-sm text-muted">
              {t('settings.accountActionsDescription')}
            </p>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={logout}
                className="btn-outline inline-flex items-center justify-center gap-2"
              >
                <LogOut size={16} />
                <span>{t('settings.logoutButton')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDeleteError('')
                  setShowDeleteModal(true)
                }}
                className="btn-danger"
              >
                <Trash2 size={16} />
                <span>{t('settings.deleteAccount')}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* DELETE CONFIRMATION MODAL */}
      {showDeleteModal && (
        <DeleteAccountModal
          error={deleteError}
          isDeleting={isDeletingAccount}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteAccount}
        />
      )}
    </PageShell>
  )
}
