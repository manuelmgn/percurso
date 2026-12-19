import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'

interface DateInputProps {
  id?: string
  /** ISO date (YYYY-MM-DD) or '' when empty/incomplete/invalid. */
  value: string
  onChange: (iso: string) => void
  required?: boolean
  /** ISO lower bound for the calendar picker. */
  min?: string
  placeholder?: string
}

const isoToDisplay = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

const expandTwoDigitYear = (twoDigitYear: number, currentYear = new Date().getFullYear()): number => {
  const candidate = 2000 + twoDigitYear
  return candidate <= currentYear ? candidate : 1900 + twoDigitYear
}

// Returns an ISO date only for a real calendar date (rejects 31/02, 29/02 on
// non-leap years, etc.). Accepts both dd/mm/aaaa and dd/mm/aa (6 digits).
export const displayToIso = (text: string, currentYear = new Date().getFullYear()): string => {
  const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(text)
  if (!m) return ''
  const d = Number(m[1])
  const mo = Number(m[2])
  const y = m[3].length === 2 ? expandTwoDigitYear(Number(m[3]), currentYear) : Number(m[3])
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (y < 1000 || date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    return ''
  }
  return `${String(y).padStart(4, '0')}-${m[2]}-${m[1]}`
}

// Keeps digits only and re-inserts the slashes as the user types.
const maskDigits = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

/**
 * Text date field that always uses dd/mm/aaaa, independent of the browser
 * locale (native date inputs follow the OS and showed mm/dd/yyyy). The
 * calendar button opens a native picker as a convenience.
 */
export function DateInput({ id, value, onChange, required, min, placeholder }: DateInputProps) {
  const { t } = useTranslation()
  const [text, setText] = useState(isoToDisplay(value))
  const inputRef = useRef<HTMLInputElement>(null)
  const pickerRef = useRef<HTMLInputElement>(null)

  // Sync from the parent only when it changed the value itself (load,
  // picker, auto-adjust) — never overwrite what the user is mid-typing.
  useEffect(() => {
    setText((prev) => (displayToIso(prev) === value ? prev : isoToDisplay(value)))
  }, [value])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const masked = maskDigits(e.target.value)
    setText(masked)
    onChange(displayToIso(masked))
  }

  // When leaving the field with a valid 2-digit year (dd/mm/aa), expand it
  // visually to dd/mm/aaaa so the resolved century is explicit.
  const handleBlur = () => {
    const iso = displayToIso(text)
    if (iso) {
      setText(isoToDisplay(iso))
    }
  }

  const invalid = (text.length === 8 || text.length === 10) && displayToIso(text) === ''

  useEffect(() => {
    inputRef.current?.setCustomValidity(invalid ? t('dateInput.invalid') : '')
  }, [invalid, t])

  const openPicker = () => {
    const el = pickerRef.current
    if (!el) return
    try {
      el.showPicker()
    } catch {
      el.focus()
      el.click()
    }
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        required={required}
        maxLength={10}
        value={text}
        onChange={handleChange}
        onBlur={handleBlur}
        placeholder={placeholder ?? t('dateInput.placeholder')}
        aria-invalid={invalid || undefined}
        pattern="\d{2}/\d{2}/(\d{2}|\d{4})"
        title={t('dateInput.format')}
        className={`input pr-11 ${invalid ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''}`}
      />
      <button
        type="button"
        onClick={openPicker}
        aria-label={t('dateInput.openCalendar')}
        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted transition-colors hover:text-ink"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        onChange={(e) => {
          setText(isoToDisplay(e.target.value))
          onChange(e.target.value)
        }}
        className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
      />
    </div>
  )
}
