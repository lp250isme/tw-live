import { useState, useMemo, useEffect, useSyncExternalStore, lazy, Suspense } from 'react'
import { useParams, useSearchParams, Navigate } from 'react-router-dom'
import { useQueries } from '@tanstack/react-query'
import { LayoutGrid, Map as MapIcon, TriangleAlert, Star, ShieldCheck } from 'lucide-react'
import { getSource } from '@/lib/sources'
import { useSourceList } from '@/hooks/use-source'
import { useLang } from '@/lib/i18n'
import { useGeo } from '@/lib/geo-context'
import { itemDistance } from '@/lib/geo'
import { trackOpen } from '@/lib/track'
import { cn } from '@/lib/utils'
import { hasSeverity, isAbnormal } from '@/lib/summary'
import { useFavorites } from '@/lib/favorites'
import SearchFilter from '@/components/search-filter'
import SummaryBar from '@/components/summary-bar'
import OilNotify from '@/components/oil-notify'
import DataList from '@/components/data-list'
import LoadingSkeleton from '@/components/loading-skeleton'
import ErrorState from '@/components/error-state'
import { GlassTabs } from '@/components/liquid-glass/glass-tabs'
import { GlassButton } from '@/components/liquid-glass/glass-button'

const MapView = lazy(() => import('@/components/map-view'))
// Deferred until the first card click — keeps radix-dialog out of the initial
// source-page bundle (the dialog is only ever shown on demand).
const DetailDialog = lazy(() => import('@/components/detail-dialog'))

// View-tab labels show from Tailwind's `sm` up; below it the tabs are icon-only.
// An empty label would still take a flex gap and push the icon off-centre, so drop it.
const SM = '(min-width: 640px)'
const watchSm = (change) => {
  const mq = matchMedia(SM)
  mq.addEventListener('change', change)
  return () => mq.removeEventListener('change', change)
}

export default function SourcePage() {
  const { sourceId } = useParams()
  const source = getSource(sourceId)
  const { t } = useLang()
  const wide = useSyncExternalStore(watchSm, () => matchMedia(SM).matches, () => true)
  const [params, setParams] = useSearchParams()
  const [dialog, setDialog] = useState({ open: false, item: null, detail: null })
  const [q, setQ] = useState(() => params.get('q') || '')

  // Remember view/sort across visits (URL param wins, then last choice).
  const pref = (k) => {
    try {
      return localStorage.getItem(`twlive-${k}`) || ''
    } catch {
      return ''
    }
  }
  const setParam = (key, val) => {
    if (key === 'view' || key === 'sort') {
      try {
        val ? localStorage.setItem(`twlive-${key}`, val) : localStorage.removeItem(`twlive-${key}`)
      } catch {
        /* ignore */
      }
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (val) next.set(key, val)
        else next.delete(key)
        return next
      },
      { replace: true }
    )
  }

  const supported = source?.views ?? ['grid']
  const reqView = params.get('view') || pref('view')
  const view = reqView && supported.includes(reqView) ? reqView : supported.includes('grid') ? 'grid' : supported[0]
  const { coords } = useGeo()
  // when located, offer (and default to) a distance sort
  const sortOptions = coords
    ? [{ key: 'distance', label: { zh: '附近 近→遠', en: 'Nearest first' } }, ...(source?.sortOptions ?? [])]
    : source?.sortOptions ?? []
  const sortKeys = sortOptions.map((o) => o.key)
  const storedSort = pref('sort')
  const sortBy =
    params.get('sort') ||
    (sortKeys.includes(storedSort) ? storedSort : '') ||
    (coords ? 'distance' : source?.sortOptions?.[0]?.key || 'name')
  const onlyAlert = params.get('only') === 'alert' && hasSeverity(source)
  const { isFav, toggle: toggleFav } = useFavorites()

  const { data: items, isLoading, error, refetch } = useSourceList(source ?? { id: '_none', fetchList: async () => [] })

  // Batch detail for map markers and for value-based sorting (deduped with
  // per-card queries by query key). Disabled otherwise.
  const wantDetail = !!source?.hasDetail && (view === 'map' || sortBy.startsWith('value'))
  const detailQueries = useQueries({
    queries: (source?.hasDetail ? items ?? [] : []).map((it) => ({
      queryKey: ['src-detail', source.id, it.id],
      queryFn: () => source.fetchDetail(it),
      staleTime: 5 * 60 * 1000,
      enabled: wantDetail,
    })),
  })

  const detailMap = useMemo(() => {
    const m = {}
    if (source?.hasDetail && items) {
      items.forEach((it, i) => {
        const d = detailQueries[i]?.data
        if (d) m[it.id] = d
      })
    }
    return m
  }, [items, detailQueries, source])

  const valueOf = (it) => (source?.hasDetail ? detailMap[it.id]?.value ?? null : it.value)

  const filtered = useMemo(() => {
    if (!items || !source) return []
    // fuzzy: case-insensitive AND-match of whitespace tokens across every
    // searchable field (name, area, address, river, …)
    const tokens = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    let result = tokens.length
      ? items.filter((it) => {
          const hay = source.searchFields(it).filter(Boolean).join(' ').toLowerCase()
          return tokens.every((tok) => hay.includes(tok))
        })
      : [...items]
    if (onlyAlert) result = result.filter((it) => isAbnormal(source, it))
    const cmp = {
      name: (a, b) => a.name.localeCompare(b.name, 'zh-TW'),
      group: (a, b) => (a.group || '').localeCompare(b.group || '', 'zh-TW'),
      'value-asc': (a, b) => (valueOf(a) ?? -1) - (valueOf(b) ?? -1),
      'value-desc': (a, b) => (valueOf(b) ?? -1) - (valueOf(a) ?? -1),
      distance: (a, b) => (itemDistance(coords, a) ?? Infinity) - (itemDistance(coords, b) ?? Infinity),
    }[sortBy]
    if (cmp) result.sort(cmp)
    return result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, q, sortBy, detailMap, source, coords, onlyAlert])

  // click intelligence: one "opened" event per source per session. coords (if
  // the user already granted geolocation) ride along for the Console map.
  useEffect(() => {
    if (source?.id) trackOpen(source.id, coords)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.id])

  // search box stays local (smooth, IME-safe typing); reset on source switch
  // (seed from URL deep link) and sync to the URL debounced for shareability.
  useEffect(() => { setQ(params.get('q') || '') }, [sourceId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const tmr = setTimeout(() => setParam('q', q), 350)
    return () => clearTimeout(tmr)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!source) return <Navigate to="/" replace />

  const onCardClick = (item, detail) => setDialog({ open: true, item, detail })

  if (error)
    return (
      <ErrorState
        onRetry={refetch}
        title={{ zh: `無法載入${t(source.name)}資料`, en: `Couldn’t load ${t(source.name)}` }}
      />
    )

  return (
    <div style={{ '--color-primary': source.accent }}>
      {/* The 48 px glass controls fit one row only from lg; below it the actions take a second row. */}
      <div className="flex flex-col lg:flex-row gap-3 mb-5">
        <SearchFilter
          source={source}
          sortOptions={sortOptions}
          search={q}
          onSearchChange={setQ}
          sortBy={sortBy}
          onSortChange={(v) => setParam('sort', v)}
        />
        {/* Action buttons stay on one row even on mobile (they're icon-only
            there) — never stack view-toggle / alert / favourite vertically. */}
        <div className="flex items-center gap-2 self-start">
          {/* One 48 px row with the search and sort: every control here is `lg`. */}
          {supported.length > 1 && (
            <GlassTabs
              size="lg"
              aria-label={t({ zh: '檢視方式', en: 'View' })}
              value={view}
              onValueChange={(key) => setParam('view', key === 'map' ? 'map' : '')}
              options={[
                { value: 'grid', Icon: LayoutGrid, label: { zh: '列表', en: 'Grid' } },
                { value: 'map', Icon: MapIcon, label: { zh: '地圖', en: 'Map' } },
              ]
                .filter(({ value }) => supported.includes(value))
                .map(({ value, Icon, label }) => ({
                  value,
                  icon: <Icon />,
                  label: wide ? t(label) : undefined,
                  'aria-label': t(label),
                }))}
            />
          )}
          {hasSeverity(source) && (
            <GlassButton
              size="lg"
              material={onlyAlert ? 'tinted' : 'clear'}
              onClick={() => setParam('only', onlyAlert ? '' : 'alert')}
              aria-label={t({ zh: '只看異常', en: 'Alerts only' })}
              aria-pressed={onlyAlert}
              icon={wide ? <TriangleAlert aria-hidden /> : undefined}
              iconPosition="start"
              className={cn(onlyAlert && 'bg-[#ef4444]/15 text-[#ef4444]', !wide && 'w-12 px-0')}
            >
              {wide ? t({ zh: '只看異常', en: 'Alerts only' }) : <TriangleAlert aria-hidden />}
            </GlassButton>
          )}
          <GlassButton
            size="lg"
            material={isFav(source.id) ? 'tinted' : 'clear'}
            onClick={() => toggleFav(source.id)}
            aria-label={isFav(source.id) ? t({ zh: '取消收藏', en: 'Unpin' }) : t({ zh: '加入最愛', en: 'Pin' })}
            aria-pressed={isFav(source.id)}
            icon={wide ? <Star aria-hidden className={cn(isFav(source.id) && 'fill-current')} /> : undefined}
            iconPosition="start"
            className={cn(isFav(source.id) && 'bg-[#f5b301]/15 text-[#f5b301]', !wide && 'w-12 px-0')}
          >
            {wide ? (
              isFav(source.id) ? t({ zh: '已收藏', en: 'Pinned' }) : t({ zh: '收藏', en: 'Pin' })
            ) : (
              <Star aria-hidden className={cn(isFav(source.id) && 'fill-current')} />
            )}
          </GlassButton>
        </div>
      </div>

      {!isLoading && items && <SummaryBar source={source} items={items} shown={filtered.length} />}

      {source.id === 'oil' && <OilNotify />}

      {isLoading ? (
        <LoadingSkeleton />
      ) : view === 'map' ? (
        <Suspense fallback={<LoadingSkeleton />}>
          <MapView source={source} items={filtered} detailMap={detailMap} onMarkerClick={onCardClick} />
        </Suspense>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {onlyAlert ? (
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden />
              {t({ zh: '目前沒有需要注意的項目', en: 'Nothing needs attention right now' })}
            </span>
          ) : (
            t({ zh: '查無符合的資料', en: 'No matching results' })
          )}
        </div>
      ) : (
        <DataList source={source} items={filtered} onCardClick={onCardClick} />
      )}

      {dialog.item && (
        <Suspense fallback={null}>
          <DetailDialog
            source={source}
            open={dialog.open}
            onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
            item={dialog.item}
            detail={dialog.detail}
          />
        </Suspense>
      )}
    </div>
  )
}
