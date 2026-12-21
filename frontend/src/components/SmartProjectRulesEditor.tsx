import { useMemo, useState } from 'react'
import { useTranslation } from '@/i18n'
import { PillChecklist } from '@/components/ui/PillChecklist'
import { PlaceTypeLabel } from '@/components/ui/PlaceTypeLabel'
import {
  PLACE_TYPES,
  type PlaceType,
  type SavedCompanion,
  type SmartFilterOptions,
  type SmartGroupBy,
  type SmartPersonMatch,
  type SmartProjectRules,
  type SmartScopeLevel,
  type UserDirectoryItem,
} from '@/types'
import { toggleId } from '@/utils/forms'
import { Plus, X } from 'lucide-react'

const GROUP_BY_OPTIONS: SmartGroupBy[] = ['places', 'country', 'region', 'province', 'municipality']
const SCOPE_LEVEL_OPTIONS: SmartScopeLevel[] = ['continent', 'country', 'region', 'province', 'municipality']

export const DEFAULT_SMART_RULES: SmartProjectRules = {
  group_by: 'places',
  user_ids: [],
  companion_names: [],
  person_match: 'any',
  year_from: null,
  year_to: null,
  place_types: [],
  scopes: [],
}

interface SmartProjectRulesEditorProps {
  rules: SmartProjectRules
  onChange: (next: SmartProjectRules) => void
  allUsers: UserDirectoryItem[]
  savedCompanions: SavedCompanion[]
  options: SmartFilterOptions | null
}

export function SmartProjectRulesEditor({
  rules,
  onChange,
  allUsers,
  savedCompanions,
  options,
}: SmartProjectRulesEditorProps) {
  const { t } = useTranslation()
  const [scopeLevel, setScopeLevel] = useState<SmartScopeLevel>('continent')
  const [scopeValue, setScopeValue] = useState('')
  const [companionDraft, setCompanionDraft] = useState('')

  const scopeSuggestions = useMemo(() => {
    if (!options) return []
    switch (scopeLevel) {
      case 'continent':
        return options.continents
      case 'country':
        return options.countries
      case 'region':
        return options.regions
      case 'province':
        return options.provinces
      case 'municipality':
        return options.municipalities
    }
  }, [options, scopeLevel])

  const update = (patch: Partial<SmartProjectRules>) => {
    onChange({ ...rules, ...patch })
  }

  const handleAddScope = (rawVal?: string) => {
    const val = (rawVal ?? scopeValue).trim()
    if (!val) return
    const exists = rules.scopes.some(
      (s) => s.level === scopeLevel && s.value.toLowerCase() === val.toLowerCase(),
    )
    if (!exists) {
      update({ scopes: [...rules.scopes, { level: scopeLevel, value: val }] })
    }
    setScopeValue('')
  }

  const handleRemoveScope = (index: number) => {
    update({ scopes: rules.scopes.filter((_, i) => i !== index) })
  }

  const handleAddCompanion = (rawName?: string) => {
    const name = (rawName ?? companionDraft).trim()
    if (!name) return
    const exists = rules.companion_names.some((c) => c.toLowerCase() === name.toLowerCase())
    if (!exists) {
      update({ companion_names: [...rules.companion_names, name] })
    }
    setCompanionDraft('')
  }

  const handleRemoveCompanion = (name: string) => {
    update({ companion_names: rules.companion_names.filter((c) => c !== name) })
  }

  const handleTogglePlaceType = (pt: PlaceType) => {
    const exists = rules.place_types.includes(pt)
    update({
      place_types: exists
        ? rules.place_types.filter((x) => x !== pt)
        : [...rules.place_types, pt],
    })
  }

  const parseYear = (raw: string): number | null => {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isInteger(parsed) ? parsed : null
  }

  const totalPeopleSelected = rules.user_ids.length + rules.companion_names.length
  const remainingSavedCompanions = savedCompanions.filter(
    (sc) => !rules.companion_names.some((c) => c.toLowerCase() === sc.name.toLowerCase()),
  )
  const yearsInvalid =
    rules.year_from !== null && rules.year_to !== null && rules.year_from > rules.year_to

  return (
    <div className="space-y-5 border-t border-line pt-4">
      <div>
        <h2 className="font-display text-base font-semibold text-ink">
          {t('smartProjects.rulesTitle')}
        </h2>
        <p className="mt-0.5 text-xs text-muted">{t('smartProjects.rulesHint')}</p>
      </div>

      {/* Group by / display granularity */}
      <div>
        <label className="mb-1.5 block text-sm font-medium" htmlFor="smart-group-by">
          {t('smartProjects.groupByLabel')}
        </label>
        <select
          id="smart-group-by"
          value={rules.group_by}
          onChange={(e) => update({ group_by: e.target.value as SmartGroupBy })}
          className="input"
        >
          {GROUP_BY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {t(`smartProjects.groupBy.${opt}`)}
            </option>
          ))}
        </select>
      </div>

      {/* Geographic scopes (OR across chips) */}
      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor="smart-scope-value">
          {t('smartProjects.scopesLabel')}
        </label>
        <p className="text-xs text-muted">{t('smartProjects.scopesHint')}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            aria-label={t('smartProjects.scopesLabel')}
            value={scopeLevel}
            onChange={(e) => {
              setScopeLevel(e.target.value as SmartScopeLevel)
              setScopeValue('')
            }}
            className="input sm:w-44"
          >
            {SCOPE_LEVEL_OPTIONS.map((lvl) => (
              <option key={lvl} value={lvl}>
                {t(`smartProjects.scopeLevel.${lvl}`)}
              </option>
            ))}
          </select>
          <div className="flex flex-1 gap-2">
            <input
              id="smart-scope-value"
              type="text"
              list={`smart-scope-suggestions-${scopeLevel}`}
              value={scopeValue}
              onChange={(e) => setScopeValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddScope()
                }
              }}
              placeholder={t('smartProjects.scopePlaceholder')}
              className="input flex-1"
            />
            <datalist id={`smart-scope-suggestions-${scopeLevel}`}>
              {scopeSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <button
              type="button"
              onClick={() => handleAddScope()}
              disabled={!scopeValue.trim()}
              className="btn-secondary shrink-0 px-3"
            >
              <Plus size={15} className="mr-1 inline" aria-hidden="true" />
              {t('smartProjects.scopeAdd')}
            </button>
          </div>
        </div>

        {/* Quick continent chips when continent level is active */}
        {scopeLevel === 'continent' && scopeSuggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {scopeSuggestions.map((continent) => {
              const selected = rules.scopes.some(
                (s) => s.level === 'continent' && s.value.toLowerCase() === continent.toLowerCase(),
              )
              if (selected) return null
              return (
                <button
                  key={continent}
                  type="button"
                  onClick={() => handleAddScope(continent)}
                  className="rounded-pill border border-line bg-surface px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-primary/40 hover:text-ink"
                >
                  + {continent}
                </button>
              )
            })}
          </div>
        )}

        {rules.scopes.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {rules.scopes.map((scope, index) => (
              <span
                key={`${scope.level}-${scope.value}`}
                className="inline-flex items-center gap-1.5 rounded-pill bg-primary-tint px-3 py-1 text-xs font-semibold text-primary"
              >
                <span>
                  {t(`smartProjects.scopeLevel.${scope.level}`)}: {scope.value}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveScope(index)}
                  aria-label={t('actions.delete')}
                  className="rounded-full p-0.5 hover:bg-primary/15"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* People & external companions */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">{t('smartProjects.peopleLabel')}</span>
          {totalPeopleSelected >= 2 && (
            <div className="inline-flex items-center gap-1 rounded-pill border border-line bg-bg/60 p-0.5 text-xs">
              {(['any', 'all'] as SmartPersonMatch[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => update({ person_match: mode })}
                  className={`rounded-pill px-2.5 py-1 font-medium transition-colors ${
                    rules.person_match === mode
                      ? 'bg-primary text-white'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {t(mode === 'any' ? 'smartProjects.personMatchAny' : 'smartProjects.personMatchAll')}
                </button>
              ))}
            </div>
          )}
        </div>

        {allUsers.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">{t('smartProjects.usersLabel')}</p>
            <PillChecklist
              items={allUsers.map((u) => ({ id: u.id, label: u.username }))}
              selectedIds={rules.user_ids}
              onToggle={(uid) => update({ user_ids: toggleId(rules.user_ids, uid) })}
              emptyMessage=""
            />
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-medium text-muted" htmlFor="smart-companion-input">
            {t('smartProjects.companionsLabel')}
          </label>
          <div className="flex gap-2">
            <input
              id="smart-companion-input"
              type="text"
              value={companionDraft}
              onChange={(e) => setCompanionDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddCompanion()
                }
              }}
              placeholder={t('smartProjects.companionPlaceholder')}
              className="input flex-1"
            />
            <button
              type="button"
              onClick={() => handleAddCompanion()}
              disabled={!companionDraft.trim()}
              className="btn-secondary shrink-0 px-3"
            >
              <Plus size={15} className="mr-1 inline" aria-hidden="true" />
              {t('smartProjects.scopeAdd')}
            </button>
          </div>

          {remainingSavedCompanions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">{t('smartProjects.companionSuggestions')}</span>
              {remainingSavedCompanions.slice(0, 12).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => handleAddCompanion(sc.name)}
                  className="rounded-pill border border-line bg-surface px-2.5 py-0.5 text-xs text-muted transition-colors hover:border-primary/40 hover:text-ink"
                >
                  + {sc.name}
                </button>
              ))}
            </div>
          )}

          {rules.companion_names.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {rules.companion_names.map((name) => (
                <span
                  key={name}
                  className="inline-flex items-center gap-1.5 rounded-pill bg-primary-tint px-3 py-1 text-xs font-semibold text-primary"
                >
                  <span>{name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveCompanion(name)}
                    aria-label={t('actions.delete')}
                    className="rounded-full p-0.5 hover:bg-primary/15"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Year range */}
      <div className="space-y-2">
        <span className="block text-sm font-medium">{t('smartProjects.yearsLabel')}</span>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs text-muted" htmlFor="smart-year-from">
              {t('smartProjects.yearFrom')}
            </label>
            <input
              id="smart-year-from"
              type="number"
              min={1900}
              max={2100}
              placeholder="2020"
              value={rules.year_from ?? ''}
              onChange={(e) => update({ year_from: parseYear(e.target.value) })}
              className="input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-muted" htmlFor="smart-year-to">
              {t('smartProjects.yearTo')}
            </label>
            <input
              id="smart-year-to"
              type="number"
              min={1900}
              max={2100}
              placeholder="2026"
              value={rules.year_to ?? ''}
              onChange={(e) => update({ year_to: parseYear(e.target.value) })}
              className="input"
            />
          </div>
        </div>
        {yearsInvalid ? (
          <p className="text-xs text-red-600 dark:text-red-400">{t('smartProjects.yearsInvalid')}</p>
        ) : (
          <p className="text-xs text-muted">{t('smartProjects.yearsHint')}</p>
        )}
      </div>

      {/* Place types */}
      <div className="space-y-2">
        <span className="block text-sm font-medium">{t('smartProjects.placeTypesLabel')}</span>
        <p className="text-xs text-muted">{t('smartProjects.placeTypesHint')}</p>
        <div className="flex flex-wrap gap-2">
          {PLACE_TYPES.map((pt) => {
            const active = rules.place_types.includes(pt)
            return (
              <button
                key={pt}
                type="button"
                onClick={() => handleTogglePlaceType(pt)}
                aria-pressed={active}
                className={`rounded-pill border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary text-white'
                    : 'border-line bg-surface text-ink hover:border-primary/40'
                }`}
              >
                <PlaceTypeLabel type={pt} />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
