'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Loader2, AlertCircle, Check, Star, Clock, Palette, X, CheckCircle2, FileDiff, Truck, ImageOff,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getSelections, chooseSelectionOption,
  type Selection, type SelectionOption,
} from '@/lib/api'

const MONO = { fontFamily: 'Space Mono, monospace' }
const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmtDate(d: string | null) {
  if (!d) return ''
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]}`
}

function daysUntil(d: string | null) {
  if (!d) return null
  const target = new Date(`${d}T00:00:00`).getTime()
  const today = new Date(); today.setHours(0, 0, 0, 0)
  return Math.round((target - today.getTime()) / 86_400_000)
}

function PriceTag({ delta }: { delta: number }) {
  if (delta === 0) return <span className="text-xs font-semibold text-[#4A9E6B]">Incluido</span>
  const s = `Q ${Math.abs(delta).toLocaleString('es-GT', { minimumFractionDigits: 0 })}`
  return delta > 0
    ? <span className="text-xs font-semibold text-[#FF6B35]" style={MONO}>+{s}</span>
    : <span className="text-xs font-semibold text-[#4A9E6B]" style={MONO}>−{s} crédito</span>
}

// ─── Modal de confirmación ───────────────────────────────────────────────────

function ConfirmChoiceModal({ selection, option, projectId, onClose, onDone }: {
  selection: Selection; option: SelectionOption; projectId: number
  onClose: () => void; onDone: (s: Selection) => void
}) {
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const delta = Number(option.price_delta_gtq)

  const submit = async () => {
    setSaving(true)
    try {
      const updated = await chooseSelectionOption(projectId, selection.id, option.id, notes)
      toast.success(delta !== 0
        ? 'Elección registrada. Te enviaremos la orden de cambio para tu firma.'
        : '¡Listo! Registramos tu elección.')
      onDone(updated)
    } catch (e: any) {
      toast.error(e.message ?? 'No se pudo registrar tu elección')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-md bg-[#1A2530] border border-[#27384A] rounded-t-2xl sm:rounded-2xl overflow-hidden">
        {option.image_display_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={option.image_display_url} alt={option.name} className="w-full h-44 object-cover" />
        )}
        <div className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] text-[#8A95A5]">{selection.title}</p>
              <h3 className="text-[16px] font-semibold text-[#F0EDE8]" style={HEAD}>{option.name}</h3>
            </div>
            <button onClick={onClose} className="text-[#8A95A5] hover:text-[#F0EDE8]"><X size={18} /></button>
          </div>

          {delta > 0 && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FF6B35]/10 border border-[#FF6B35]/30">
              <FileDiff size={15} className="text-[#FF6B35] flex-shrink-0 mt-0.5" />
              <p className="text-xs text-[#F0EDE8]">
                Esta opción tiene un costo adicional de{' '}
                <strong style={MONO}>Q {delta.toLocaleString('es-GT')}</strong>. Generaremos una orden de cambio
                que deberás firmar antes de que la ejecutemos.
              </p>
            </div>
          )}
          {delta < 0 && (
            <p className="text-xs text-[#4A9E6B]">
              Esta opción genera un crédito a tu favor de Q {Math.abs(delta).toLocaleString('es-GT')} (orden de cambio para tu firma).
            </p>
          )}

          <div>
            <label className="block text-xs text-[#8A95A5] mb-1.5">Comentarios (opcional)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: en acabado mate, por favor"
              className="w-full min-h-[70px] px-3 py-2 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50"
            />
          </div>

          <div className="flex gap-3">
            <button onClick={onClose} className="flex-1 py-2.5 rounded-lg border border-[#3D5166] text-sm text-[#8A95A5] hover:text-[#F0EDE8]">
              Cancelar
            </button>
            <button
              onClick={submit}
              disabled={saving}
              className="flex-1 py-2.5 rounded-lg bg-[#FF6B35] text-[#1A2530] text-sm font-semibold hover:bg-[#FF8557] disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              Elegir esta opción
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Tarjeta de selección ────────────────────────────────────────────────────

function SelectionCard({ s, onPick }: { s: Selection; onPick: (o: SelectionOption) => void }) {
  const locked = s.status === 'confirmed' || s.status === 'cancelled'
  const days = s.status === 'open' ? daysUntil(s.due_date) : null
  const chosen = s.options.find((o) => o.id === s.chosen_option)

  return (
    <section className={cn(
      'rounded-xl border bg-[#1F2D3A] overflow-hidden',
      s.status === 'open' ? (s.is_overdue ? 'border-red-500/40' : 'border-[#FF6B35]/40') : 'border-[#27384A]',
    )}>
      <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 border-b border-[#27384A]">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>{s.title}</h3>
            <span className="text-[10px] text-[#8A95A5]">{s.category_display}{s.location ? ` · ${s.location}` : ''}</span>
          </div>
          {s.description && <p className="text-xs text-[#8A95A5] mt-1">{s.description}</p>}
        </div>
        <div className="flex-shrink-0">
          {s.status === 'open' && (
            <span className={cn('inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full font-medium',
              s.is_overdue ? 'bg-red-500/15 text-red-400' : 'bg-[#FF6B35]/15 text-[#FF6B35]')}>
              <Clock size={10} />
              {days === null ? 'Por elegir' : days < 0 ? `Venció el ${fmtDate(s.due_date)}` : days === 0 ? 'Vence hoy' : `Elige en ${days} día${days === 1 ? '' : 's'}`}
            </span>
          )}
          {s.status === 'selected' && (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full font-medium bg-amber-500/15 text-amber-400">
              <Check size={10} /> Elegido · puedes cambiarlo
            </span>
          )}
          {s.status === 'confirmed' && (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full font-medium bg-[#4A9E6B]/15 text-[#4A9E6B]">
              <CheckCircle2 size={10} /> Confirmado
            </span>
          )}
          {s.status === 'cancelled' && (
            <span className="text-[10px] px-2 py-1 rounded-full bg-[#27384A] text-[#8A95A5]">Cancelado</span>
          )}
        </div>
      </div>

      {s.change_order_number && s.change_order_status !== 'withdrawn' && (
        <p className="px-5 pt-3 text-[11px] text-[#8A95A5] flex items-center gap-1.5">
          <FileDiff size={11} className="text-[#FF6B35]" />
          Orden de cambio #{s.change_order_number}
          {s.change_order_status === 'approved' ? ' firmada' : ' — la verás en "Órdenes de cambio" cuando esté lista para tu firma'}
        </p>
      )}

      <div className="p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {(locked && chosen ? [chosen] : s.options).map((o) => {
          const isChosen = o.id === s.chosen_option
          return (
            <button
              key={o.id}
              type="button"
              disabled={locked || isChosen}
              onClick={() => onPick(o)}
              className={cn(
                'text-left rounded-xl border overflow-hidden transition-all group',
                isChosen ? 'border-[#4A9E6B] ring-1 ring-[#4A9E6B]/40' : 'border-[#27384A]',
                !locked && !isChosen && 'hover:border-[#FF6B35]/60 hover:-translate-y-0.5',
              )}
            >
              <div className="relative h-36 bg-[#131D28]">
                {o.image_display_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.image_display_url} alt={o.name} className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center"><ImageOff size={22} className="text-[#27384A]" /></div>
                )}
                {o.is_recommended && (
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-[#131D28]/85 text-[#F59E0B]">
                    <Star size={9} fill="currentColor" /> Recomendada
                  </span>
                )}
                {isChosen && (
                  <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#4A9E6B] flex items-center justify-center">
                    <Check size={13} className="text-white" />
                  </span>
                )}
              </div>
              <div className="p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm text-[#F0EDE8] font-medium leading-tight">{o.name}</p>
                  <PriceTag delta={Number(o.price_delta_gtq)} />
                </div>
                {o.description && <p className="text-[11px] text-[#8A95A5] line-clamp-3">{o.description}</p>}
                {(o.supplier || o.lead_time_days) && (
                  <p className="text-[10px] text-[#8A95A5] flex items-center gap-1">
                    {o.lead_time_days ? <Truck size={10} /> : null}
                    {[o.supplier, o.lead_time_days ? `entrega ~${o.lead_time_days} días` : ''].filter(Boolean).join(' · ')}
                  </p>
                )}
                {!locked && !isChosen && (
                  <p className="pt-1 text-[11px] text-[#FF6B35] opacity-0 group-hover:opacity-100 transition-opacity">Elegir →</p>
                )}
              </div>
            </button>
          )
        })}
      </div>
      {s.client_notes && s.status !== 'open' && (
        <p className="px-5 pb-4 -mt-1 text-[11px] text-[#8A95A5] italic">Tu comentario: “{s.client_notes}”</p>
      )}
    </section>
  )
}

// ─── Main ────────────────────────────────────────────────────────────────────

export default function SelectionsTab({ projectId, onChanged }: { projectId: number; onChanged?: () => void }) {
  const [items, setItems]     = useState<Selection[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')
  const [picking, setPicking] = useState<{ s: Selection; o: SelectionOption } | null>(null)

  const load = useCallback(async () => {
    try { setItems(await getSelections(projectId)); setError('') }
    catch (e: any) { setError(e.message ?? 'No se pudieron cargar los acabados') }
    finally { setLoading(false) }
  }, [projectId])

  useEffect(() => { setLoading(true); load() }, [load])

  if (loading) return <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[#FF6B35]" /></div>
  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center">
        <AlertCircle size={28} className="text-red-400" />
        <p className="text-sm text-[#8A95A5]">{error}</p>
      </div>
    )
  }

  const pending = items.filter((s) => s.status === 'open')
  const rest    = items.filter((s) => s.status !== 'open')

  return (
    <div className="max-w-6xl space-y-6">
      {picking && (
        <ConfirmChoiceModal
          selection={picking.s}
          option={picking.o}
          projectId={projectId}
          onClose={() => setPicking(null)}
          onDone={(u) => { setPicking(null); setItems((xs) => xs.map((x) => (x.id === u.id ? u : x))); onChanged?.() }}
        />
      )}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-20 text-center">
          <Palette size={32} className="text-[#27384A]" />
          <p className="text-sm text-[#F0EDE8]">Aún no hay acabados por elegir</p>
          <p className="text-xs text-[#8A95A5] max-w-sm">
            Cuando llegue el momento de decidir pisos, grifería, colores u otros acabados, verás aquí las opciones y te avisaremos por correo.
          </p>
        </div>
      ) : (
        <>
          {pending.length > 0 && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-[#FF6B35]/10 border border-[#FF6B35]/30">
              <Palette size={16} className="text-[#FF6B35] flex-shrink-0 mt-0.5" />
              <p className="text-sm text-[#F0EDE8]">
                Tienes <strong>{pending.length}</strong> decisión{pending.length > 1 ? 'es' : ''} pendiente{pending.length > 1 ? 's' : ''}.
                <span className="text-[#8A95A5]"> Elegir a tiempo evita retrasos en la obra.</span>
              </p>
            </div>
          )}
          {[...pending, ...rest].map((s) => (
            <SelectionCard key={s.id} s={s} onPick={(o) => setPicking({ s, o })} />
          ))}
        </>
      )}
    </div>
  )
}
