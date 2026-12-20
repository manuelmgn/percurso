import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'

interface CreateButtonBaseProps {
  /** Full label shown on wider screens (e.g. "Nova viagem"), without "+". */
  label: string
  /** Compact label shown on narrow screens next to "+" (e.g. "viagem"). */
  shortLabel: string
  className?: string
}

type CreateButtonProps =
  | (CreateButtonBaseProps & { to: string; onClick?: never })
  | (CreateButtonBaseProps & { onClick: () => void; to?: never })

/**
 * Responsive primary creation button: renders the full label (no "+") from
 * `sm` upwards and "+ <shortLabel>" on narrow screens.
 */
export function CreateButton({ label, shortLabel, className = '', ...rest }: CreateButtonProps) {
  const classes = `btn-primary shrink-0 whitespace-nowrap ${className}`.trim()
  const content = (
    <>
      <span className="hidden sm:inline">{label}</span>
      <span className="inline-flex items-center gap-1 sm:hidden">
        <Plus size={16} aria-hidden="true" />
        {shortLabel}
      </span>
    </>
  )

  if ('to' in rest && rest.to !== undefined) {
    return (
      <Link to={rest.to} className={classes}>
        {content}
      </Link>
    )
  }

  return (
    <button type="button" onClick={rest.onClick} className={classes}>
      {content}
    </button>
  )
}
