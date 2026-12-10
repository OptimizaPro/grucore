'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Loader2, AlertCircle, FileText, Upload, X, Check, Copy, Landmark, Receipt, Wallet,
  Clock, CheckCircle2, XCircle, ChevronDown, ExternalLink, FileDiff, Paperclip,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  getProjectStatement, uploadPaymentReceipt, PAYMENT_METHOD_LABELS,
  type ProjectStatement, type PaymentMethod, type StatementInvoice,
} from '@/lib/api'

// ─── Helpers ──────────────────────────────────────────────────────────────────

const MONO = { fontFamily: 'Space Mono, monospace' }
const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmtGtq(v: number | string | null | undefined) {
  return `Q ${Number(v ?? 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmtDate(d: string | null | undefined) {
  if (!d) return '—'
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}

function todayISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const INVOICE_STATUS: Record<StatementInvoice['status'], { label: string; cls: string }> = {
  sent:    { label: 'Pendiente', cls: 'bg-[#6B8CFF]/15 text-[#6B8CFF]' },
  viewed:  { label: 'Pendiente', cls: 'bg-[#6B8CFF]/15 text-[#6B8CFF]' },
  overdue: { label: 'Vencida',   cls: 'bg-red-500/15 text-red-400' },
  paid:    { label: 'Pagada',    cls: 'bg-[#4A9E6B]/15 text-[#4A9E6B]' },
}

const RECEIPT_STATUS = {
  pending:   { label: 'En verificación', cls: 'bg-amber-500/15 text-amber-400', Icon: Clock },
  confirmed: { label: 'Confirmado',      cls: 'bg-[#4A9E6B]/15 text-[#4A9E6B]', Icon: CheckCircle2 },
  rejected:  { label: 'Rechazado',       cls: 'bg-red-500/15 text-red-400',     Icon: XCircle },
} as const

type PayTarget = { kind: 'invoice' | 'milestone' | 'general'; id?: number; label: string; amount?: number }

// ─── Modal: reportar pago ─────────────────────────────────────────────────────

function ReportPaymentModal({
  projectId, target, targets, onClose, onDone,
}: {
  projectId: number
  target: PayTarget
  targets: PayTarget[]
  onClose: () => void
  onDone: () => void
}) {
  const [selected, setSelected]   = useState<PayTarget>(target)
  const [amount, setAmount]       = useState(target.amount ? target.amount.toFixed(2) : '')
  const [date, setDate]           = useState(todayISO())
  const [method, setMethod]       = useState<PaymentMethod>('transfer')
  const [reference, setReference] = useState('')
  const [notes, setNotes]         = useState('')
  const [file, setFile]           = useState<File | null>(null)
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const pickTarget = (key: string) => {
    const t = targets.find((x) => `${x.kind}:${x.id ?? ''}` === key) ?? targets[0]
    setSelected(t)
    if (t.amount) setAmount(t.amount.toFixed(2))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!file) { setError('Adjunta la foto o PDF de tu comprobante.'); return }
    if (!(Number(amount) > 0)) { setError('Indica el monto pagado.'); return }
    setSaving(true)
    try {
      await uploadPaymentReceipt(projectId, {
        file, amount_gtq: amount, payment_date: date, method, reference, notes,
        invoice:   selected.kind === 'invoice' ? selected.id : null,
        milestone: selected.kind === 'milestone' ? selected.id : null,
      })
      toast.success('Comprobante enviado. Te avisaremos cuando lo verifiquemos.')
      onDone()
    } catch (err: any) {
      const data = err?.data as Record<string, string[]> | undefined
      const first = data && typeof data === 'object' ? Object.values(data).flat()[0] : null
      setError((typeof first === 'string' && first) || err.message || 'No se pudo enviar el comprobante')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full px-3 py-2.5 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
  const labelCls = 'block text-xs text-[#8A95A5] mb-1.5'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#1A2530] border border-[#27384A] rounded-t-2xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#27384A] sticky top-0 bg-[#1A2530] z-10">
          <div>
            <h3 className="text-[16px] font-semibold text-[#F0EDE8]" style={HEAD}>Reportar un pago</h3>
            <p className="text-xs text-[#8A95A5]">Adjunta tu comprobante y lo verificaremos.</p>
          </div>
          <button type="button" onClick={onClose} className="text-[#8A95A5] hover:text-[#F0EDE8]"><X size={18} /></button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className={labelCls}>¿Qué estás pagando?</label>
            <select className={inputCls} value={`${selected.kind}:${selected.id ?? ''}`} onChange={(e) => pickTarget(e.target.value)}>
              {targets.map((t) => (
                <option key={`${t.kind}:${t.id ?? ''}`} value={`${t.kind}:${t.id ?? ''}`}>{t.label}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Monto pagado (Q)</label>
              <input className={inputCls} style={MONO} type="number" step="0.01" min="0.01" inputMode="decimal"
                     value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </div>
            <div>
              <label className={labelCls}>Fecha del pago</label>
              <input className={inputCls} type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Método</label>
              <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>No. de referencia / boleta</label>
              <input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Opcional" maxLength={120} />
            </div>
          </div>

          <div>
            <label className={labelCls}>Comprobante (foto o PDF, máx. 10 MB)</label>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={cn(
                'w-full flex items-center gap-3 px-4 py-4 rounded-lg border border-dashed transition-colors text-left',
                file ? 'border-[#4A9E6B]/50 bg-[#4A9E6B]/5' : 'border-[#3D5166] hover:border-[#FF6B35]/50',
              )}
            >
              {file ? <Paperclip size={16} className="text-[#4A9E6B]" /> : <Upload size={16} className="text-[#8A95A5]" />}
              <span className="text-sm text-[#F0EDE8] truncate flex-1">{file ? file.name : 'Seleccionar archivo o tomar foto'}</span>
              {file && <span className="text-[10px] text-[#8A95A5]" style={MONO}>{(file.size / 1024 / 1024).toFixed(1)} MB</span>}
            </button>
          </div>

          <div>
            <label className={labelCls}>Notas para el equipo</label>
            <textarea className={cn(inputCls, 'min-h-[70px] resize-y')} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
          </div>

          {error && (
            <p className="flex items-start gap-2 text-xs text-red-400"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" />{error}</p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#27384A] flex gap-3 sticky bottom-0 bg-[#1A2530]">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-lg border border-[#3D5166] text-sm text-[#8A95A5] hover:text-[#F0EDE8]">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 py-2.5 rounded-lg bg-[#FF6B35] text-[#1A2530] text-sm font-semibold hover:bg-[#FF8557] disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            Enviar comprobante
          </button>
        </div>
      </form>
    </div>
  )
}

// ─── Pieces ───────────────────────────────────────────────────────────────────

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  if (!value) return null
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-[10px] text-[#8A95A5]">{label}</p>
        <p className="text-sm text-[#F0EDE8] truncate" style={MONO}>{value}</p>
      </div>
      <button
        type="button"
        onClick={() => { navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
        className="p-2 rounded-lg text-[#8A95A5] hover:text-[#FF6B35] hover:bg-[#131D28] transition-colors flex-shrink-0"
        title="Copiar"
      >
        {copied ? <Check size={14} className="text-[#4A9E6B]" /> : <Copy size={14} />}
      </button>
    </div>
  )
}

function Section({ title, Icon, children, action }: {
  title: string; Icon: React.ElementType; children: React.ReactNode; action?: React.ReactNode
}) {
  return (
    <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A]">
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

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function AccountStatementTab({ projectId }: { projectId: number }) {
  const [data, setData]       = useState<ProjectStatement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')
  const [payModal, setPayModal] = useState<PayTarget | null>(null)
  const [showCOs, setShowCOs] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await getProjectStatement(projectId))
      setError('')
    } catch (e: any) {
      setError(e.message ?? 'No se pudo cargar tu estado de cuenta')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => { setLoading(true); load() }, [load])

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[#FF6B35]" /></div>
  }
  if (error || !data) {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center">
        <AlertCircle size={28} className="text-red-400" />
        <p className="text-sm text-[#8A95A5]">{error || 'Sin datos'}</p>
        <button onClick={() => { setLoading(true); load() }} className="text-xs text-[#FF6B35] hover:underline">Reintentar</button>
      </div>
    )
  }

  const { contract, totals } = data
  const unpaidInvoices = data.invoices.filter((i) => i.status !== 'paid')
  const payableMilestones = data.milestones.filter(
    (m) => m.status === 'approved' && !data.invoices.some((i) => i.milestone_id === m.id),
  )

  const targets: PayTarget[] = [
    ...unpaidInvoices.map((i) => ({ kind: 'invoice' as const, id: i.id, label: `Factura ${i.invoice_number} — ${fmtGtq(i.total)}`, amount: i.total })),
    ...payableMilestones.map((m) => ({ kind: 'milestone' as const, id: m.id, label: `Hito: ${m.name} — ${fmtGtq(m.amount)}`, amount: m.amount })),
    { kind: 'general' as const, label: 'Abono a cuenta (sin factura específica)' },
  ]

  const pct = (v: number) => (contract.current > 0 ? Math.min((v / contract.current) * 100, 100) : 0)

  return (
    <div className="max-w-6xl space-y-6">
      {payModal && (
        <ReportPaymentModal
          projectId={projectId}
          target={payModal}
          targets={targets}
          onClose={() => setPayModal(null)}
          onDone={() => { setPayModal(null); load() }}
        />
      )}

      {/* ── Resumen ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Contrato vigente', value: contract.current, sub: contract.change_orders_total ? `incluye ${fmtGtq(contract.change_orders_total)} en cambios` : 'sin órdenes de cambio', color: '#F0EDE8' },
          { label: 'Facturado',        value: totals.invoiced,  sub: `${fmtGtq(totals.to_invoice)} por facturar`, color: '#6B8CFF' },
          { label: 'Pagado',           value: totals.paid,      sub: totals.paid_pct_of_contract !== null ? `${totals.paid_pct_of_contract}% del contrato` : '', color: '#4A9E6B' },
          { label: 'Saldo pendiente',  value: totals.balance,   sub: totals.overdue > 0 ? `${fmtGtq(totals.overdue)} vencido` : 'nada vencido', color: totals.overdue > 0 ? '#F87171' : '#FF6B35' },
        ].map((c) => (
          <div key={c.label} className="p-5 rounded-xl bg-[#1F2D3A] border border-[#27384A]">
            <p className="text-xs text-[#8A95A5] mb-2">{c.label}</p>
            <p className="text-lg font-semibold truncate" style={{ ...MONO, color: c.color }}>{fmtGtq(c.value)}</p>
            <p className={cn('text-[10px] mt-1 truncate', c.label === 'Saldo pendiente' && totals.overdue > 0 ? 'text-red-400' : 'text-[#8A95A5]')}>{c.sub}</p>
          </div>
        ))}
      </div>

      {/* Barra de progreso de pago */}
      <div className="p-5 rounded-xl bg-[#1F2D3A] border border-[#27384A]">
        <div className="flex items-center justify-between text-xs mb-3">
          <span className="text-[#8A95A5]">Avance de pagos sobre el contrato</span>
          <span className="text-[#F0EDE8]" style={MONO}>{fmtGtq(totals.paid)} / {fmtGtq(contract.current)}</span>
        </div>
        <div className="relative h-3 rounded-full bg-[#131D28] overflow-hidden">
          <div className="absolute inset-y-0 left-0 bg-[#6B8CFF]/35 rounded-full" style={{ width: `${pct(totals.invoiced)}%` }} />
          <div className="absolute inset-y-0 left-0 bg-[#4A9E6B] rounded-full" style={{ width: `${pct(totals.paid)}%` }} />
        </div>
        <div className="flex flex-wrap gap-4 mt-3 text-[10px] text-[#8A95A5]">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#4A9E6B]" />Pagado</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#6B8CFF]/60" />Facturado</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#131D28] border border-[#27384A]" />Por facturar</span>
        </div>

        {/* Desglose del contrato */}
        <button
          onClick={() => setShowCOs(!showCOs)}
          className="mt-4 flex items-center gap-1 text-xs text-[#8A95A5] hover:text-[#F0EDE8] transition-colors"
        >
          <ChevronDown size={13} className={cn('transition-transform', showCOs && 'rotate-180')} />
          Desglose del contrato
        </button>
        {showCOs && (
          <div className="mt-3 space-y-1.5 text-xs">
            <div className="flex justify-between"><span className="text-[#8A95A5]">Contrato original</span><span className="text-[#F0EDE8]" style={MONO}>{fmtGtq(contract.original)}</span></div>
            {contract.change_orders.map((co) => (
              <div key={co.id} className="flex justify-between gap-3">
                <span className="text-[#8A95A5] flex items-center gap-1.5 min-w-0">
                  <FileDiff size={11} className="flex-shrink-0" />
                  <span className="truncate">OC #{co.number} · {co.title}{co.schedule_days_impact ? ` (${co.schedule_days_impact > 0 ? '+' : ''}${co.schedule_days_impact} días)` : ''}</span>
                </span>
                <span className={co.amount >= 0 ? 'text-[#FF6B35]' : 'text-[#4A9E6B]'} style={MONO}>{co.amount >= 0 ? '+' : ''}{fmtGtq(co.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between pt-2 border-t border-[#27384A]">
              <span className="text-[#F0EDE8] font-medium">Contrato vigente</span>
              <span className="text-[#F0EDE8] font-semibold" style={MONO}>{fmtGtq(contract.current)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Facturas ──────────────────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-6">
          <Section
            title="Facturas"
            Icon={Receipt}
            action={
              <button
                onClick={() => setPayModal(targets[0])}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6B35] text-[#1A2530] text-xs font-semibold hover:bg-[#FF8557] transition-colors"
              >
                <Upload size={12} /> Reportar pago
              </button>
            }
          >
            {data.invoices.length === 0 ? (
              <p className="text-sm text-[#8A95A5] text-center py-6">Aún no hay facturas emitidas.</p>
            ) : (
              <ul className="divide-y divide-[#27384A] -my-3">
                {data.invoices.map((inv) => {
                  const st = INVOICE_STATUS[inv.status]
                  return (
                    <li key={inv.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm text-[#F0EDE8] font-medium" style={MONO}>{inv.invoice_number}</p>
                          <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-medium', st.cls)}>{st.label}</span>
                          {inv.has_pending_receipt && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-amber-500/15 text-amber-400">Pago en verificación</span>
                          )}
                        </div>
                        <p className="text-xs text-[#8A95A5] truncate mt-0.5">{inv.title}</p>
                        <p className="text-[10px] text-[#8A95A5] mt-0.5">
                          Emitida {fmtDate(inv.issue_date)}
                          {inv.status === 'paid'
                            ? <> · pagada {fmtDate(inv.paid_at)}</>
                            : inv.due_date && <> · <span className={inv.status === 'overdue' ? 'text-red-400' : ''}>vence {fmtDate(inv.due_date)}</span></>}
                          {inv.fel_number && <> · FEL {inv.fel_number}</>}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                        <p className="text-sm font-semibold text-[#F0EDE8]" style={MONO}>{fmtGtq(inv.total)}</p>
                        {inv.status !== 'paid' && !inv.has_pending_receipt && (
                          <button
                            onClick={() => setPayModal({ kind: 'invoice', id: inv.id, label: `Factura ${inv.invoice_number} — ${fmtGtq(inv.total)}`, amount: inv.total })}
                            className="text-[11px] text-[#FF6B35] hover:underline"
                          >
                            Reportar pago
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Section>

          {/* ── Comprobantes ─────────────────────────────────────────── */}
          {data.receipts.length > 0 && (
            <Section title="Mis comprobantes" Icon={Paperclip}>
              <ul className="divide-y divide-[#27384A] -my-3">
                {data.receipts.map((r) => {
                  const st = RECEIPT_STATUS[r.status]
                  return (
                    <li key={r.id} className="py-3 flex items-start gap-3">
                      <st.Icon size={15} className={cn('mt-0.5 flex-shrink-0', st.cls.split(' ').pop())} />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm text-[#F0EDE8]" style={MONO}>{fmtGtq(r.amount_gtq)}</p>
                          <span className={cn('text-[10px] px-2 py-0.5 rounded-full font-medium', st.cls)}>{st.label}</span>
                        </div>
                        <p className="text-[11px] text-[#8A95A5] mt-0.5">
                          {r.method_display} · {fmtDate(r.payment_date)}
                          {r.reference && <> · ref. {r.reference}</>}
                          {' · '}{r.invoice_number ? `Factura ${r.invoice_number}` : r.milestone_name ? `Hito: ${r.milestone_name}` : 'Abono a cuenta'}
                        </p>
                        {r.status === 'rejected' && r.review_notes && (
                          <p className="text-[11px] text-red-400 mt-1">Motivo: {r.review_notes}</p>
                        )}
                      </div>
                      {r.file_url && (
                        <a href={r.file_url} target="_blank" rel="noopener noreferrer"
                           className="p-1.5 rounded-lg text-[#8A95A5] hover:text-[#FF6B35] hover:bg-[#131D28]" title="Ver comprobante">
                          <ExternalLink size={13} />
                        </a>
                      )}
                    </li>
                  )
                })}
              </ul>
            </Section>
          )}
        </div>

        {/* ── Lateral: datos bancarios + historial ─────────────────────── */}
        <div className="space-y-6">
          <Section title="Datos para transferencia" Icon={Landmark}>
            {data.bank_info ? (
              <div className="-my-2">
                <CopyRow label="Banco" value={data.bank_info.bank_name} />
                <CopyRow label="Nombre de la cuenta" value={data.bank_info.account_name} />
                <CopyRow label="Número de cuenta" value={data.bank_info.account_number} />
                <CopyRow label="Tipo de cuenta" value={data.bank_info.account_type} />
                {data.bank_info.payment_instructions && (
                  <p className="text-xs text-[#8A95A5] whitespace-pre-line pt-3 mt-2 border-t border-[#27384A]">
                    {data.bank_info.payment_instructions}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#8A95A5]">Escríbenos por mensajes para recibir los datos de pago.</p>
            )}
            <button
              onClick={() => setPayModal(targets[0])}
              className="mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-[#FF6B35]/40 text-xs text-[#FF6B35] hover:bg-[#FF6B35]/10 transition-colors"
            >
              <Upload size={13} /> Ya pagué — subir comprobante
            </button>
          </Section>

          <Section title="Historial de pagos" Icon={Wallet}>
            {data.payments.length === 0 ? (
              <p className="text-xs text-[#8A95A5] text-center py-4">Aún no hay pagos registrados.</p>
            ) : (
              <ul className="space-y-3">
                {data.payments.map((p, i) => (
                  <li key={i} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[#F0EDE8] truncate">{p.label}</p>
                      <p className="text-[10px] text-[#8A95A5]">{fmtDate(p.date)}</p>
                    </div>
                    <p className="text-xs text-[#4A9E6B] flex-shrink-0" style={MONO}>{fmtGtq(p.amount)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <p className="flex items-start gap-2 text-[10px] text-[#8A95A5] px-1">
            <FileText size={11} className="mt-0.5 flex-shrink-0" />
            Montos en quetzales con IVA incluido en facturas. Actualizado al {fmtDate(data.as_of)}.
          </p>
        </div>
      </div>
    </div>
  )
}
