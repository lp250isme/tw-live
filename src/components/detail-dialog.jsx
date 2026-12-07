import { X, MapPin, Navigation } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { mapsUrl } from '@/lib/geo'
import DetailGauge from './gauges'
import Sparkline from './sparkline'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from './liquid-glass/glass-dialog'

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-border/30 last:border-0 hover:bg-primary/5 px-2 -mx-2 rounded-lg transition-colors">
      <div className="flex shrink-0 items-center gap-2.5 text-muted-foreground">
        {Icon && <Icon className="h-4 w-4 text-primary/50" />}
        <span className="text-sm whitespace-nowrap">{label}</span>
      </div>
      <span className="min-w-0 text-right text-sm font-semibold tabular-nums break-words leading-relaxed">{value}</span>
    </div>
  )
}

export default function DetailDialog({ source, open, onOpenChange, item, detail }) {
  const { t } = useLang()
  if (!item) return null

  const value = detail?.value ?? item.value ?? null
  const fields = source.detailFields ? source.detailFields(item, detail) : []
  const Icon = source.Icon
  const gmaps = mapsUrl(item)

  return (
    <GlassDialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <GlassDialogContent>
        {/* The pane does not scroll itself (overflow-visible); this box does, so a long
            detail still fits a small phone. */}
        <div className="-mx-1 min-h-0 overflow-y-auto px-1">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <GlassDialogTitle className="text-xl font-bold">{item.name}</GlassDialogTitle>
              <GlassDialogDescription className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                {item.group ? <><MapPin className="h-3.5 w-3.5" />{item.group}</> : t(source.name)}
              </GlassDialogDescription>
            </div>
            <GlassDialogClose aria-label={t({ zh: '關閉', en: 'Close' })} className="w-12 shrink-0 px-0!">
              <X aria-hidden />
            </GlassDialogClose>
          </div>

          <div className="flex justify-center py-4">
            {value != null ? (
              <DetailGauge source={source} value={value} item={item} />
            ) : (
              <div className="w-40 h-40 rounded-full bg-muted flex items-center justify-center">
                {Icon && <Icon className="h-12 w-12 text-muted-foreground" />}
              </div>
            )}
          </div>

          {fields.length > 0 && (
            <div className="rounded-xl border border-primary/10 bg-muted/20 backdrop-blur-sm p-4">
              {fields.map((f, i) => (
                <InfoRow key={i} icon={f.icon} label={t(f.label)} value={f.value} />
              ))}
            </div>
          )}

          {gmaps && (
            <a
              href={gmaps}
              target="_blank"
              rel="noopener noreferrer"
              // The pane's own capsule (as GlassDialogClose draws its answers): 48 px, quiet fill.
              className="mt-4 flex h-12 items-center justify-center gap-2 rounded-full bg-current/10 px-5 text-[15px] font-semibold transition-colors hover:bg-current/15 [&_svg]:size-4"
            >
              <Navigation className="h-4 w-4" />
              {t({ zh: '在 Google 地圖開啟', en: 'Open in Google Maps' })}
            </a>
          )}

          {item.history?.length > 1 && (
            <div className="mt-4 rounded-xl border border-primary/10 bg-muted/20 backdrop-blur-sm p-4">
              <div className="mb-2 text-sm text-muted-foreground">近 {item.history.length} 週走勢（元/公升）</div>
              <Sparkline data={item.history} />
            </div>
          )}
        </div>
      </GlassDialogContent>
    </GlassDialog>
  )
}
