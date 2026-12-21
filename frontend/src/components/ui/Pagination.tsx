import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslation } from '@/i18n'

interface PaginationProps {
  page: number
  pageSize: number
  totalItems: number
  onPageChange: (nextPage: number) => void
}

export function Pagination({ page, pageSize, totalItems, onPageChange }: PaginationProps) {
  const { t } = useTranslation()
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  if (totalPages <= 1) return null

  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, totalItems)

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-xs tabular-nums text-muted">
        {t('pagination.showing', { from, to, total: totalItems })}
      </span>
      <nav className="flex items-center gap-2" aria-label={t('pagination.label')}>
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className="btn-outline px-3 py-1.5 text-xs"
        >
          <ChevronLeft size={14} aria-hidden="true" />
          {t('pagination.previous')}
        </button>
        <span className="text-xs font-medium tabular-nums text-ink">
          {t('pagination.pageOf', { page, total: totalPages })}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className="btn-outline px-3 py-1.5 text-xs"
        >
          {t('pagination.next')}
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </nav>
    </div>
  )
}
