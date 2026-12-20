import { Globe, Lock, Users } from 'lucide-react'
import { useTranslation } from '@/i18n'
import { PillChecklist } from '@/components/ui/PillChecklist'
import type { UserDirectoryItem, Visibility } from '@/types'

// Sharing fields used by both entity edit forms (trip and project). `prefix`
// picks the i18n namespace ('tripEdit' | 'projectEdit'); both define the
// same keys for these labels.

const VISIBILITY_OPTIONS: { value: Visibility; labelKey: string; icon: typeof Globe }[] = [
  { value: 'all', labelKey: 'visibility.optionAll', icon: Globe },
  { value: 'specific', labelKey: 'visibility.optionSpecific', icon: Users },
  { value: 'private', labelKey: 'visibility.optionPrivate', icon: Lock },
]

interface VisibilitySelectProps {
  prefix: string
  value: Visibility
  onChange: (value: Visibility) => void
}

export function VisibilitySelect({ prefix, value, onChange }: VisibilitySelectProps) {
  const { t } = useTranslation()
  const labelId = 'visibility-label'
  return (
    <div>
      <span id={labelId} className="mb-1.5 block text-sm font-medium">
        {t(`${prefix}.visibilityLabel`)}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {VISIBILITY_OPTIONS.map(({ value: optValue, labelKey, icon: Icon }) => {
          const selected = value === optValue
          return (
            <button
              key={optValue}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(optValue)}
              className={`inline-flex items-center gap-1.5 rounded-pill border px-3.5 py-2 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                selected
                  ? 'border-primary bg-primary-tint text-primary dark:bg-primary/20 dark:text-primary-200'
                  : 'border-line bg-surface text-muted hover:bg-fill/50 hover:text-ink'
              }`}
            >
              <Icon size={15} aria-hidden="true" />
              {t(labelKey)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

interface VisibleUsersFieldProps {
  prefix: string
  users: UserDirectoryItem[]
  selectedIds: number[]
  onToggle: (id: number) => void
}

export function VisibleUsersField({ prefix, users, selectedIds, onToggle }: VisibleUsersFieldProps) {
  const { t } = useTranslation()
  return (
    <div>
      <label className="mb-1 block text-sm font-medium">{t(`${prefix}.visibleToLabel`)}</label>
      <PillChecklist
        items={users.map((u) => ({ id: u.id, label: u.username }))}
        selectedIds={selectedIds}
        onToggle={onToggle}
        emptyMessage={t(`${prefix}.noOtherUsers`)}
      />
    </div>
  )
}
