'use client'

import { useEffect, useState } from 'react'
import {
  Loader2, AlertCircle, CalendarDays, Flag, Palette, Users, PlayCircle, CheckCircle2, Home, AlertTriangle,
  Clock, CalendarRange,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { getProjectTimeline, type ProjectTimeline, type TimelineUpcoming } from '@/lib/api'

const MONO = { fontFamily: 'Space Mono, monospace' }
const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const DAY = 86_400_000

const toDate = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d)
const fmt = (d: string | null) => (d ? `${toDate(d).getDate()} ${MONTHS[toDate(d).getMonth()]}` : '—')
const fmtLong = (d: string | null) => {
  if (!d) return '—'
  const dt = toDate(d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}

const UPCOMING_ICON: Record<TimelineUpcoming['kind'], React.ElementType> = {
  phase_start: PlayCircle,
  phase_end:   CheckCircle2,
  milestone:   Flag,
  selection:   Palette,
  meeting:     Users,
  handover:    Home,
}

/** Pista de una fila del Gantt, con la línea de "hoy" dibujada dentro (alinea en móvil y escritorio). */
function GanttTrack({ todayLeft, className, children }: { todayLeft: number; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('relative w-full sm:w-auto sm:flex-1 min-w-0', className)}>
      <div className="absolute top-0 bottom-0 w-px bg-[#FF6B35]/70 pointer-events-none" style={{ left: `${todayLeft}%` }} />
      {children}
    </div>
  )
}

export default function TimelineTab({ projectId, onGoTo }: {
  projectId: number
  onGoTo?: (tab: 'milestones' | 'acabados' | 'reuniones' | 'entrega') => void
}) {
  const [data, setData]   = useState<ProjectTimeline | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setData(null); setError('')
    getProjectTimeline(projectId).then(setData).catch((e) => setError(e.message ?? 'No se pudo cargar el cronograma'))
  }, [projectId])

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center">
        <AlertCircle size={28} className="text-red-400" />
        <p className="text-sm text-[#8A95A5]">{error}</p>
      </div>
    )
  }
  if (!data) return <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[#FF6B35]" /></div>

  const { project: p } = data
  const today = toDate(data.today).getTime()

  // Rango del Gantt (con margen) — siempre incluye hoy
  const starts = [data.range.start, data.today].filter(Boolean).map((d) => toDate(d!).getTime())
  const ends   = [data.range.end, data.today].filter(Boolean).map((d) => toDate(d!).getTime())
  const r0 = Math.min(...starts) - 3 * DAY
  const r1 = Math.max(...ends) + 3 * DAY
  const span = Math.max(r1 - r0, DAY)
  const pos = (d: string) => ((toDate(d).getTime() - r0) / span) * 100

  // Marcas de mes
  const months: { left: number; label: string }[] = []
  const m = new Date(r0); m.setDate(1); m.setHours(0, 0, 0, 0)
  if (m.getTime() < r0) m.setMonth(m.getMonth() + 1)
  while (m.getTime() <= r1) {
    months.push({ left: ((m.getTime() - r0) / span) * 100, label: `${MONTHS[m.getMonth()]}${m.getMonth() === 0 ? ` ${m.getFullYear()}` : ''}` })
    m.setMonth(m.getMonth() + 1)
  }
  const todayLeft = ((today - r0) / span) * 100

  const datedPhases   = data.phases.filter((ph) => ph.start_date && ph.end_date)
  const undatedPhases = data.phases.filter((ph) => !(ph.start_date && ph.end_date))
  const actionItems   = data.upcoming.filter((u) => u.action_required)
  const otherItems    = data.upcoming.filter((u) => !u.action_required)

  const goFor = (kind: TimelineUpcoming['kind']) =>
    kind === 'milestone' ? 'milestones' : kind === 'selection' ? 'acabados' : kind === 'meeting' ? 'reuniones' : kind === 'handover' ? 'entrega' : null

  return (
    <div className="max-w-6xl space-y-6">
      {/* ── Resumen de fechas ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Inicio de obra', value: fmtLong(p.start_date), sub: '' },
          { label: 'Avance general', value: `${p.progress_pct}%`, sub: `${data.phases.filter((x) => x.status === 'completed').length} de ${data.phases.length} fases` },
          {
            label: p.actual_end ? 'Entregado el' : 'Entrega estimada',
            value: fmtLong(p.actual_end ?? p.adjusted_end),
            sub: p.actual_end ? '' : p.schedule_days_added
              ? `${p.schedule_days_added > 0 ? '+' : ''}${p.schedule_days_added} días por órdenes de cambio`
              : 'según plan original',
          },
          {
            label: 'Faltan',
            value: p.actual_end ? '—' : p.days_to_end === null ? '—' : p.days_to_end < 0 ? `${-p.days_to_end} días de retraso` : `${p.days_to_end} días`,
            sub: '',
          },
        ].map((c) => (
          <div key={c.label} className="p-5 rounded-xl bg-[#1F2D3A] border border-[#27384A]">
            <p className="text-xs text-[#8A95A5] mb-2">{c.label}</p>
            <p className="text-lg font-semibold text-[#F0EDE8]" style={MONO}>{c.value}</p>
            {c.sub && <p className="text-[10px] text-[#8A95A5] mt-1">{c.sub}</p>}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* ── Gantt ───────────────────────────────────────────────────── */}
        <section className="xl:col-span-2 rounded-xl bg-[#1F2D3A] border border-[#27384A] p-5 min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8] mb-4" style={HEAD}>
            <CalendarRange size={15} className="text-[#FF6B35]" /> Cronograma de fases
          </h3>

          {datedPhases.length === 0 ? (
            <p className="text-xs text-[#8A95A5] py-8 text-center">El equipo aún no ha definido fechas para las fases.</p>
          ) : (
            <div>
              {/* Eje de meses (en sm+ se alinea con la columna de las barras) */}
              <div className="flex">
                <div className="hidden sm:block sm:w-[34%] flex-shrink-0" />
                <div className="relative flex-1 h-5 border-b border-[#27384A]">
                  {months.map((mo) => (
                    <span key={mo.left} className="absolute text-[10px] text-[#8A95A5] -translate-x-1/2 whitespace-nowrap" style={{ left: `${mo.left}%` }}>{mo.label}</span>
                  ))}
                  <span className="absolute -bottom-px w-px h-2 bg-[#FF6B35]" style={{ left: `${todayLeft}%` }} />
                </div>
              </div>

              {datedPhases.map((ph) => {
                const left  = pos(ph.start_date!)
                const width = Math.max(pos(ph.end_date!) - left, 1.2)
                const done  = ph.status === 'completed'
                const color = done ? '#4A9E6B' : ph.is_late ? '#F87171' : '#FF6B35'
                return (
                  <div key={ph.id} className="flex flex-col sm:flex-row sm:items-center py-2 sm:py-0 sm:h-11 border-b border-[#27384A]/40">
                    <div className="sm:w-[34%] sm:pr-3 min-w-0 flex-shrink-0 flex items-baseline justify-between gap-2 sm:block">
                      <p className="text-xs text-[#F0EDE8] truncate">{ph.name}</p>
                      <p className={cn('text-[10px] whitespace-nowrap', ph.is_late ? 'text-red-400' : 'text-[#8A95A5]')}>
                        {fmt(ph.start_date)} – {fmt(ph.end_date)}{ph.is_late ? ' · atrasada' : ''}
                      </p>
                    </div>
                    <GanttTrack todayLeft={todayLeft} className="h-6 sm:h-full mt-1 sm:mt-0">
                      <div
                        className="absolute top-1/2 -translate-y-1/2 h-4 rounded-full overflow-hidden"
                        style={{ left: `${left}%`, width: `${width}%`, background: `${color}33` }}
                        title={`${ph.name}: ${ph.progress_pct}%`}
                      >
                        <div className="h-full rounded-full" style={{ width: `${ph.progress_pct}%`, background: color }} />
                      </div>
                    </GanttTrack>
                  </div>
                )
              })}

              {/* Hitos de pago (rombos) */}
              {data.milestones.some((mi) => mi.due_date) && (
                <div className="flex flex-col sm:flex-row sm:items-center py-2 sm:py-0 sm:h-10">
                  <div className="sm:w-[34%] sm:pr-3 flex-shrink-0"><p className="text-xs text-[#8A95A5]">Hitos de pago</p></div>
                  <GanttTrack todayLeft={todayLeft} className="h-6 sm:h-full mt-1 sm:mt-0">
                    {data.milestones.filter((mi) => mi.due_date).map((mi) => (
                      <span
                        key={mi.id}
                        title={`${mi.name} · ${fmt(mi.due_date)} · ${mi.status_display}`}
                        className={cn('absolute top-1/2 w-2.5 h-2.5 rotate-45 -translate-x-1/2 -translate-y-1/2 border',
                          mi.status === 'paid' ? 'bg-[#4A9E6B] border-[#4A9E6B]' : 'bg-[#1F2D3A] border-[#F59E0B]')}
                        style={{ left: `${pos(mi.due_date!)}%` }}
                      />
                    ))}
                  </GanttTrack>
                </div>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-[10px] text-[#8A95A5]">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#4A9E6B]" />Completada</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#FF6B35]" />En curso / por venir</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#F87171]" />Atrasada</span>
                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rotate-45 border border-[#F59E0B]" />Hito de pago</span>
                <span className="flex items-center gap-1.5"><span className="w-px h-3 bg-[#FF6B35]" />Hoy</span>
              </div>
            </div>
          )}

          {undatedPhases.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[#27384A]">
              <p className="text-[10px] text-[#8A95A5] mb-2">Fases sin fecha definida</p>
              <div className="flex flex-wrap gap-2">
                {undatedPhases.map((ph) => (
                  <span key={ph.id} className="text-[11px] px-2.5 py-1 rounded-full bg-[#131D28] border border-[#27384A] text-[#F0EDE8]">
                    {ph.name} <span className="text-[#8A95A5]">· {ph.progress_pct}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* ── Qué viene ───────────────────────────────────────────────── */}
        <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A] p-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8] mb-4" style={HEAD}>
            <CalendarDays size={15} className="text-[#FF6B35]" /> Próximas 2 semanas
          </h3>

          {actionItems.length > 0 && (
            <div className="mb-4 space-y-2">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#FF6B35] uppercase tracking-wide">
                <AlertTriangle size={11} /> Requiere tu acción
              </p>
              {actionItems.map((u, i) => {
                const Icon = UPCOMING_ICON[u.kind]
                const target = goFor(u.kind)
                return (
                  <button
                    key={`a${i}`}
                    onClick={() => target && onGoTo?.(target)}
                    className="w-full flex items-start gap-3 p-3 rounded-lg bg-[#FF6B35]/10 border border-[#FF6B35]/30 text-left hover:border-[#FF6B35]/60 transition-colors"
                  >
                    <Icon size={14} className="text-[#FF6B35] mt-0.5 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs text-[#F0EDE8]">{u.title}</p>
                      <p className="text-[10px] text-[#8A95A5]">{fmt(u.date)} · {u.detail}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          {otherItems.length === 0 && actionItems.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <Clock size={22} className="text-[#27384A]" />
              <p className="text-xs text-[#8A95A5]">Nada programado en los próximos 14 días.</p>
            </div>
          ) : (
            <ol className="relative border-l border-[#27384A] ml-2 space-y-4">
              {otherItems.map((u, i) => {
                const Icon = UPCOMING_ICON[u.kind]
                const dt = toDate(u.date)
                const isToday = dt.getTime() === today
                return (
                  <li key={i} className="ml-4">
                    <span className={cn('absolute -left-[7px] mt-1 w-3.5 h-3.5 rounded-full border-2 border-[#1F2D3A]',
                      isToday ? 'bg-[#FF6B35]' : 'bg-[#3D5166]')} />
                    <p className="text-[10px] text-[#8A95A5]">
                      {isToday ? 'Hoy' : `${WEEKDAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS[dt.getMonth()]}`}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-[#F0EDE8]"><Icon size={12} className="text-[#8A95A5] flex-shrink-0" />{u.title}</p>
                    {u.detail && <p className="text-[10px] text-[#8A95A5]">{u.detail}</p>}
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  )
}
