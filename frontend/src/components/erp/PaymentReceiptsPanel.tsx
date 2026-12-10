'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Wallet, ExternalLink, Check, X, Clock, CheckCircle2, XCircle, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { getPaymentReceipts, reviewPaymentReceipt, type PaymentReceipt } from '@/lib/api'

const MONO = { fontFamily: 'Space Mono, monospace' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmtGtq(v: string | number) {
  return `Q ${Number(v).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
function fmtDate(d: string | null) {
  if (!d) return '—'
  const dt = new Date(d.length === 10 ? `${d}T00:00:00` : d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}

const STATUS = {
  pending:   { label: 'Por verificar', cls: 'bg-amber-500/15 text-amber-400',  Icon: Clock },
  confirmed: { label: 'Confirmado',    cls: 'bg-[#4A9E6B]/15 text-[#4A9E6B]', Icon: CheckCircle2 },
  rejected:  { label: 'Rechazado',     cls: 'bg-red-500/15 text-red-400',     Icon: XCircle },
} as const

function ReceiptRow({ r, projectId, canReview, onChange }: {
  r: PaymentReceipt; projectId: number; canReview: boolean; onChange: (r: PaymentReceipt) => void
}) {
  const [mode, setMode]   = useState<'idle' | 'reject'>('idle')
  const [notes, setNotes] = useState('')
  const [apply, setApply] = useState(true)
  const [busy, setBusy]   = useState(false)
  const st = STATUS[r.status]
  const target = r.invoice_number ? `Factura ${r.invoice_number}` : r.milestone_name ? `Hito: ${r.milestone_name}` : 'Abono a cuenta'

  const act = async (action: 'confirm' | 'reject') => {
    if (action === 'reject' && !notes.trim()) { toast.error('Escribe el motivo para el cliente'); return }
    setBusy(true)
    try {
      const updated = await reviewPaymentReceipt(projectId, r.id, action, notes.trim(), apply)
      onChange(updated)
      toast.success(action === 'confirm'
        ? `Pago confirmado${updated.applied?.length ? ` · ${updated.applied.join(' · ')}` : ''}`
        : 'Comprobante rechazado. Avisamos al cliente.')
      setMode('idle')
    } catch (e: any) {
      toast.error(e.message ?? 'No se pudo revisar el comprobante')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={cn('p-4 rounded-lg border', r.status === 'pending' ? 'border-amber-500/30 bg-amber-500/5' : 'border-[#27384A] bg-[#131D28]/40')}>
      <div className="flex flex-col sm:flex-row sm:items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-[#F0EDE8]" style={MONO}>{fmtGtq(r.amount_gtq)}</p>
            <span className={cn('inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-medium', st.cls)}>
              <st.Icon size={10} />{st.label}
            </span>
            <span className="text-[11px] text-[#8A95A5]">{target}</span>
          </div>
          <p className="text-[11px] text-[#8A95A5] mt-1">
            {r.method_display} · pagado {fmtDate(r.payment_date)}
            {r.reference && <> · ref. <span style={MONO}>{r.reference}</span></>}
            {r.submitted_by_name && <> · enviado por {r.submitted_by_name}</>}
          </p>
          {r.notes && <p className="text-xs text-[#F0EDE8]/80 mt-1.5 italic">“{r.notes}”</p>}
          {r.status !== 'pending' && (
            <p className="text-[11px] text-[#8A95A5] mt-1.5">
              Revisado por {r.reviewed_by_name ?? '—'} el {fmtDate(r.reviewed_at)}
              {r.review_notes && <> · {r.review_notes}</>}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {r.file_url && (
            <a href={r.file_url} target="_blank" rel="noopener noreferrer"
               className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#3D5166] text-[11px] text-[#8A95A5] hover:text-[#FF6B35] hover:border-[#FF6B35]/40 transition-colors">
              <ExternalLink size={11} /> Comprobante
            </a>
          )}
          {canReview && r.status === 'pending' && mode === 'idle' && (
            <>
              <button disabled={busy} onClick={() => act('confirm')}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#4A9E6B] text-[#131D28] text-[11px] font-semibold hover:bg-[#5BB37C] disabled:opacity-50">
                {busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} Confirmar
              </button>
              <button disabled={busy} onClick={() => setMode('reject')}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/40 text-red-400 text-[11px] hover:bg-red-500/10">
                <X size={11} /> Rechazar
              </button>
            </>
          )}
        </div>
      </div>

      {canReview && r.status === 'pending' && mode === 'idle' && (r.invoice || r.milestone) && (
        <label className="mt-3 flex items-center gap-2 text-[11px] text-[#8A95A5] cursor-pointer select-none">
          <input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} className="accent-[#FF6B35]" />
          Al confirmar, marcar {r.invoice_number ? 'la factura' : 'el hito (si ya está aprobado)'} como pagado
        </label>
      )}

      {mode === 'reject' && (
        <div className="mt-3 space-y-2">
          <textarea
            autoFocus
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Motivo del rechazo (lo verá el cliente). Ej: el monto no coincide con el depósito recibido."
            className="w-full min-h-[64px] px-3 py-2 rounded-lg bg-[#131D28] border border-[#27384A] text-xs text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-red-400/50"
          />
          <div className="flex gap-2 justify-end">
            <button onClick={() => setMode('idle')} className="px-3 py-1.5 text-[11px] text-[#8A95A5] hover:text-[#F0EDE8]">Cancelar</button>
            <button disabled={busy} onClick={() => act('reject')}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500 text-white text-[11px] font-semibold disabled:opacity-50">
              {busy && <Loader2 size={11} className="animate-spin" />} Rechazar y avisar
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

export default function PaymentReceiptsPanel({ projectId, canReview }: { projectId: number; canReview: boolean }) {
  const [items, setItems]       = useState<PaymentReceipt[]>([])
  const [loading, setLoading]   = useState(true)
  const [showDone, setShowDone] = useState(false)

  const load = useCallback(async () => {
    try { setItems(await getPaymentReceipts(projectId)) }
    catch { setItems([]) }
    finally { setLoading(false) }
  }, [projectId])

  useEffect(() => { load() }, [load])

  const pending = items.filter((r) => r.status === 'pending')
  const done    = items.filter((r) => r.status !== 'pending')
  const replace = (u: PaymentReceipt) => setItems((xs) => xs.map((x) => (x.id === u.id ? u : x)))

  if (loading) return null
  if (items.length === 0) return null

  return (
    <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A] p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={{ fontFamily: 'Montserrat, sans-serif' }}>
          <Wallet size={15} className="text-[#FF6B35]" />
          Comprobantes de pago del cliente
          {pending.length > 0 && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-medium">{pending.length} por verificar</span>
          )}
        </h3>
      </div>

      {pending.length > 0 ? (
        <ul className="space-y-3">
          {pending.map((r) => <ReceiptRow key={r.id} r={r} projectId={projectId} canReview={canReview} onChange={replace} />)}
        </ul>
      ) : (
        <p className="text-xs text-[#8A95A5]">No hay comprobantes pendientes de verificar.</p>
      )}

      {done.length > 0 && (
        <>
          <button onClick={() => setShowDone(!showDone)}
                  className="mt-4 flex items-center gap-1 text-[11px] text-[#8A95A5] hover:text-[#F0EDE8]">
            <ChevronDown size={12} className={cn('transition-transform', showDone && 'rotate-180')} />
            Historial ({done.length})
          </button>
          {showDone && (
            <ul className="space-y-3 mt-3">
              {done.map((r) => <ReceiptRow key={r.id} r={r} projectId={projectId} canReview={canReview} onChange={replace} />)}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
