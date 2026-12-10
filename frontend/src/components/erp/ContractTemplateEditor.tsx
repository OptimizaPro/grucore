'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Save, Eye, Scale, CheckCircle2, AlertTriangle, RotateCcw, X, Info, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getContractTemplate, updateContractTemplate, reviewContractTemplate, previewContractTemplate,
  type ContractTemplateData,
} from '@/lib/api'

const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONO = { fontFamily: 'Space Mono, monospace' }
const inputCls = 'w-full px-3 py-2.5 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fmtDT = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}, ${dt.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })}`
}

/** Campos agrupados con su etiqueta legible, para insertarlos con un clic. */
const FIELD_GROUPS: { title: string; fields: [string, string][] }[] = [
  { title: 'Empresa', fields: [['empresa.razon_social', 'Razón social'], ['empresa.nit', 'NIT'], ['empresa.domicilio', 'Domicilio'],
    ['empresa.representante', 'Representante'], ['empresa.cargo_representante', 'Cargo']] },
  { title: 'Cliente', fields: [['cliente.nombre', 'Nombre'], ['cliente.nit', 'NIT'], ['cliente.direccion', 'Dirección'],
    ['cliente.email', 'Email'], ['cliente.telefono', 'Teléfono']] },
  { title: 'Proyecto', fields: [['proyecto.nombre', 'Nombre'], ['proyecto.direccion', 'Dirección'], ['proyecto.ciudad', 'Ciudad'],
    ['proyecto.departamento', 'Departamento']] },
  { title: 'Contrato', fields: [['contrato.monto', 'Monto'], ['contrato.monto_letras', 'Monto en letras'], ['contrato.cotizacion', 'Cotización'],
    ['contrato.inicio', 'Inicio'], ['contrato.fin', 'Fin'], ['contrato.plazo_dias', 'Plazo (días)'],
    ['contrato.garantia_meses', 'Garantía (meses)'], ['contrato.fecha', 'Fecha'], ['contrato.condiciones_adicionales', 'Condiciones adicionales']] },
]

function ApproveModal({ onClose, onDone }: { onClose: () => void; onDone: (t: ContractTemplateData) => void }) {
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try { onDone(await reviewContractTemplate('approve', notes)); toast.success('Plantilla aprobada. Los contratos nuevos ya no llevarán la marca de borrador.') }
    catch (err: any) { toast.error(err.message ?? 'No se pudo aprobar') }
    finally { setSaving(false) }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-[#1A2530] border border-[#27384A] rounded-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#27384A]">
          <h3 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>Marcar como revisada por el abogado</h3>
          <button type="button" onClick={onClose} className="text-[#8A95A5] hover:text-[#F0EDE8]"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-3">
          <p className="text-xs text-[#8A95A5]">Confirma solo si un abogado revisó <strong className="text-[#F0EDE8]">este texto exacto</strong>. Si después editas el texto, la plantilla volverá a "pendiente de revisión legal".</p>
          <label className="block text-xs text-[#8A95A5]">Constancia de la revisión *</label>
          <textarea className={cn(inputCls, 'min-h-[90px]')} value={notes} onChange={(e) => setNotes(e.target.value)} required
                    placeholder="Ej: Revisado por Lic. Juan Pérez, colegiado 12345, el 15/12/2026. Sin observaciones." />
        </div>
        <div className="px-6 py-4 border-t border-[#27384A] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs text-[#8A95A5] hover:text-[#F0EDE8]">Cancelar</button>
          <button type="submit" disabled={saving || notes.trim().length < 5}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4A9E6B] text-[#131D28] text-xs font-semibold disabled:opacity-40">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} Aprobar plantilla
          </button>
        </div>
      </form>
    </div>
  )
}

export default function ContractTemplateEditor() {
  const [tpl, setTpl] = useState<ContractTemplateData | null>(null)
  const [name, setName] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [approving, setApproving] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)

  const apply = (t: ContractTemplateData) => { setTpl(t); setName(t.name); setBody(t.body) }
  useEffect(() => { getContractTemplate().then(apply).catch((e) => toast.error(e.message ?? 'No se pudo cargar la plantilla')) }, [])

  if (!tpl) return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>

  const dirty = name !== tpl.name || body !== tpl.body
  const approved = tpl.legal_status === 'approved'
  const textChanged = body !== tpl.body

  const insert = (token: string) => {
    const el = textRef.current
    if (!el) return
    const start = el.selectionStart ?? body.length
    const end = el.selectionEnd ?? body.length
    const next = body.slice(0, start) + token + body.slice(end)
    setBody(next)
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = start + token.length })
  }

  const save = async () => {
    if (approved && textChanged && !window.confirm('La plantilla está aprobada por el abogado. Al guardar un texto distinto volverá a "pendiente de revisión legal". ¿Continuar?')) return
    setSaving(true)
    try {
      const t = await updateContractTemplate({ name, body })
      apply(t)
      toast.success(t.approval_reset ? 'Guardada. Vuelve a estar pendiente de revisión legal.' : 'Plantilla guardada')
    } catch (err: any) {
      const data = err?.data as Record<string, string[]> | undefined
      toast.error((data && Object.values(data).flat()[0]) || err.message || 'No se pudo guardar')
    } finally { setSaving(false) }
  }

  const preview = async () => {
    setPreviewing(true)
    try { await previewContractTemplate(textChanged ? body : undefined) }
    catch (err: any) { toast.error(err.message ?? 'No se pudo generar la vista previa') }
    finally { setPreviewing(false) }
  }

  const revoke = async () => {
    if (!window.confirm('¿Volver a "pendiente de revisión legal"? Los contratos nuevos llevarán la marca de borrador.')) return
    try { apply(await reviewContractTemplate('revoke', '')); toast.success('Plantilla marcada como pendiente de revisión') }
    catch (err: any) { toast.error(err.message ?? 'No se pudo cambiar el estado') }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-6">
      {approving && <ApproveModal onClose={() => setApproving(false)} onDone={(t) => { setApproving(false); apply(t) }} />}

      {/* ── Editor ─────────────────────────────────────────────────────── */}
      <div className="space-y-4 min-w-0">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="flex-1">
            <label className="block text-xs text-[#8A95A5] mb-1.5">Nombre de la plantilla</label>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} disabled={!tpl.can_edit} maxLength={200} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={preview} disabled={previewing}
                    className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-[#3D5166] text-xs text-[#F0EDE8] hover:border-[#FF6B35]/40 disabled:opacity-50">
              {previewing ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />} Vista previa PDF
            </button>
            {tpl.can_edit && (
              <button type="button" onClick={save} disabled={!dirty || saving}
                      className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold disabled:opacity-40">
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Guardar
              </button>
            )}
          </div>
        </div>

        {approved && textChanged && (
          <p className="flex items-center gap-2 text-xs text-amber-400"><AlertTriangle size={13} /> Has cambiado el texto: al guardarlo la plantilla volverá a "pendiente de revisión legal".</p>
        )}

        <textarea
          ref={textRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={!tpl.can_edit}
          spellCheck
          className={cn(inputCls, 'min-h-[620px] leading-relaxed text-[13px] resize-y')}
          style={MONO}
        />
        <p className="flex items-start gap-1.5 text-[11px] text-[#8A95A5]">
          <Info size={12} className="flex-shrink-0 mt-0.5" />
          <span>Las líneas que empiezan con <code className="text-[#F0EDE8]">## </code> son títulos de cláusula; una línea en blanco separa párrafos; los incisos <code className="text-[#F0EDE8]">a) b) c)</code> van uno por línea.
          Los contratos ya generados no cambian: cada uno guarda el texto con el que se creó{tpl.contracts_count ? ` (${tpl.contracts_count} generados con esta plantilla)` : ''}.</span>
        </p>
      </div>

      {/* ── Panel lateral ─────────────────────────────────────────────── */}
      <aside className="space-y-4">
        <section className={cn('rounded-xl border p-4', approved ? 'bg-[#4A9E6B]/10 border-[#4A9E6B]/40' : 'bg-amber-500/10 border-amber-500/30')}>
          <p className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={HEAD}>
            <Scale size={15} className={approved ? 'text-[#4A9E6B]' : 'text-amber-400'} /> Revisión legal
          </p>
          <p className={cn('text-xs mt-1', approved ? 'text-[#4A9E6B]' : 'text-amber-400')}>{tpl.legal_status_display}</p>
          {approved ? (
            <p className="text-[11px] text-[#8A95A5] mt-2">Aprobada por {tpl.legal_approved_by} el {fmtDT(tpl.legal_approved_at)}</p>
          ) : (
            <p className="text-[11px] text-[#8A95A5] mt-2">Los contratos llevan la marca "BORRADOR — PENDIENTE DE REVISIÓN LEGAL" hasta que la apruebes.</p>
          )}
          {tpl.legal_notes && <p className="text-[11px] text-[#F0EDE8]/80 mt-2 italic whitespace-pre-line">“{tpl.legal_notes}”</p>}
          {tpl.can_edit && (
            approved ? (
              <button onClick={revoke} className="mt-3 flex items-center gap-1.5 text-[11px] text-[#8A95A5] hover:text-[#F0EDE8]">
                <RotateCcw size={11} /> Volver a pendiente
              </button>
            ) : (
              <button onClick={() => setApproving(true)} disabled={dirty}
                      title={dirty ? 'Guarda los cambios antes de aprobar' : ''}
                      className="mt-3 w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#4A9E6B] text-[#131D28] text-xs font-semibold disabled:opacity-40">
                <CheckCircle2 size={12} /> Marcar como revisada por el abogado
              </button>
            )
          )}
        </section>

        <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A] p-4">
          <p className="text-sm font-semibold text-[#F0EDE8] mb-1" style={HEAD}>Campos disponibles</p>
          <p className="text-[11px] text-[#8A95A5] mb-3">Haz clic para insertarlo donde está el cursor. Si falta un dato, el PDF lo marca en rojo.</p>
          <div className="space-y-3">
            {FIELD_GROUPS.map((g) => (
              <div key={g.title}>
                <p className="text-[10px] uppercase tracking-wide text-[#8A95A5] mb-1.5">{g.title}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.fields.map(([key, label]) => (
                    <button key={key} type="button" disabled={!tpl.can_edit} onClick={() => insert(`{{${key}}}`)} title={`{{${key}}}`}
                            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#131D28] border border-[#27384A] text-[11px] text-[#F0EDE8] hover:border-[#FF6B35]/50 disabled:opacity-50">
                      <Plus size={9} className="text-[#FF6B35]" />{label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div>
              <p className="text-[10px] uppercase tracking-wide text-[#8A95A5] mb-1.5">Bloques</p>
              <button type="button" disabled={!tpl.can_edit} onClick={() => insert('\n{{tabla_pagos}}\n')}
                      className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#131D28] border border-[#27384A] text-[11px] text-[#F0EDE8] hover:border-[#FF6B35]/50 disabled:opacity-50">
                <Plus size={9} className="text-[#FF6B35]" />Tabla de hitos de pago
              </button>
            </div>
          </div>
        </section>

        <p className="text-[11px] text-[#8A95A5]">Última edición: {tpl.updated_by ?? '—'} · {fmtDT(tpl.updated_at)}</p>
      </aside>
    </div>
  )
}
