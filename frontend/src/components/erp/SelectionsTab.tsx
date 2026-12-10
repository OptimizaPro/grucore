'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Loader2, Plus, Palette, Send, CheckCircle2, RotateCcw, Ban, Trash2, Star, X, Upload, ImageOff,
  ChevronDown, Clock, FileDiff, Check,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getSelections, createSelection, deleteSelection, selectionAction,
  createSelectionOption, deleteSelectionOption, SELECTION_CATEGORY_LABELS,
  type Selection, type SelectionCategory, type SelectionStatus,
} from '@/lib/api'

const MONO = { fontFamily: 'Space Mono, monospace' }
const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fmtDate = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}
const fmtDelta = (v: string | number) => {
  const n = Number(v)
  if (n === 0) return 'Incluido'
  return `${n > 0 ? '+' : '−'}Q ${Math.abs(n).toLocaleString('es-GT', { minimumFractionDigits: 2 })}`
}

const STATUS: Record<SelectionStatus, { label: string; cls: string }> = {
  draft:     { label: 'Borrador',          cls: 'bg-[#27384A] text-[#8A95A5]' },
  open:      { label: 'Esperando cliente', cls: 'bg-[#FF6B35]/15 text-[#FF6B35]' },
  selected:  { label: 'Elegido · confirmar', cls: 'bg-amber-500/15 text-amber-400' },
  confirmed: { label: 'Confirmado',        cls: 'bg-[#4A9E6B]/15 text-[#4A9E6B]' },
  cancelled: { label: 'Cancelado',         cls: 'bg-red-500/10 text-red-400' },
}

const inputCls = 'w-full px-3 py-2 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
const labelCls = 'block text-[11px] text-[#8A95A5] mb-1'

// ─── Nueva decisión ──────────────────────────────────────────────────────────

function NewSelectionModal({ projectId, onClose, onCreated }: {
  projectId: number; onClose: () => void; onCreated: (s: Selection) => void
}) {
  const [title, setTitle]       = useState('')
  const [category, setCategory] = useState<SelectionCategory>('flooring')
  const [location, setLocation] = useState('')
  const [dueDate, setDueDate]   = useState('')
  const [allowance, setAllowance] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving]     = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const s = await createSelection(projectId, {
        title, category, location, description,
        due_date: dueDate || null,
        allowance_gtq: allowance || null,
      })
      onCreated(s)
    } catch (err: any) {
      toast.error(err.message ?? 'No se pudo crear')
    } finally { setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg bg-[#1A2530] border border-[#27384A] rounded-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#27384A]">
          <h3 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>Nueva decisión de acabado</h3>
          <button type="button" onClick={onClose} className="text-[#8A95A5] hover:text-[#F0EDE8]"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-3">
          <div>
            <label className={labelCls}>Decisión *</label>
            <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ej: Piso de la cocina" maxLength={200} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Categoría</label>
              <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value as SelectionCategory)}>
                {(Object.keys(SELECTION_CATEGORY_LABELS) as SelectionCategory[]).map((c) => (
                  <option key={c} value={c}>{SELECTION_CATEGORY_LABELS[c]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Ubicación</label>
              <input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Cocina" maxLength={120} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Fecha límite para el cliente</label>
              <input className={inputCls} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Incluido en contrato (Q)</label>
              <input className={inputCls} style={MONO} type="number" step="0.01" min="0" value={allowance} onChange={(e) => setAllowance(e.target.value)} placeholder="Opcional" />
            </div>
          </div>
          <div>
            <label className={labelCls}>Indicaciones para el cliente</label>
            <textarea className={cn(inputCls, 'min-h-[64px]')} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <div className="px-6 py-4 border-t border-[#27384A] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs text-[#8A95A5] hover:text-[#F0EDE8]">Cancelar</button>
          <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold disabled:opacity-50">
            {saving && <Loader2 size={12} className="animate-spin" />} Crear y añadir opciones
          </button>
        </div>
      </form>
    </div>
  )
}

// ─── Formulario de opción ────────────────────────────────────────────────────

function AddOptionForm({ projectId, selectionId, onAdded }: {
  projectId: number; selectionId: number; onAdded: () => void
}) {
  const [name, setName]         = useState('')
  const [delta, setDelta]       = useState('0')
  const [supplier, setSupplier] = useState('')
  const [lead, setLead]         = useState('')
  const [desc, setDesc]         = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [file, setFile]         = useState<File | null>(null)
  const [rec, setRec]           = useState(false)
  const [saving, setSaving]     = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await createSelectionOption(projectId, selectionId, {
        name, description: desc, price_delta_gtq: delta || '0', supplier,
        lead_time_days: lead ? Number(lead) : null, image_url: imageUrl, image: file, is_recommended: rec,
      })
      setName(''); setDelta('0'); setSupplier(''); setLead(''); setDesc(''); setImageUrl(''); setFile(null); setRec(false)
      onAdded()
    } catch (err: any) {
      const data = err?.data as Record<string, string[]> | undefined
      toast.error((data && Object.values(data).flat()[0]) || err.message || 'No se pudo añadir la opción')
    } finally { setSaving(false) }
  }

  return (
    <form onSubmit={submit} className="p-4 rounded-lg border border-dashed border-[#3D5166] space-y-3">
      <p className="text-[11px] font-semibold text-[#F0EDE8]">Añadir opción</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <label className={labelCls}>Nombre *</label>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} placeholder="Porcelanato gris 60×60" />
        </div>
        <div>
          <label className={labelCls}>Costo adicional (Q)</label>
          <input className={inputCls} style={MONO} type="number" step="0.01" value={delta} onChange={(e) => setDelta(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Proveedor / marca</label>
          <input className={inputCls} value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={200} />
        </div>
        <div>
          <label className={labelCls}>Entrega (días)</label>
          <input className={inputCls} type="number" min="0" value={lead} onChange={(e) => setLead(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Imagen</label>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => fileRef.current?.click()}
                  className={cn('w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-xs truncate',
                    file ? 'border-[#4A9E6B]/50 text-[#4A9E6B]' : 'border-[#27384A] text-[#8A95A5] hover:border-[#FF6B35]/40')}>
            <Upload size={12} /> <span className="truncate">{file ? file.name : 'Subir foto'}</span>
          </button>
        </div>
      </div>
      {!file && (
        <div>
          <label className={labelCls}>…o URL de imagen</label>
          <input className={inputCls} type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://" />
        </div>
      )}
      <div>
        <label className={labelCls}>Descripción</label>
        <textarea className={cn(inputCls, 'min-h-[52px]')} value={desc} onChange={(e) => setDesc(e.target.value)} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-[11px] text-[#8A95A5] cursor-pointer select-none">
          <input type="checkbox" checked={rec} onChange={(e) => setRec(e.target.checked)} className="accent-[#FF6B35]" />
          Marcar como recomendada
        </label>
        <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold disabled:opacity-50">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Añadir
        </button>
      </div>
    </form>
  )
}

// ─── Fila de selección ───────────────────────────────────────────────────────

function SelectionRow({ s, projectId, canEdit, onChange, onRemove }: {
  s: Selection; projectId: number; canEdit: boolean
  onChange: (s: Selection) => void; onRemove: (id: number) => void
}) {
  const [open, setOpen] = useState(s.status === 'draft' || s.status === 'selected')
  const [busy, setBusy] = useState<string | null>(null)
  const st = STATUS[s.status]
  const editableOptions = canEdit && (s.status === 'draft' || s.status === 'open')

  const reload = async () => {
    const list = await getSelections(projectId)
    const fresh = list.find((x) => x.id === s.id)
    if (fresh) onChange(fresh)
  }

  const act = async (action: 'publish' | 'confirm' | 'reopen' | 'cancel') => {
    const confirmMsg: Record<string, string> = {
      reopen: 'Se descartará la elección del cliente (y su orden de cambio si no la firmó). ¿Continuar?',
      cancel: '¿Cancelar esta decisión de acabado?',
    }
    if (confirmMsg[action] && !window.confirm(confirmMsg[action])) return
    setBusy(action)
    try {
      onChange(await selectionAction(projectId, s.id, action))
      if (action === 'publish') toast.success('Publicado. Avisamos al cliente por correo.')
    } catch (e: any) {
      toast.error(e.message ?? 'No se pudo completar la acción')
    } finally { setBusy(null) }
  }

  const remove = async () => {
    if (!window.confirm(`¿Eliminar "${s.title}"?`)) return
    try { await deleteSelection(projectId, s.id); onRemove(s.id) }
    catch (e: any) { toast.error(e.message ?? 'No se pudo eliminar') }
  }

  const removeOption = async (optionId: number) => {
    try { await deleteSelectionOption(projectId, s.id, optionId); await reload() }
    catch (e: any) { toast.error(e.message ?? 'No se pudo eliminar la opción') }
  }

  const btn = 'flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium disabled:opacity-50'

  return (
    <li className="rounded-xl bg-[#1F2D3A] border border-[#27384A]">
      <div className="px-4 py-3 flex flex-col lg:flex-row lg:items-center gap-3">
        <button onClick={() => setOpen(!open)} className="flex-1 min-w-0 flex items-start gap-3 text-left">
          <ChevronDown size={14} className={cn('mt-1 text-[#8A95A5] transition-transform flex-shrink-0', open && 'rotate-180')} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-[#F0EDE8]">{s.title}</p>
              <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-medium', st.cls)}>{st.label}</span>
              {s.is_overdue && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-400">Vencida</span>}
            </div>
            <p className="text-[11px] text-[#8A95A5] mt-0.5">
              {s.category_display}{s.location ? ` · ${s.location}` : ''} · {s.options.length} opción(es)
              {s.due_date && <> · <Clock size={9} className="inline -mt-0.5" /> {fmtDate(s.due_date)}</>}
            </p>
            {s.chosen_option && (
              <p className="text-[11px] text-[#F0EDE8] mt-1">
                <Check size={11} className="inline text-[#4A9E6B] -mt-0.5" /> {s.options.find((o) => o.id === s.chosen_option)?.name}
                <span className="text-[#8A95A5]"> · {s.chosen_by_name} · {fmtDate(s.chosen_at)}</span>
              </p>
            )}
            {s.change_order_number && s.change_order_status !== 'withdrawn' && (
              <p className="text-[11px] text-[#FF6B35] mt-0.5 flex items-center gap-1">
                <FileDiff size={11} /> OC #{s.change_order_number} ({s.change_order_status === 'approved' ? 'aprobada' : 'pendiente — revísala en Órdenes de cambio'})
              </p>
            )}
          </div>
        </button>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
            {s.status === 'draft' && (
              <button disabled={!!busy || s.options.length === 0} onClick={() => act('publish')}
                      title={s.options.length === 0 ? 'Añade al menos una opción' : 'Visible al cliente + email'}
                      className={cn(btn, 'bg-[#FF6B35] text-[#131D28]')}>
                {busy === 'publish' ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />} Publicar al cliente
              </button>
            )}
            {s.status === 'selected' && (
              <button disabled={!!busy} onClick={() => act('confirm')} className={cn(btn, 'bg-[#4A9E6B] text-[#131D28]')}>
                {busy === 'confirm' ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle2 size={11} />} Confirmar / pedir
              </button>
            )}
            {(s.status === 'selected' || s.status === 'confirmed' || s.status === 'cancelled') && (
              <button disabled={!!busy} onClick={() => act('reopen')} className={cn(btn, 'border border-[#3D5166] text-[#8A95A5] hover:text-[#F0EDE8]')}>
                <RotateCcw size={11} /> Reabrir
              </button>
            )}
            {(s.status === 'open' || s.status === 'selected') && (
              <button disabled={!!busy} onClick={() => act('cancel')} className={cn(btn, 'border border-[#3D5166] text-[#8A95A5] hover:text-red-400')}>
                <Ban size={11} /> Cancelar
              </button>
            )}
            {(s.status === 'draft' || s.status === 'open' || s.status === 'cancelled') && (
              <button onClick={remove} className={cn(btn, 'text-[#8A95A5] hover:text-red-400')} title="Eliminar">
                <Trash2 size={12} />
              </button>
            )}
          </div>
        )}
      </div>

      {open && (
        <div className="px-4 pb-4 space-y-3">
          {s.description && <p className="text-xs text-[#8A95A5]">{s.description}</p>}
          {s.client_notes && <p className="text-xs text-[#F0EDE8]/80 italic">Cliente: “{s.client_notes}”</p>}
          {s.options.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {s.options.map((o) => (
                <div key={o.id} className={cn('rounded-lg border overflow-hidden bg-[#131D28]',
                  o.id === s.chosen_option ? 'border-[#4A9E6B]' : 'border-[#27384A]')}>
                  <div className="relative h-24">
                    {o.image_display_url
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={o.image_display_url} alt={o.name} className="w-full h-full object-cover" />
                      : <div className="w-full h-full flex items-center justify-center"><ImageOff size={18} className="text-[#27384A]" /></div>}
                    {o.is_recommended && <Star size={12} className="absolute top-2 left-2 text-[#F59E0B]" fill="currentColor" />}
                    {editableOptions && (
                      <button onClick={() => removeOption(o.id)} className="absolute top-1.5 right-1.5 p-1 rounded bg-[#131D28]/80 text-[#8A95A5] hover:text-red-400" title="Quitar opción">
                        <X size={11} />
                      </button>
                    )}
                  </div>
                  <div className="p-2.5">
                    <p className="text-xs text-[#F0EDE8] truncate">{o.name}</p>
                    <p className={cn('text-[11px]', Number(o.price_delta_gtq) > 0 ? 'text-[#FF6B35]' : 'text-[#4A9E6B]')} style={MONO}>{fmtDelta(o.price_delta_gtq)}</p>
                    {o.supplier && <p className="text-[10px] text-[#8A95A5] truncate">{o.supplier}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {editableOptions && <AddOptionForm projectId={projectId} selectionId={s.id} onAdded={reload} />}
        </div>
      )}
    </li>
  )
}

// ─── Main ────────────────────────────────────────────────────────────────────

export default function SelectionsTab({ projectId, canEdit }: { projectId: number; canEdit: boolean }) {
  const [items, setItems]     = useState<Selection[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try { setItems(await getSelections(projectId)) }
    catch (e: any) { toast.error(e.message ?? 'No se pudieron cargar los acabados') }
    finally { setLoading(false) }
  }, [projectId])

  useEffect(() => { load() }, [load])

  const counts = {
    open:     items.filter((s) => s.status === 'open').length,
    selected: items.filter((s) => s.status === 'selected').length,
    overdue:  items.filter((s) => s.is_overdue).length,
  }

  return (
    <div className="space-y-4">
      {creating && (
        <NewSelectionModal
          projectId={projectId}
          onClose={() => setCreating(false)}
          onCreated={(s) => { setCreating(false); setItems((xs) => [...xs, s]) }}
        />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>Selección de acabados</h2>
          <p className="text-xs text-[#8A95A5]">
            Publica opciones con fecha límite; el cliente elige en su portal. Si una opción cuesta más, se genera una orden de cambio.
          </p>
        </div>
        {canEdit && (
          <button onClick={() => setCreating(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold hover:bg-[#FF8557] flex-shrink-0">
            <Plus size={13} /> Nueva decisión
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-full bg-[#FF6B35]/10 text-[#FF6B35]">{counts.open} esperando al cliente</span>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400">{counts.selected} por confirmar</span>
          {counts.overdue > 0 && <span className="px-2.5 py-1 rounded-full bg-red-500/10 text-red-400">{counts.overdue} vencidas</span>}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-16 text-center rounded-xl border border-dashed border-[#27384A]">
          <Palette size={28} className="text-[#27384A]" />
          <p className="text-sm text-[#F0EDE8]">Sin decisiones de acabado todavía</p>
          <p className="text-xs text-[#8A95A5]">Crea la primera (pisos, grifería, colores…) y publícala al cliente.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((s) => (
            <SelectionRow
              key={s.id} s={s} projectId={projectId} canEdit={canEdit}
              onChange={(u) => setItems((xs) => xs.map((x) => (x.id === u.id ? u : x)))}
              onRemove={(id) => setItems((xs) => xs.filter((x) => x.id !== id))}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
