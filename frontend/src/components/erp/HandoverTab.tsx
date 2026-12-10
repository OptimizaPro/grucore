'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Loader2, Home, CalendarClock, ShieldCheck, PenLine, FileText, Wrench, Check, Star, Save, AlertTriangle,
  CheckCircle2, Clock,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getHandover, updateHandover, markHandoverReady, openHandoverPdf, updateWarrantyClaim, resolvePunchItem,
  type HandoverState, type WarrantyClaim, type ClaimStatus,
} from '@/lib/api'

const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONO = { fontFamily: 'Space Mono, monospace' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fmtDate = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}
const fmtDT = (d: string | null) => (d ? `${fmtDate(d)}, ${new Date(d).toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })}` : '—')
/** ISO → valor para <input type="datetime-local"> en hora local */
const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)

const inputCls = 'w-full px-3 py-2 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
const labelCls = 'block text-[11px] text-[#8A95A5] mb-1'

const STATUS_CLS: Record<string, string> = {
  planning: 'bg-[#27384A] text-[#8A95A5]',
  walkthrough: 'bg-[#6B8CFF]/15 text-[#6B8CFF]',
  pending_signature: 'bg-[#FF6B35]/15 text-[#FF6B35]',
  signed: 'bg-[#4A9E6B]/15 text-[#4A9E6B]',
}
const CLAIM_OPTIONS: { value: ClaimStatus; label: string }[] = [
  { value: 'submitted', label: 'Recibida' },
  { value: 'in_review', label: 'En revisión' },
  { value: 'scheduled', label: 'Visita programada' },
  { value: 'resolved',  label: 'Resuelta' },
  { value: 'rejected',  label: 'No cubierta' },
]

function Section({ title, Icon, children, action }: { title: string; Icon: React.ElementType; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A]">
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#27384A]">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={HEAD}><Icon size={15} className="text-[#FF6B35]" />{title}</h3>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

function ClaimRow({ c, projectId, canEdit, onSaved }: { c: WarrantyClaim; projectId: number; canEdit: boolean; onSaved: () => void }) {
  const [st, setSt]       = useState<ClaimStatus>(c.status)
  const [visit, setVisit] = useState(toLocalInput(c.visit_at))
  const [notes, setNotes] = useState(c.resolution_notes)
  const [saving, setSaving] = useState(false)
  const dirty = st !== c.status || visit !== toLocalInput(c.visit_at) || notes !== c.resolution_notes

  const save = async () => {
    setSaving(true)
    try {
      await updateWarrantyClaim(projectId, c.id, { status: st, visit_at: fromLocalInput(visit), resolution_notes: notes })
      toast.success('Solicitud actualizada. Avisamos al cliente.')
      onSaved()
    } catch (e: any) { toast.error(e.message ?? 'No se pudo guardar') }
    finally { setSaving(false) }
  }

  return (
    <li className={cn('p-4 rounded-lg border', c.urgency === 'urgent' && c.status !== 'resolved' ? 'border-red-500/40 bg-red-500/5' : 'border-[#27384A] bg-[#131D28]/40')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-[#8A95A5]" style={MONO}>G-{String(c.number).padStart(3, '0')}</span>
        <p className="text-sm text-[#F0EDE8] font-medium">{c.title}</p>
        {c.urgency === 'urgent' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-400">Urgente</span>}
        {!c.within_warranty && <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400">Fuera de garantía</span>}
      </div>
      <p className="text-xs text-[#F0EDE8]/80 mt-1">{c.description}</p>
      <p className="text-[11px] text-[#8A95A5] mt-0.5">{c.location ? `${c.location} · ` : ''}{c.created_by_name} · {fmtDate(c.created_at)}</p>
      {c.photo_urls.length > 0 && (
        <div className="flex gap-1.5 mt-2">
          {c.photo_urls.map((u) => (
            <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="w-12 h-12 rounded-md overflow-hidden border border-[#27384A]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" className="w-full h-full object-cover" />
            </a>
          ))}
        </div>
      )}
      {canEdit && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
          <div>
            <label className={labelCls}>Estado</label>
            <select className={inputCls} value={st} onChange={(e) => setSt(e.target.value as ClaimStatus)}>
              {CLAIM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Visita</label>
            <input className={inputCls} type="datetime-local" value={visit} onChange={(e) => setVisit(e.target.value)} />
          </div>
          <div className="sm:row-span-2 flex flex-col">
            <label className={labelCls}>Respuesta al cliente</label>
            <textarea className={cn(inputCls, 'flex-1 min-h-[64px]')} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="sm:col-span-2 flex items-end">
            <button onClick={save} disabled={!dirty || saving}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold disabled:opacity-40">
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Guardar y avisar al cliente
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

export default function HandoverTab({ projectId }: { projectId: number }) {
  const [data, setData] = useState<HandoverState | null>(null)
  const [walk, setWalk] = useState('')
  const [months, setMonths] = useState(12)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const apply = (st: HandoverState) => {
    setData(st)
    setWalk(toLocalInput(st.handover?.walkthrough_at ?? null))
    setMonths(st.handover?.warranty_months ?? 12)
    setNotes(st.handover?.notes ?? '')
  }

  const load = useCallback(async () => {
    try { apply(await getHandover(projectId)) }
    catch (e: any) { toast.error(e.message ?? 'No se pudo cargar la entrega') }
  }, [projectId])

  useEffect(() => { load() }, [load])

  if (!data) return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>

  const h = data.handover
  const status = h?.status ?? 'planning'
  const signed = status === 'signed'
  const canEdit = data.can_edit

  const save = async () => {
    setBusy('save')
    try {
      apply(await updateHandover(projectId, { walkthrough_at: fromLocalInput(walk), warranty_months: months, notes }))
      toast.success(walk && walk !== toLocalInput(h?.walkthrough_at ?? null) ? 'Guardado. Avisamos al cliente del recorrido.' : 'Guardado')
    } catch (e: any) {
      const d = e?.data as Record<string, string[]> | undefined
      toast.error((d && Object.values(d).flat()[0]) || e.message || 'No se pudo guardar')
    } finally { setBusy(null) }
  }

  const ready = async (force = false) => {
    setBusy('ready')
    try {
      apply(await markHandoverReady(projectId, force))
      toast.success('Acta firmada por la constructora y enviada al cliente.')
    } catch (e: any) {
      if (e.status === 409 && !force) {
        if (window.confirm(`${e.message}\n\n¿Firmar y enviar el acta de todas formas?`)) { setBusy(null); return ready(true) }
      } else toast.error(e.message ?? 'No se pudo completar')
    } finally { setBusy(null) }
  }

  const resolve = async (id: number) => {
    const note = window.prompt('Nota de resolución (visible al cliente):', 'Corregido')
    if (note === null) return
    try { await resolvePunchItem(projectId, id, note); await load() }
    catch (e: any) { toast.error(e.message ?? 'No se pudo resolver') }
  }

  const openClaims = data.warranty_claims.filter((c) => !['resolved', 'rejected'].includes(c.status))

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-[#F0EDE8]" style={HEAD}>Entrega y garantía</h2>
          <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-medium', STATUS_CLS[status])}>{h?.status_display ?? 'En preparación'}</span>
        </div>
        {(status === 'pending_signature' || signed) && (
          <button onClick={() => openHandoverPdf(projectId).catch((e) => toast.error(e.message))}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3D5166] text-xs text-[#8A95A5] hover:text-[#FF6B35] hover:border-[#FF6B35]/40">
            <FileText size={13} /> Acta (PDF)
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* ── Configuración ───────────────────────────────────────────── */}
        <Section title="Recorrido final y acta" Icon={Home}>
          {signed && h ? (
            <div className="space-y-2 text-sm">
              <p className="text-[#F0EDE8] flex items-center gap-2"><CheckCircle2 size={15} className="text-[#4A9E6B]" /> Entregada el {fmtDate(h.delivered_on)} · firmada por {h.client_signer_name}</p>
              <p className="text-[#8A95A5] text-xs flex items-center gap-2"><ShieldCheck size={13} className={h.warranty_active ? 'text-[#4A9E6B]' : 'text-red-400'} />
                Garantía de {h.warranty_months} meses — {h.warranty_active ? 'activa' : 'vencida'} hasta el {fmtDate(h.warranty_ends_on)}</p>
              <p className="text-[#8A95A5] text-xs">Constructora: {h.company_signed_by_name} · {fmtDT(h.company_signed_at)} · Cliente: {fmtDT(h.client_signed_at)}</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Fecha y hora del recorrido final</label>
                  <input className={inputCls} type="datetime-local" value={walk} onChange={(e) => setWalk(e.target.value)} disabled={!canEdit} />
                </div>
                <div>
                  <label className={labelCls}>Garantía (meses)</label>
                  <input className={inputCls} style={MONO} type="number" min={1} max={120} value={months} onChange={(e) => setMonths(Number(e.target.value))} disabled={!canEdit} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Notas para el cliente (aparecen en el acta)</label>
                <textarea className={cn(inputCls, 'min-h-[70px]')} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit}
                          placeholder="Ej: se entregan 3 juegos de llaves y control del portón." />
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button onClick={save} disabled={busy === 'save'} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3D5166] text-xs text-[#F0EDE8] hover:border-[#FF6B35]/40 disabled:opacity-50">
                    {busy === 'save' ? <Loader2 size={12} className="animate-spin" /> : <CalendarClock size={12} />} Guardar{walk ? ' y avisar recorrido' : ''}
                  </button>
                  {status !== 'pending_signature' && (
                    <button onClick={() => ready()} disabled={busy === 'ready' || !h}
                            title={!h ? 'Guarda primero la configuración' : ''}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6B35] text-[#131D28] text-xs font-semibold disabled:opacity-50">
                      {busy === 'ready' ? <Loader2 size={12} className="animate-spin" /> : <PenLine size={12} />} Firmar acta y enviar al cliente
                    </button>
                  )}
                </div>
              )}
              {status === 'pending_signature' && (
                <p className="text-xs text-[#FF6B35] flex items-center gap-1.5"><Clock size={12} /> Esperando la firma del cliente (firmado por {h?.company_signed_by_name} el {fmtDT(h?.company_signed_at ?? null)}).</p>
              )}
            </div>
          )}
        </Section>

        {/* ── Pendientes ─────────────────────────────────────────────── */}
        <Section title={`Pendientes de obra (${data.open_punch_count} ${data.open_punch_count === 1 ? 'abierto' : 'abiertos'})`} Icon={Wrench}>
          {data.punch_items.length === 0 ? (
            <p className="text-xs text-[#8A95A5] text-center py-6">Sin pendientes. El cliente podrá reportarlos durante el recorrido.</p>
          ) : (
            <ul className="space-y-2.5 max-h-[360px] overflow-y-auto">
              {data.punch_items.map((p) => {
                const done = p.status === 'resolved' || p.status === 'closed'
                return (
                  <li key={p.id} className="flex items-start gap-3">
                    {done ? <CheckCircle2 size={14} className="text-[#4A9E6B] mt-0.5" /> : <AlertTriangle size={14} className="text-amber-400 mt-0.5" />}
                    <div className="flex-1 min-w-0">
                      <p className={cn('text-xs', done ? 'text-[#8A95A5] line-through' : 'text-[#F0EDE8]')}>#{p.number} {p.description}</p>
                      <p className="text-[10px] text-[#8A95A5]">{p.location || 'Sin ubicación'}{p.reported_by_client ? ' · reportado por el cliente' : ''} · {p.photo_urls.length} foto(s)</p>
                    </div>
                    {!done && canEdit && (
                      <button onClick={() => resolve(p.id)} className="flex items-center gap-1 px-2 py-1 rounded-md border border-[#3D5166] text-[10px] text-[#8A95A5] hover:text-[#4A9E6B] hover:border-[#4A9E6B]/50">
                        <Check size={10} /> Resolver
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Section>
      </div>

      {/* ── Garantía ───────────────────────────────────────────────────── */}
      {signed && (
        <Section title={`Solicitudes de garantía${openClaims.length ? ` (${openClaims.length} ${openClaims.length === 1 ? 'abierta' : 'abiertas'})` : ''}`} Icon={ShieldCheck}>
          {data.warranty_claims.length === 0 ? (
            <p className="text-xs text-[#8A95A5] text-center py-6">El cliente no ha enviado solicitudes de garantía.</p>
          ) : (
            <ul className="space-y-3">
              {data.warranty_claims.map((c) => <ClaimRow key={c.id} c={c} projectId={projectId} canEdit={canEdit} onSaved={load} />)}
            </ul>
          )}
        </Section>
      )}

      {data.feedback && (
        <Section title="Encuesta de satisfacción" Icon={Star}>
          <div className="flex items-start gap-4">
            <p className={cn('text-3xl font-bold', data.feedback.score >= 9 ? 'text-[#4A9E6B]' : data.feedback.score >= 7 ? 'text-amber-400' : 'text-red-400')} style={MONO}>
              {data.feedback.score}<span className="text-sm text-[#8A95A5]">/10</span>
            </p>
            <div>
              <p className="text-sm text-[#F0EDE8]">{data.feedback.comment || 'Sin comentario.'}</p>
              <p className="text-[11px] text-[#8A95A5] mt-1">
                {fmtDate(data.feedback.created_at)} · {data.feedback.nps_group === 'promoter' ? 'Promotor' : data.feedback.nps_group === 'passive' ? 'Pasivo' : 'Detractor'}
                {data.feedback.allow_testimonial && ' · ✓ autoriza usarlo como testimonio'}
              </p>
            </div>
          </div>
        </Section>
      )}
    </div>
  )
}
