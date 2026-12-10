'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, AlertCircle, FileSignature, FileText, PenLine, CheckCircle2, ShieldAlert, Download } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { getContracts, signContract, type Contract } from '@/lib/api'

const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const MONO = { fontFamily: 'Space Mono, monospace' }
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fmtDT = (d: string | null) => {
  if (!d) return '—'
  const dt = new Date(d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}, ${dt.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' })}`
}
const inputCls = 'w-full px-3 py-2.5 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'

export default function ContractTab({ projectId, clientName, onChanged }: {
  projectId: number; clientName?: string; onChanged?: () => void
}) {
  const [contract, setContract] = useState<Contract | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [signer, setSigner] = useState(clientName ?? '')
  const [read, setRead] = useState(false)
  const [accept, setAccept] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await getContracts(projectId)
      setContract(r.results.find((c) => c.status === 'sent') ?? r.results.find((c) => c.status === 'signed') ?? null)
      setError('')
    } catch (e: any) { setError(e.message ?? 'No se pudo cargar el contrato') }
  }, [projectId])
  useEffect(() => { setContract(undefined); load() }, [load])

  if (error) return <div className="flex flex-col items-center gap-3 py-20 text-center"><AlertCircle size={28} className="text-red-400" /><p className="text-sm text-[#8A95A5]">{error}</p></div>
  if (contract === undefined) return <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-[#FF6B35]" /></div>

  if (contract === null) {
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-center max-w-md mx-auto">
        <FileSignature size={32} className="text-[#27384A]" />
        <p className="text-sm text-[#F0EDE8]">Aún no hay un contrato para firmar</p>
        <p className="text-xs text-[#8A95A5]">Cuando el equipo prepare tu contrato de obra te avisaremos por correo y podrás revisarlo y firmarlo aquí.</p>
      </div>
    )
  }

  const signed = contract.status === 'signed'

  const sign = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      setContract(await signContract(projectId, contract.id, signer.trim()))
      toast.success('¡Contrato firmado! Ya puedes descargar tu copia firmada.')
      onChanged?.()
    } catch (err: any) { toast.error(err.message ?? 'No se pudo firmar') }
    finally { setSaving(false) }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <section className={cn('rounded-xl border bg-[#1F2D3A]', signed ? 'border-[#4A9E6B]/40' : 'border-[#FF6B35]/40')}>
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3 border-b border-[#27384A]">
          <div className="flex-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={HEAD}>
              <FileSignature size={15} className="text-[#FF6B35]" /> Contrato de obra
            </h3>
            <p className="text-[11px] text-[#8A95A5] mt-0.5"><span style={MONO}>{contract.number}</span> · Monto {contract.amount}</p>
          </div>
          {contract.pdf_url && (
            <a href={contract.pdf_url} target="_blank" rel="noopener noreferrer"
               className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#3D5166] text-xs text-[#F0EDE8] hover:border-[#FF6B35]/50"
               onClick={() => setRead(true)}>
              {signed ? <Download size={13} /> : <FileText size={13} />} {signed ? 'Descargar contrato firmado' : 'Leer el contrato (PDF)'}
            </a>
          )}
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]">
              <p className="text-[10px] text-[#8A95A5]">Firmado por la constructora</p>
              <p className="text-sm text-[#F0EDE8]">{contract.company_signed_by_name ?? '—'}</p>
              <p className="text-[10px] text-[#8A95A5]">{fmtDT(contract.company_signed_at)}</p>
            </div>
            <div className="p-3 rounded-lg bg-[#131D28] border border-[#27384A]">
              <p className="text-[10px] text-[#8A95A5]">Tu firma</p>
              {signed ? (
                <>
                  <p className="text-sm text-[#F0EDE8] flex items-center gap-1.5"><CheckCircle2 size={13} className="text-[#4A9E6B]" /> {contract.client_signer_name}</p>
                  <p className="text-[10px] text-[#8A95A5]">{fmtDT(contract.client_signed_at)}</p>
                </>
              ) : <p className="text-sm text-[#FF6B35]">Pendiente</p>}
            </div>
          </div>

          {contract.requires_legalization && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
              <ShieldAlert size={15} className="text-amber-400 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-[#F0EDE8]">Además de la firma electrónica, este contrato se firmará de forma manuscrita y con firmas legalizadas ante notario. El equipo coordinará contigo la fecha.</p>
            </div>
          )}

          {!signed && (
            <form onSubmit={sign} className="space-y-3 max-w-lg pt-2">
              <div>
                <label className="block text-xs text-[#8A95A5] mb-1.5">Escribe tu nombre completo para firmar</label>
                <input className={inputCls} value={signer} onChange={(e) => setSigner(e.target.value)} required minLength={3} maxLength={200} />
              </div>
              <label className="flex items-start gap-2.5 text-xs text-[#8A95A5] cursor-pointer select-none">
                <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 accent-[#FF6B35]" />
                He leído el contrato completo y acepto sus términos, incluido el precio, la forma de pago y el plazo.
              </label>
              {!read && <p className="text-[11px] text-amber-400">Abre y lee el contrato antes de firmar.</p>}
              <button type="submit" disabled={!accept || !read || signer.trim().length < 3 || saving}
                      className="w-full py-3 rounded-lg bg-[#FF6B35] text-[#1A2530] text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <PenLine size={14} />} Firmar contrato
              </button>
              <p className="text-[10px] text-[#8A95A5]">Tu firma electrónica queda registrada con fecha, hora, dirección IP y la huella digital del documento.</p>
            </form>
          )}
        </div>
      </section>
    </div>
  )
}
