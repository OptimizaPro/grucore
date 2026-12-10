'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Loader2, AlertCircle, Home, ClipboardCheck, PenLine, ShieldCheck, Camera, X, Upload, FileText, Download,
  CheckCircle2, Clock, CalendarClock, Wrench, Star, Send, Heart, FolderOpen, ExternalLink, AlertTriangle,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getHandover, reportHandoverPunch, signHandover, openHandoverPdf, createWarrantyClaim,
  submitFeedback, submitReferral, getDocuments,
  type HandoverState, type ClaimUrgency, type ProjectDocument, type DocumentType,
} from '@/lib/api'

const MONO = { fontFamily: 'Space Mono, monospace' }
const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fmtDate = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}
const fmtDateTime = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d)
  return `${fmtDate(d)}, ${dt.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })}`
}

const inputCls = 'w-full px-3 py-2.5 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
const labelCls = 'block text-xs text-[#8A95A5] mb-1.5'
const FOLDER_TYPES: DocumentType[] = ['as_built', 'warranty', 'manual', 'contract']
const FOLDER_LABELS: Partial<Record<DocumentType, string>> = {
  as_built: 'Planos finales', warranty: 'Garantías de equipos', manual: 'Manuales de uso', contract: 'Contrato',
}

const CLAIM_STATUS: Record<string, string> = {
  submitted: 'bg-[#6B8CFF]/15 text-[#6B8CFF]',
  in_review: 'bg-amber-500/15 text-amber-400',
  scheduled: 'bg-[#FF6B35]/15 text-[#FF6B35]',
  resolved:  'bg-[#4A9E6B]/15 text-[#4A9E6B]',
  rejected:  'bg-red-500/15 text-red-400',
}

function Card({ title, Icon, children, highlight, action }: {
  title: string; Icon: React.ElementType; children: React.ReactNode; highlight?: boolean; action?: React.ReactNode
}) {
  return (
    <section className={cn('rounded-xl bg-[#1F2D3A] border', highlight ? 'border-[#FF6B35]/50' : 'border-[#27384A]')}>
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#27384A]">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={HEAD}>
          <Icon size={15} className="text-[#FF6B35]" />{title}
        </h3>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

function PhotoPicker({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div>
      <input ref={ref} type="file" accept="image/*" multiple className="hidden"
             onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 5)); e.target.value = '' }} />
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <span key={i} className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#27384A]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={URL.createObjectURL(f)} alt="" className="w-full h-full object-cover" />
            <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))}
                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 flex items-center justify-center">
              <X size={10} className="text-white" />
            </button>
          </span>
        ))}
        {files.length < 5 && (
          <button type="button" onClick={() => ref.current?.click()}
                  className="w-16 h-16 rounded-lg border border-dashed border-[#3D5166] flex flex-col items-center justify-center gap-0.5 text-[#8A95A5] hover:border-[#FF6B35]/50 hover:text-[#FF6B35]">
            <Camera size={16} /><span className="text-[9px]">Foto</span>
          </button>
        )}
      </div>
    </div>
  )
}

function Thumbs({ urls }: { urls: string[] }) {
  if (!urls?.length) return null
  return (
    <div className="flex gap-1.5 mt-2">
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="w-12 h-12 rounded-md overflow-hidden border border-[#27384A]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={u} alt="" className="w-full h-full object-cover" loading="lazy" />
        </a>
      ))}
    </div>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function HandoverTab({ projectId, clientName }: { projectId: number; clientName?: string }) {
  const [data, setData]   = useState<HandoverState | null>(null)
  const [docs, setDocs]   = useState<ProjectDocument[]>([])
  const [error, setError] = useState('')

  // Formularios
  const [punchDesc, setPunchDesc] = useState('')
  const [punchLoc, setPunchLoc]   = useState('')
  const [punchFiles, setPunchFiles] = useState<File[]>([])
  const [signer, setSigner]       = useState(clientName ?? '')
  const [accept, setAccept]       = useState(false)
  const [claimOpen, setClaimOpen] = useState(false)
  const [claim, setClaim]         = useState({ title: '', description: '', location: '', urgency: 'normal' as ClaimUrgency })
  const [claimFiles, setClaimFiles] = useState<File[]>([])
  const [score, setScore]         = useState<number | null>(null)
  const [comment, setComment]     = useState('')
  const [testimonial, setTestimonial] = useState(false)
  const [ref, setRef]             = useState({ name: '', phone: '', email: '' })
  const [refSent, setRefSent]     = useState(0)
  const [busy, setBusy]           = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [st, ...lists] = await Promise.all([
        getHandover(projectId),
        ...FOLDER_TYPES.map((t) => getDocuments(projectId, { document_type: t }).catch(() => [] as ProjectDocument[])),
      ])
      setData(st as HandoverState)
      setDocs((lists as ProjectDocument[][]).flat())
      setError('')
    } catch (e: any) {
      setError(e.message ?? 'No se pudo cargar la entrega')
    }
  }, [projectId])

  useEffect(() => { setData(null); load() }, [load])

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key)
    try { await fn(); if (ok) toast.success(ok); await load(); return true }
    catch (e: any) {
      const d = e?.data as Record<string, unknown> | undefined
      const first = d && typeof d === 'object' ? Object.values(d).flat().find((x) => typeof x === 'string') : null
      toast.error((first as string) || e.message || 'Algo salió mal')
      return false
    } finally { setBusy(null) }
  }

  if (error) {
    return <div className="flex flex-col items-center gap-3 py-20 text-center"><AlertCircle size={28} className="text-red-400" /><p className="text-sm text-[#8A95A5]">{error}</p></div>
  }
  if (!data) return <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[#FF6B35]" /></div>

  const h = data.handover
  const status = h?.status ?? 'planning'
  const steps = [
    { key: 'walkthrough',       label: 'Recorrido final',  Icon: ClipboardCheck },
    { key: 'pending_signature', label: 'Firma del acta',    Icon: PenLine },
    { key: 'signed',            label: 'Garantía activa',   Icon: ShieldCheck },
  ]
  const stepIdx = { planning: -1, walkthrough: 0, pending_signature: 1, signed: 2 }[status]
  const warrantyDaysLeft = h?.warranty_ends_on
    ? Math.ceil((new Date(`${h.warranty_ends_on}T00:00:00`).getTime() - Date.now()) / 86_400_000) : null

  return (
    <div className="max-w-6xl space-y-6">
      {/* ── Pasos ───────────────────────────────────────────────────────── */}
      <div className="rounded-xl bg-[#1F2D3A] border border-[#27384A] p-5">
        <div className="flex items-center">
          {steps.map((s, i) => {
            const done = i < stepIdx || (i === stepIdx && status === 'signed')
            const current = i === stepIdx && status !== 'signed'
            return (
              <div key={s.key} className="flex-1 flex items-center">
                <div className="flex flex-col items-center gap-1.5 text-center flex-shrink-0">
                  <span className={cn('w-9 h-9 rounded-full flex items-center justify-center border-2',
                    done ? 'bg-[#4A9E6B] border-[#4A9E6B]' : current ? 'border-[#FF6B35] bg-[#FF6B35]/15' : 'border-[#27384A]')}>
                    {done ? <CheckCircle2 size={16} className="text-white" /> : <s.Icon size={15} className={current ? 'text-[#FF6B35]' : 'text-[#8A95A5]'} />}
                  </span>
                  <span className={cn('text-[11px]', current ? 'text-[#F0EDE8] font-medium' : 'text-[#8A95A5]')}>{s.label}</span>
                </div>
                {i < steps.length - 1 && <div className={cn('flex-1 h-0.5 mx-2 mb-5', i < stepIdx ? 'bg-[#4A9E6B]' : 'bg-[#27384A]')} />}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Preparación ─────────────────────────────────────────────────── */}
      {status === 'planning' && (
        <Card title="Así será la entrega de tu obra" Icon={Home}>
          <ol className="space-y-3 text-sm text-[#F0EDE8]">
            <li><strong>1. Recorrido final.</strong> <span className="text-[#8A95A5]">Te avisaremos la fecha. Recorreremos la obra juntos y podrás reportar aquí, con fotos, cualquier detalle por corregir.</span></li>
            <li><strong>2. Acta de entrega.</strong> <span className="text-[#8A95A5]">Cuando todo esté listo, firmarás el acta en línea desde esta sección.</span></li>
            <li><strong>3. Garantía.</strong> <span className="text-[#8A95A5]">Al firmar se activa tu garantía y podrás solicitar atención desde aquí cuando lo necesites.</span></li>
          </ol>
        </Card>
      )}

      {/* ── Recorrido final ─────────────────────────────────────────────── */}
      {(status === 'walkthrough' || status === 'pending_signature') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card title="Recorrido final" Icon={ClipboardCheck} highlight={status === 'walkthrough'}>
            {h?.walkthrough_at && (
              <div className="flex items-center gap-3 p-3 rounded-lg bg-[#131D28] border border-[#27384A] mb-4">
                <CalendarClock size={18} className="text-[#FF6B35]" />
                <div><p className="text-[10px] text-[#8A95A5]">Fecha y hora</p><p className="text-sm text-[#F0EDE8]">{fmtDateTime(h.walkthrough_at)}</p></div>
              </div>
            )}
            {h?.notes && <p className="text-xs text-[#8A95A5] mb-4 whitespace-pre-line">{h.notes}</p>}

            {status === 'walkthrough' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const ok = await run('punch', () => reportHandoverPunch(projectId, punchDesc, punchLoc, punchFiles), 'Detalle reportado. ¡Gracias!')
                  if (ok) { setPunchDesc(''); setPunchLoc(''); setPunchFiles([]) }
                }}
                className="space-y-3"
              >
                <p className="text-xs font-semibold text-[#F0EDE8]">¿Viste algo por corregir? Repórtalo</p>
                <textarea className={cn(inputCls, 'min-h-[70px]')} value={punchDesc} onChange={(e) => setPunchDesc(e.target.value)}
                          placeholder="Ej: la puerta del baño roza el piso" required minLength={5} />
                <input className={inputCls} value={punchLoc} onChange={(e) => setPunchLoc(e.target.value)} placeholder="Ubicación (ej: baño de visitas)" />
                <PhotoPicker files={punchFiles} setFiles={setPunchFiles} />
                <button type="submit" disabled={busy === 'punch'}
                        className="w-full py-2.5 rounded-lg bg-[#FF6B35] text-[#1A2530] text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
                  {busy === 'punch' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Reportar detalle
                </button>
              </form>
            )}
          </Card>

          <Card title={`Detalles por corregir (${data.open_punch_count} ${data.open_punch_count === 1 ? 'abierto' : 'abiertos'})`} Icon={Wrench}>
            {data.punch_items.length === 0 ? (
              <p className="text-xs text-[#8A95A5] text-center py-6">No hay detalles registrados.</p>
            ) : (
              <ul className="space-y-3 max-h-[420px] overflow-y-auto">
                {data.punch_items.map((p) => {
                  const done = p.status === 'resolved' || p.status === 'closed'
                  return (
                    <li key={p.id} className="flex items-start gap-3">
                      {done ? <CheckCircle2 size={15} className="text-[#4A9E6B] mt-0.5 flex-shrink-0" /> : <Clock size={15} className="text-amber-400 mt-0.5 flex-shrink-0" />}
                      <div className="min-w-0">
                        <p className={cn('text-xs', done ? 'text-[#8A95A5] line-through' : 'text-[#F0EDE8]')}>{p.description}</p>
                        <p className="text-[10px] text-[#8A95A5]">
                          {p.location || 'Sin ubicación'} · {p.status_display}{p.reported_by_client ? ' · reportado por ti' : ''}
                        </p>
                        {p.resolution_notes && done && <p className="text-[10px] text-[#4A9E6B] mt-0.5">{p.resolution_notes}</p>}
                        <Thumbs urls={p.photo_urls} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* ── Firma del acta ──────────────────────────────────────────────── */}
      {status === 'pending_signature' && h && (
        <Card title="Acta de entrega" Icon={PenLine} highlight
              action={<button onClick={() => openHandoverPdf(projectId).catch((e) => toast.error(e.message))}
                              className="flex items-center gap-1.5 text-xs text-[#FF6B35] hover:underline"><FileText size={13} /> Ver acta (PDF)</button>}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
            <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]"><p className="text-[10px] text-[#8A95A5]">Garantía</p><p className="text-sm text-[#F0EDE8]">{h.warranty_months} meses desde la firma</p></div>
            <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]"><p className="text-[10px] text-[#8A95A5]">Firmado por la constructora</p><p className="text-sm text-[#F0EDE8]">{h.company_signed_by_name ?? '—'}</p><p className="text-[10px] text-[#8A95A5]">{fmtDateTime(h.company_signed_at)}</p></div>
            <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]"><p className="text-[10px] text-[#8A95A5]">Detalles pendientes</p><p className="text-sm text-[#F0EDE8]">{data.open_punch_count === 0 ? 'Ninguno' : `${data.open_punch_count} (se resolverán tras la entrega)`}</p></div>
          </div>
          <form
            onSubmit={(e) => { e.preventDefault(); run('sign', () => signHandover(projectId, signer.trim()), '¡Felicidades! Recibiste tu obra y tu garantía está activa.') }}
            className="space-y-3 max-w-lg"
          >
            <div>
              <label className={labelCls}>Escribe tu nombre completo para firmar</label>
              <input className={inputCls} value={signer} onChange={(e) => setSigner(e.target.value)} required minLength={3} maxLength={200} />
            </div>
            <label className="flex items-start gap-2.5 text-xs text-[#8A95A5] cursor-pointer select-none">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 accent-[#FF6B35]" />
              He realizado el recorrido final, revisé el acta de entrega y recibo la obra en las condiciones descritas.
            </label>
            <button type="submit" disabled={!accept || signer.trim().length < 3 || busy === 'sign'}
                    className="w-full py-3 rounded-lg bg-[#FF6B35] text-[#1A2530] text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2">
              {busy === 'sign' ? <Loader2 size={14} className="animate-spin" /> : <PenLine size={14} />} Firmar acta de entrega
            </button>
            <p className="text-[10px] text-[#8A95A5]">Tu firma electrónica se registra con fecha, hora y dirección IP.</p>
          </form>
        </Card>
      )}

      {/* ── Garantía ────────────────────────────────────────────────────── */}
      {status === 'signed' && h && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-[#1F2D3A] border border-[#27384A]">
              <p className="text-xs text-[#8A95A5] mb-2">Obra entregada</p>
              <p className="text-lg font-semibold text-[#F0EDE8]" style={MONO}>{fmtDate(h.delivered_on)}</p>
              <p className="text-[10px] text-[#8A95A5] mt-1">Firmada por {h.client_signer_name}</p>
            </div>
            <div className={cn('p-5 rounded-xl border', h.warranty_active ? 'bg-[#4A9E6B]/10 border-[#4A9E6B]/40' : 'bg-[#1F2D3A] border-[#27384A]')}>
              <p className="text-xs text-[#8A95A5] mb-2 flex items-center gap-1.5"><ShieldCheck size={12} className={h.warranty_active ? 'text-[#4A9E6B]' : ''} />Garantía</p>
              <p className="text-lg font-semibold text-[#F0EDE8]" style={MONO}>{h.warranty_active ? 'Activa' : 'Vencida'}</p>
              <p className="text-[10px] text-[#8A95A5] mt-1">
                hasta el {fmtDate(h.warranty_ends_on)}{warrantyDaysLeft !== null && warrantyDaysLeft >= 0 ? ` · quedan ${warrantyDaysLeft} días` : ''}
              </p>
            </div>
            <button onClick={() => openHandoverPdf(projectId).catch((e) => toast.error(e.message))}
                    className="p-5 rounded-xl bg-[#1F2D3A] border border-[#27384A] text-left hover:border-[#FF6B35]/40 transition-colors">
              <p className="text-xs text-[#8A95A5] mb-2">Acta de entrega firmada</p>
              <p className="text-sm font-semibold text-[#FF6B35] flex items-center gap-1.5"><Download size={14} /> Descargar PDF</p>
            </button>
          </div>

          <Card
            title="Solicitudes de garantía" Icon={Wrench}
            action={!claimOpen && (
              <button onClick={() => setClaimOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6B35] text-[#1A2530] text-xs font-semibold">
                <Wrench size={12} /> Solicitar garantía
              </button>
            )}
          >
            {claimOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const ok = await run('claim', () => createWarrantyClaim(projectId, claim, claimFiles),
                    'Recibimos tu solicitud. Te contactaremos para coordinar.')
                  if (ok) { setClaimOpen(false); setClaim({ title: '', description: '', location: '', urgency: 'normal' }); setClaimFiles([]) }
                }}
                className="mb-6 p-4 rounded-lg border border-[#3D5166] space-y-3"
              >
                {!h.warranty_active && (
                  <p className="flex items-start gap-2 text-xs text-amber-400"><AlertTriangle size={13} className="mt-0.5" />Tu garantía venció; aun así revisaremos tu solicitud.</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div><label className={labelCls}>¿Qué ocurre? *</label><input className={inputCls} value={claim.title} onChange={(e) => setClaim({ ...claim, title: e.target.value })} required maxLength={200} placeholder="Ej: fuga en el lavamanos" /></div>
                  <div><label className={labelCls}>Ubicación</label><input className={inputCls} value={claim.location} onChange={(e) => setClaim({ ...claim, location: e.target.value })} maxLength={150} placeholder="Ej: baño principal" /></div>
                </div>
                <div><label className={labelCls}>Descripción *</label><textarea className={cn(inputCls, 'min-h-[70px]')} value={claim.description} onChange={(e) => setClaim({ ...claim, description: e.target.value })} required /></div>
                <div>
                  <label className={labelCls}>Urgencia</label>
                  <div className="flex flex-wrap gap-2">
                    {([['low', 'Puede esperar'], ['normal', 'Normal'], ['urgent', 'Urgente: fuga, eléctrico, seguridad']] as [ClaimUrgency, string][]).map(([v, l]) => (
                      <button key={v} type="button" onClick={() => setClaim({ ...claim, urgency: v })}
                              className={cn('px-3 py-1.5 rounded-lg border text-xs', claim.urgency === v
                                ? v === 'urgent' ? 'border-red-400 bg-red-500/15 text-red-300' : 'border-[#FF6B35] bg-[#FF6B35]/15 text-[#FF6B35]'
                                : 'border-[#27384A] text-[#8A95A5]')}>{l}</button>
                    ))}
                  </div>
                </div>
                <PhotoPicker files={claimFiles} setFiles={setClaimFiles} />
                <div className="flex gap-2 justify-end">
                  <button type="button" onClick={() => setClaimOpen(false)} className="px-4 py-2 text-xs text-[#8A95A5]">Cancelar</button>
                  <button type="submit" disabled={busy === 'claim'} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6B35] text-[#1A2530] text-xs font-semibold disabled:opacity-50">
                    {busy === 'claim' ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Enviar solicitud
                  </button>
                </div>
              </form>
            )}

            {data.warranty_claims.length === 0 ? (
              !claimOpen && <p className="text-xs text-[#8A95A5] text-center py-6">No tienes solicitudes. Si algo falla, estamos para ayudarte.</p>
            ) : (
              <ul className="divide-y divide-[#27384A] -my-3">
                {data.warranty_claims.map((c) => (
                  <li key={c.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-[#8A95A5]" style={MONO}>G-{String(c.number).padStart(3, '0')}</span>
                      <p className="text-sm text-[#F0EDE8]">{c.title}</p>
                      <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-medium', CLAIM_STATUS[c.status])}>{c.status_display}</span>
                      {c.urgency === 'urgent' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-400">Urgente</span>}
                    </div>
                    <p className="text-[11px] text-[#8A95A5] mt-0.5">{c.location ? `${c.location} · ` : ''}enviada el {fmtDate(c.created_at)}</p>
                    {c.visit_at && c.status !== 'resolved' && <p className="text-xs text-[#FF6B35] mt-1 flex items-center gap-1"><CalendarClock size={12} /> Visita: {fmtDateTime(c.visit_at)}</p>}
                    {c.resolution_notes && <p className="text-xs text-[#F0EDE8]/80 mt-1">{c.resolution_notes}</p>}
                    <Thumbs urls={c.photo_urls} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* ── Encuesta + referidos ──────────────────────────────────── */}
          {!data.feedback ? (
            <Card title="¿Cómo fue tu experiencia?" Icon={Star}>
              <p className="text-sm text-[#F0EDE8] mb-3">Del 0 al 10, ¿qué tan probable es que nos recomiendes a un amigo o familiar?</p>
              <div className="flex flex-wrap gap-1.5 mb-4">
                {Array.from({ length: 11 }, (_, n) => (
                  <button key={n} type="button" onClick={() => setScore(n)}
                          className={cn('w-9 h-9 rounded-lg border text-sm transition-colors', score === n
                            ? n >= 9 ? 'bg-[#4A9E6B] border-[#4A9E6B] text-white' : n >= 7 ? 'bg-amber-500 border-amber-500 text-[#131D28]' : 'bg-red-500 border-red-500 text-white'
                            : 'border-[#27384A] text-[#8A95A5] hover:border-[#FF6B35]/50')} style={MONO}>{n}</button>
                ))}
              </div>
              {score !== null && (
                <form onSubmit={(e) => { e.preventDefault(); run('fb', () => submitFeedback(projectId, { score, comment, allow_testimonial: testimonial }), '¡Gracias por tu opinión!') }} className="space-y-3 max-w-xl">
                  <textarea className={cn(inputCls, 'min-h-[80px]')} value={comment} onChange={(e) => setComment(e.target.value)}
                            placeholder={score >= 9 ? '¿Qué fue lo que más te gustó?' : '¿Qué podríamos haber hecho mejor?'} />
                  <label className="flex items-center gap-2 text-xs text-[#8A95A5] cursor-pointer select-none">
                    <input type="checkbox" checked={testimonial} onChange={(e) => setTestimonial(e.target.checked)} className="accent-[#FF6B35]" />
                    Autorizo usar mi comentario como testimonio
                  </label>
                  <button type="submit" disabled={busy === 'fb'} className="px-4 py-2 rounded-lg bg-[#FF6B35] text-[#1A2530] text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5">
                    {busy === 'fb' && <Loader2 size={12} className="animate-spin" />} Enviar
                  </button>
                </form>
              )}
            </Card>
          ) : data.feedback.nps_group === 'promoter' && (
            <Card title="¿Conoces a alguien que quiera construir o remodelar?" Icon={Heart}>
              <p className="text-sm text-[#8A95A5] mb-4">Nos encantaría ayudarle como te ayudamos a ti. Déjanos sus datos y lo contactaremos de tu parte.</p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  const ok = await run('ref', () => submitReferral(projectId, ref), '¡Gracias por recomendarnos!')
                  if (ok) { setRef({ name: '', phone: '', email: '' }); setRefSent((n) => n + 1) }
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <input className={inputCls} value={ref.name} onChange={(e) => setRef({ ...ref, name: e.target.value })} placeholder="Nombre" required minLength={2} />
                <input className={inputCls} value={ref.phone} onChange={(e) => setRef({ ...ref, phone: e.target.value })} placeholder="Teléfono" required minLength={6} inputMode="tel" />
                <input className={inputCls} type="email" value={ref.email} onChange={(e) => setRef({ ...ref, email: e.target.value })} placeholder="Email (opcional)" />
                <button type="submit" disabled={busy === 'ref'} className="py-2.5 rounded-lg bg-[#FF6B35] text-[#1A2530] text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2">
                  {busy === 'ref' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Recomendar
                </button>
              </form>
              {refSent > 0 && <p className="text-xs text-[#4A9E6B] mt-3">Enviaste {refSent} referido{refSent > 1 ? 's' : ''}. ¡Gracias!</p>}
            </Card>
          )}
        </>
      )}

      {/* ── Carpeta de la obra ──────────────────────────────────────────── */}
      <Card title="Carpeta de tu obra" Icon={FolderOpen}>
        {docs.length === 0 ? (
          <p className="text-xs text-[#8A95A5]">Aquí encontrarás tu contrato, planos finales, garantías de equipos y manuales de uso a medida que el equipo los suba.</p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {docs.map((d) => (
              <li key={d.id}>
                <a href={d.file_url} target="_blank" rel="noopener noreferrer"
                   className="flex items-center gap-3 p-3 rounded-lg bg-[#131D28] border border-[#27384A] hover:border-[#FF6B35]/40 transition-colors">
                  <FileText size={16} className="text-[#FF6B35] flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#F0EDE8] truncate">{d.title}</p>
                    <p className="text-[10px] text-[#8A95A5]">{FOLDER_LABELS[d.document_type] ?? d.document_type}</p>
                  </div>
                  <ExternalLink size={12} className="text-[#8A95A5]" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
