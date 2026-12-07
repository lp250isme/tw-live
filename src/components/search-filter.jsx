import { Search } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'

// Search + sort sit in one 48 px row (GlassSelect is 48 px), so the field is `lg` too.
export default function SearchFilter({ source, sortOptions = source.sortOptions, search, onSearchChange, sortBy, onSortChange }) {
  const { t } = useLang()
  const placeholder = t({ zh: `搜尋${t(source.name)}…`, en: `Search ${t(source.name)}…` })

  return (
    <div className="flex flex-col sm:flex-row gap-3 flex-1">
      <GlassInput
        size="lg"
        className="w-full sm:flex-1"
        start={<Search aria-hidden />}
        aria-label={placeholder}
        placeholder={placeholder}
        value={search}
        onValueChange={(v) => onSearchChange(v)}
        clearLabel={t({ zh: '清除搜尋', en: 'Clear search' })}
      />

      {sortOptions?.length > 0 && (
        <GlassSelect
          // ponytail: the select's label is required and always rendered; keep it for screen
          // readers only and drop its gap so the button lines up with the rest of the row.
          label={<span className="sr-only">{t({ zh: '排序', en: 'Sort' })}</span>}
          className="w-full gap-0! sm:w-48"
          value={sortBy}
          onValueChange={(v) => v && onSortChange(v)}
          options={sortOptions.map((opt) => ({ value: opt.key, label: t(opt.label) }))}
        />
      )}
    </div>
  )
}
