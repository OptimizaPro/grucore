'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Menu, Loader2, Save, Scale, Landmark, Building2, AlertCircle, CheckCircle2, FileSignature } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import ERPSidebar from '@/components/erp/ERPSidebar'
import ERPAvatar from '@/components/erp/ERPAvatar'
import ContractTemplateEditor from '@/components/erp/ContractTemplateEditor'
import { getMe, getCompanyLegal, updateCompanyLegal, type User, type CompanyLegal } from '@/lib/api'

const HEAD = { fontFamily: 'Montserrat, sans-serif' }
const inputCls = 'w-full px-3 py-2.5 rounded-lg bg-[#131D28] border border-[#27384A] text-sm text-[#F0EDE8] placeholder:text-[#8A95A5]/60 focus:outline-none focus:border-[#FF6B35]/50'
const labelCls = 'block text-xs text-[#8A95A5] mb-1.5'

type Tab = 'empresa' | 'contrato'

const EMPTY: CompanyLegal = {
  legal_name: '', tax_id: '', legal_address: '', legal_rep_name: '', legal_rep_title: '',
  bank_name: '', bank_account_type: '', bank_account_name: '', bank_account_number: '', payment_instructions: '',
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      {children}
      {error ? <p className="text-[11px] text-red-400 mt-1">{error}</p> : hint && <p className="text-[11px] text-[#8A95A5] mt-1">{hint}</p>}
    </div>
  )
}

function CompanyForm() {
  const [saved, setSaved] = useState<CompanyLegal | null>(null)
  const [f, setF] = useState<CompanyLegal>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getCompanyLegal().then((d) => { setSaved(d); setF({ ...EMPTY, ...d }) })
      .catch((e) => toast.error(e.message ?? 'No se pudieron cargar los datos'))
  }, [])

  if (!saved) return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>

  const set = (k: keyof CompanyLegal) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const dirty = (Object.keys(EMPTY) as (keyof CompanyLegal)[]).some((k) => (f[k] ?? '') !== (saved[k] ?? ''))
  const legalMissing = (['legal_name', 'tax_id', 'legal_address', 'legal_rep_name', 'legal_rep_title'] as const).filter((k) => !f[k]?.trim())

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true); setErrors({})
    try {
      const d = await updateCompanyLegal(f)
      setSaved(d); setF({ ...EMPTY, ...d })
      toast.success('Datos guardados')
    } catch (err: any) {
      const data = err?.data as Record<string, string[]> | undefined
      if (data && typeof data === 'object') setErrors(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)])))
      toast.error(err.message ?? 'No se pudo guardar')
    } finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} className="space-y-6 max-w-4xl">
      <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A]">
        <div className="px-5 py-4 border-b border-[#27384A] flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={HEAD}><Scale size={15} className="text-[#FF6B35]" /> Datos legales</h2>
            <p className="text-xs text-[#8A95A5] mt-0.5">Aparecen en los contratos de obra (cláusula de comparecientes y firmas).</p>
          </div>
          {legalMissing.length === 0
            ? <span className="flex items-center gap-1 text-[11px] text-[#4A9E6B] flex-shrink-0"><CheckCircle2 size={12} /> Completos</span>
            : <span className="flex items-center gap-1 text-[11px] text-amber-400 flex-shrink-0"><AlertCircle size={12} /> Faltan {legalMissing.length}</span>}
        </div>
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Razón social" error={errors.legal_name}><input className={inputCls} value={f.legal_name} onChange={set('legal_name')} placeholder="Grucore, Sociedad Anónima" maxLength={250} /></Field>
          <Field label="NIT" error={errors.tax_id} hint="Ej: 1234567-8"><input className={inputCls} value={f.tax_id} onChange={set('tax_id')} placeholder="1234567-8" maxLength={30} /></Field>
          <div className="md:col-span-2"><Field label="Domicilio fiscal" error={errors.legal_address}><input className={inputCls} value={f.legal_address} onChange={set('legal_address')} placeholder="5a. Avenida 10-20, Zona 14, Ciudad de Guatemala" maxLength={300} /></Field></div>
          <Field label="Representante legal" error={errors.legal_rep_name}><input className={inputCls} value={f.legal_rep_name} onChange={set('legal_rep_name')} placeholder="Nombre completo" maxLength={200} /></Field>
          <Field label="Cargo del representante" error={errors.legal_rep_title}><input className={inputCls} value={f.legal_rep_title} onChange={set('legal_rep_title')} placeholder="Gerente General y Representante Legal" maxLength={120} /></Field>
        </div>
      </section>

      <section className="rounded-xl bg-[#1F2D3A] border border-[#27384A]">
        <div className="px-5 py-4 border-b border-[#27384A]">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F0EDE8]" style={HEAD}><Landmark size={15} className="text-[#FF6B35]" /> Datos para pagos</h2>
          <p className="text-xs text-[#8A95A5] mt-0.5">Se muestran a tus clientes en el portal (Estado de cuenta → Datos para transferencia).</p>
        </div>
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Banco" error={errors.bank_name}><input className={inputCls} value={f.bank_name} onChange={set('bank_name')} placeholder="Banco Industrial" maxLength={120} /></Field>
          <Field label="Tipo de cuenta" error={errors.bank_account_type}><input className={inputCls} value={f.bank_account_type} onChange={set('bank_account_type')} placeholder="Monetaria en quetzales" maxLength={60} /></Field>
          <Field label="Nombre de la cuenta" error={errors.bank_account_name}><input className={inputCls} value={f.bank_account_name} onChange={set('bank_account_name')} placeholder="Grucore, S.A." maxLength={200} /></Field>
          <Field label="Número de cuenta" error={errors.bank_account_number}><input className={inputCls} value={f.bank_account_number} onChange={set('bank_account_number')} placeholder="000-000000-0" maxLength={60} /></Field>
          <div className="md:col-span-2">
            <Field label="Instrucciones de pago" error={errors.payment_instructions} hint="Ej: envía el comprobante desde el portal indicando el número de factura.">
              <textarea className={cn(inputCls, 'min-h-[80px]')} value={f.payment_instructions} onChange={set('payment_instructions')} />
            </Field>
          </div>
        </div>
      </section>

      <div className="flex items-center justify-end gap-3 sticky bottom-4">
        {dirty && <span className="text-xs text-amber-400">Cambios sin guardar</span>}
        <button type="submit" disabled={!dirty || saving}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#FF6B35] text-[#131D28] text-sm font-semibold disabled:opacity-40 shadow-lg">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Guardar
        </button>
      </div>
    </form>
  )
}

export default function ConfiguracionPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('empresa')

  const load = useCallback(async () => {
    try {
      const me = await getMe()
      if (me.role === 'client_portal') { router.push('/portal'); return }
      setUser(me)
    } catch { /* apiFetch redirige si la sesión expiró */ }
  }, [router])
  useEffect(() => {
    load()
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t === 'contrato') setTab('contrato')
  }, [load])

  const initials = user ? `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? ''}`.toUpperCase() || 'AD' : 'AD'
  const isAdmin = user?.role === 'admin'

  return (
    <div className="min-h-screen bg-[#131D28] flex">
      <ERPSidebar currentPage="configuracion" userName={user?.full_name} userInitials={initials}
                  userAvatarUrl={user?.avatar_url} open={sidebarOpen} onToggle={() => setSidebarOpen(!sidebarOpen)} />
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-[#1A2530] border-b border-[#27384A] flex items-center px-6 gap-4 flex-shrink-0">
          <button className="md:hidden text-[#8A95A5]" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
          <p className="flex-1 text-sm font-medium text-[#F0EDE8]" style={HEAD}>Configuración de empresa</p>
          <ERPAvatar avatarUrl={user?.avatar_url} initials={initials} size="md" />
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {!user ? (
            <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-[#FF6B35]" /></div>
          ) : !isAdmin ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <Building2 size={28} className="text-[#27384A]" />
              <p className="text-sm text-[#F0EDE8]">Solo un administrador puede gestionar la configuración de la empresa.</p>
            </div>
          ) : (
            <>
              <div className="flex gap-1 border-b border-[#27384A] mb-6">
                {([['empresa', 'Empresa', Building2], ['contrato', 'Plantilla de contrato', FileSignature]] as const).map(([id, label, Icon]) => (
                  <button key={id} onClick={() => setTab(id)}
                          className={cn('flex items-center gap-2 px-4 py-2.5 text-sm border-b-2 -mb-px transition-colors',
                            tab === id ? 'border-[#FF6B35] text-[#FF6B35]' : 'border-transparent text-[#8A95A5] hover:text-[#F0EDE8]')}>
                    <Icon size={14} /> {label}
                  </button>
                ))}
              </div>
              {tab === 'empresa' ? <CompanyForm /> : <ContractTemplateEditor />}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
