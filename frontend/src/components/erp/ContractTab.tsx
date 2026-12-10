'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Loader2, FileSignature, FileText, Send, Ban, AlertTriangle, CheckCircle2, Clock, ShieldAlert, X, Scale,
  History, ChevronDown,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getContracts, generateContract, contractAction, updateContract,
  type Contract, type ContractList, type ContractTerms,
} from '@/lib/api'

const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONO = { fontFamily: 'Space Mono, monospace' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fmtDT = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}, ${dt.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })}`
}
const inputCls = 'w-full px-3 py-2 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
const labelCls = 'block text-[11px] text-[#8A95A5] mb-1'

const STATUS_CLS: Record<string, string> = {
  draft: 'bg-[#27384A] text-[#8A95A5]',
  sent: 'bg-[#FF6B35]/15 text-[#FF6B35]',
  signed: 'bg-[#4A9E6B]/15 text-[#4A9E6B]',
  superseded: 'bg-[#27384A] text-[#8A95A5]',
  cancelled: 'bg-red-500/10 text-red-400',
}

/** Etiquetas legibles para los campos pendientes de la plantilla. */
const FIELD_LABELS: Record<string, string> = {
  'empresa.razon_social': 'Razón social de la empresa', 'empresa.nit': 'NIT de la empresa',
  'empresa.domicilio': 'Domicilio fiscal de la empresa', 'empresa.representante': 'Representante legal',
  'empresa.cargo_representante': 'Cargo del representante', 'cliente.nit': 'NIT del cliente',
  'cliente.direccion': 'Dirección del cliente', 'proyecto.direccion': 'Dirección de la obra',
  'proyecto.departamento': 'Departamento de la obra', 'contrato.inicio': 'Fecha de inicio',
  'contrato.fin': 'Fecha de fin', 'contrato.plazo_dias': 'Plazo (inicio y fin)',
}
const fieldHint = (f: string): { text: string; href?: string } =>
  f.startsWith('empresa.') ? { text: 'Configuración de empresa → Datos legales', href: '/erp/configuracion' }
  : f.startsWith('cliente.') ? { text: 'Clientes', href: '/erp/clients' }
  : f.startsWith('proyecto.') ? { text: 'Editar proyecto' } : { text: 'Formulario "Generar contrato"' }

function GenerateModal({ projectId, terms, hasSigned, onClose, onDone }: {
  projectId: number; terms: ContractTerms; hasSigned: boolean; onClose: () => void; onDone: () => void
}) {
  const [f, setF] = useState<ContractTerms>(terms)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof ContractTerms, v: string | number) => setF((x) => ({ ...x, [k]: v }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (hasSigned && !window.confirm('Ya hay un contrato firmado. ¿Generar una nueva versión que tendrá que firmarse de nuevo?')) return
    setSaving(true)
    try {
      await generateContract(projectId, { ...f, replace_signed: hasSigned })
      toast.success('Contrato generado como borrador. Revísalo antes de enviarlo.')
      onDone()
    } catch (err: any) {
      toast.error(err.message ?? 'No se pudo generar el contrato')
    } finally { setSaving(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg bg-[#1A2530] border border-[#27384A] rounded-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#27384A]">
          <h3 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>Generar contrato</h3>
          <button type="button" onClick={onClose} className="text-[#8A95A5] hover:text-[#F0EDE8]"><X size={16} /></button>
        </div>
        <div className="p-6 space-y-3">
          <div>
            <label className={labelCls}>Monto total (Q, IVA incluido)</label>
            <input className={inputCls} style={MONO} type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => set('amount', e.target.value)} />
            {terms.amount_source && <p className="text-[10px] text-[#8A95A5] mt-1">Propuesto desde: {terms.amount_source}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={labelCls}>Inicio de obra</label><input className={inputCls} type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} /></div>
            <div><label className={labelCls}>Fin estimado</label><input className={inputCls} type="date" value={f.end_date} onChange={(e) => set('end_date', e.target.value)} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={labelCls}>Cotización de referencia</label><input className={inputCls} value={f.quote_number} onChange={(e) => set('quote_number', e.target.value)} placeholder="COT-…" /></div>
            <div><label className={labelCls}>Garantía (meses)</label><input className={inputCls} style={MONO} type="number" min={1} max={120} value={f.warranty_months} onChange={(e) => set('warranty_months', Number(e.target.value))} /></div>
          </div>
          <div>
            <label className={labelCls}>Condiciones adicionales (cláusula décima tercera)</label>
            <textarea className={cn(inputCls, 'min-h-[80px]')} value={f.additional_terms} onChange={(e) => set('additional_terms', e.target.value)}
                      placeholder="Ej: el cliente proporcionará la energía eléctrica y el agua durante la obra." />
          </div>
          <p className="text-[11px] text-[#8A95A5]">Los hitos de pago se toman del proyecto (Hitos y pagos). El contrato se crea como borrador interno: el cliente no lo ve hasta que lo envíes.</p>
        </div>
        <div className="px-6 py-4 border-t border-[#27384A] flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs text-[#8A95A5] hover:text-[#F0EDE8]">Cancelar</button>
          <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold disabled:opacity-50">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <FileSignature size={12} />} Generar borrador
          </button>
        </div>
      </form>
    </div>
  )
}

export default function ContractTab({ projectId }: { projectId: number }) {
  const [data, setData] = useState<ContractList | null>(null)
  const [generating, setGenerating] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const load = useCallback(async () => {
    try { setData(await getContracts(projectId)) }
    catch (e: any) { toast.error(e.message ?? 'No se pudieron cargar los contratos') }
  }, [projectId])
  useEffect(() => { load() }, [load])

  if (!data) return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>

  const current = data.results.find((c) => ['draft', 'sent', 'signed'].includes(c.status)) ?? null
  const history = data.results.filter((c) => c !== current)
  const hasSigned = data.results.some((c) => c.status === 'signed')

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    try { await fn(); toast.success(ok); await load() }
    catch (e: any) { toast.error(e.message ?? 'No se pudo completar la acción') }
    finally { setBusy(null) }
  }

  return (
    <div className="space-y-5">
      {generating && data.suggested_terms && (
        <GenerateModal projectId={projectId} terms={data.suggested_terms} hasSigned={hasSigned}
                       onClose={() => setGenerating(false)} onDone={() => { setGenerating(false); load() }} />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>Contrato de obra</h2>
          <p className="text-xs text-[#8A95A5]">Se genera con los datos del proyecto y la cotización aprobada; el cliente lo firma en su portal.</p>
        </div>
        <button onClick={() => setGenerating(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold hover:bg-[#FF8557] flex-shrink-0">
          <FileSignature size={13} /> {current ? 'Generar nueva versión' : 'Generar contrato'}
        </button>
      </div>

      {data.template.legal_status !== 'approved' && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30">
          <Scale size={16} className="text-amber-400 flex-shrink-0 mt-0.5" />
          <p className="text-xs text-[#F0EDE8]">
            <strong>Plantilla pendiente de revisión legal.</strong>{' '}
            <span className="text-[#8A95A5]">
              Los contratos llevan la marca "BORRADOR — PENDIENTE DE REVISIÓN LEGAL". Cuando tu abogado revise el texto,
              márcala como aprobada en{' '}
              <a href="/erp/configuracion?tab=contrato" className="underline hover:text-[#FF6B35]">Configuración de empresa → Plantilla de contrato</a>.
            </span>
          </p>
        </div>
      )}

      {!current ? (
        <div className="flex flex-col items-center gap-2 py-14 text-center rounded-xl border border-dashed border-[#27384A]">
          <FileSignature size={28} className="text-[#27384A]" />
          <p className="text-sm text-[#F0EDE8]">Este proyecto aún no tiene contrato</p>
          <p className="text-xs text-[#8A95A5]">Genera el borrador, revísalo y envíalo al cliente para su firma.</p>
        </div>
      ) : (
        <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A]">
          <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center gap-3 border-b border-[#27384A]">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-[#F0EDE8]" style={MONO}>{current.number}</p>
                <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-medium', STATUS_CLS[current.status])}>{current.status_display}</span>
                {current.legal_draft && <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">Borrador legal</span>}
              </div>
              <p className="text-[11px] text-[#8A95A5] mt-0.5">Monto {current.amount} · generado por {current.created_by_name} el {fmtDT(current.created_at)}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {current.pdf_url && (
                <a href={current.pdf_url} target="_blank" rel="noopener noreferrer"
                   className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#3D5166] text-[11px] text-[#F0EDE8] hover:border-[#FF6B35]/40">
                  <FileText size={12} /> Ver PDF
                </a>
              )}
              {current.status === 'draft' && (
                <>
                  <button disabled={!!busy || current.missing_fields.length > 0}
                          title={current.missing_fields.length ? 'Completa los datos pendientes' : 'Firma de la constructora + envío al cliente'}
                          onClick={() => { if (window.confirm('Se firmará en nombre de la constructora y el cliente recibirá el contrato para firmar. ¿Continuar?')) run('send', () => contractAction(projectId, current.id, 'send'), 'Contrato enviado al cliente') }}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FF6B35] text-[#131D28] text-[11px] font-semibold disabled:opacity-40">
                    {busy === 'send' ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />} Firmar y enviar al cliente
                  </button>
                  <button disabled={!!busy} onClick={() => run('cancel', () => contractAction(projectId, current.id, 'cancel'), 'Borrador anulado')}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#3D5166] text-[11px] text-[#8A95A5] hover:text-red-400">
                    <Ban size={11} /> Anular
                  </button>
                </>
              )}
              {current.status === 'sent' && (
                <button disabled={!!busy} onClick={() => { if (window.confirm('¿Anular el contrato enviado? El cliente dejará de verlo.')) run('cancel', () => contractAction(projectId, current.id, 'cancel'), 'Contrato anulado') }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#3D5166] text-[11px] text-[#8A95A5] hover:text-red-400">
                  <Ban size={11} /> Anular
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            {current.status === 'draft' && current.missing_fields.length > 0 && (
              <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30">
                <p className="flex items-center gap-2 text-xs font-semibold text-red-300 mb-2"><AlertTriangle size={13} /> Faltan datos para poder enviarlo</p>
                <ul className="space-y-1">
                  {current.missing_fields.map((f) => (
                    <li key={f} className="text-[11px] text-[#F0EDE8]">• {FIELD_LABELS[f] ?? f}{' '}
                      <span className="text-[#8A95A5]">— {fieldHint(f).href
                        ? <a href={fieldHint(f).href} className="underline hover:text-[#FF6B35]">{fieldHint(f).text}</a>
                        : fieldHint(f).text}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-[10px] text-[#8A95A5] mt-2">Después de completarlos, genera una nueva versión.</p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]">
                <p className="text-[10px] text-[#8A95A5]">Constructora</p>
                <p className="text-xs text-[#F0EDE8] flex items-center gap-1.5 mt-0.5">
                  {current.company_signed_at ? <CheckCircle2 size={12} className="text-[#4A9E6B]" /> : <Clock size={12} className="text-[#8A95A5]" />}
                  {current.company_signed_at ? `${current.company_signed_by_name} · ${fmtDT(current.company_signed_at)}` : 'Pendiente de firma'}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]">
                <p className="text-[10px] text-[#8A95A5]">Cliente</p>
                <p className="text-xs text-[#F0EDE8] flex items-center gap-1.5 mt-0.5">
                  {current.client_signed_at ? <CheckCircle2 size={12} className="text-[#4A9E6B]" /> : <Clock size={12} className="text-[#8A95A5]" />}
                  {current.client_signed_at ? `${current.client_signer_name} · ${fmtDT(current.client_signed_at)}` : current.status === 'sent' ? 'Esperando su firma en el portal' : 'Aún no enviado'}
                </p>
              </div>
            </div>

            <label className="flex items-start gap-3 p-3 rounded-lg border border-[#27384A] cursor-pointer select-none">
              <input type="checkbox" className="mt-0.5 accent-[#FF6B35]" checked={current.requires_legalization}
                     onChange={(e) => run('legal', () => updateContract(projectId, current.id, { requires_legalization: e.target.checked }),
                       e.target.checked ? 'Marcado: requiere firma manuscrita legalizada' : 'Ya no requiere legalización')} />
              <span>
                <span className="flex items-center gap-1.5 text-xs text-[#F0EDE8]"><ShieldAlert size={12} className="text-amber-400" /> Requiere firma manuscrita legalizada</span>
                <span className="block text-[11px] text-[#8A95A5]">Si tu abogado lo pide: imprime el PDF (trae espacio para firmas y legalización notarial) y súbelo escaneado en Documentos.</span>
              </span>
            </label>
          </div>
        </section>
      )}

      {history.length > 0 && (
        <div>
          <button onClick={() => setShowHistory(!showHistory)} className="flex items-center gap-1.5 text-[11px] text-[#8A95A5] hover:text-[#F0EDE8]">
            <History size={12} /> Versiones anteriores ({history.length})
            <ChevronDown size={12} className={cn('transition-transform', showHistory && 'rotate-180')} />
          </button>
          {showHistory && (
            <ul className="mt-2 space-y-1.5">
              {history.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-[#131D28]/60 border border-[#27384A]">
                  <span className="text-xs text-[#F0EDE8]" style={MONO}>{c.number}</span>
                  <span className={cn('text-[10px] px-2 py-0.5 rounded-full', STATUS_CLS[c.status])}>{c.status_display}</span>
                  <span className="text-[10px] text-[#8A95A5] flex-1">{fmtDT(c.created_at)}</span>
                  {c.pdf_url && <a href={c.pdf_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-[#8A95A5] hover:text-[#FF6B35]">PDF</a>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
