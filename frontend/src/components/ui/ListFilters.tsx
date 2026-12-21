import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useTranslation } from '@/i18n'

interface ListSearchFieldProps {
  id: string
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  className?: string
}

export function ListSearchField({
  id,
  label,
  placeholder,
  value,
  onChange,
  className,
}: ListSearchFieldProps) {
  return (
    <div className={className}>
      <label className="mb-1 block text-xs font-medium text-muted" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <Search
          size={16}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          id={id}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="input pl-10"
        />
      </div>
    </div>
  )
}

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  title?: string
}

interface ListSelectFieldProps<T extends string> {
  id: string
  label: string
  value: T
  onChange: (value: T) => void
  options: SelectOption<T>[]
  className?: string
}

export function ListSelectField<T extends string>({
  id,
  label,
  value,
  onChange,
  options,
  className,
}: ListSelectFieldProps<T>) {
  return (
    <div className={className}>
      <label className="mb-1 block text-xs font-medium text-muted" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="input"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} title={option.title}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

interface ListResultsShellProps {
  totalCount: number
  hasActiveFilters: boolean
  onClearFilters: () => void
  noResultsMessage: string
  /** Optional left-side controls on the status row (e.g. TripsPage status chips). */
  toolbarLeft?: ReactNode
  children: ReactNode
}

/**
 * Shared status row + empty state for the list pages (projects, trips,
 * places): result counter, "clear filters" action and the no-results card.
 */
export function ListResultsShell({
  totalCount,
  hasActiveFilters,
  onClearFilters,
  noResultsMessage,
  toolbarLeft,
  children,
}: ListResultsShellProps) {
  const { t } = useTranslation()
  const resultCount = t(
    totalCount === 1 ? 'filters.results.one' : 'filters.results.other',
    { count: totalCount },
  )
  const showRow = Boolean(toolbarLeft) || (hasActiveFilters && totalCount > 0)
  const showCounterAndClear = hasActiveFilters && totalCount > 0

  return (
    <>
      {showRow && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {toolbarLeft ?? <span className="text-xs tabular-nums text-muted">{resultCount}</span>}
          {showCounterAndClear && (
            <div className="flex items-center gap-2">
              {toolbarLeft ? (
                <span className="text-xs tabular-nums text-muted">{resultCount}</span>
              ) : null}
              <button
                type="button"
                onClick={onClearFilters}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {t('actions.clearFilters')}
              </button>
            </div>
          )}
        </div>
      )}
      {totalCount === 0 ? (
        <div className="card py-8 text-center">
          <p className="text-sm text-muted">{noResultsMessage}</p>
          <button type="button" onClick={onClearFilters} className="btn-outline mt-4">
            {t('actions.clearFilters')}
          </button>
        </div>
      ) : (
        children
      )}
    </>
  )
}
