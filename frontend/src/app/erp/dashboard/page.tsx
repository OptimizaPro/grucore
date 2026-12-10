'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Menu, AlertCircle, Loader2, AlertTriangle, CheckCircle2, ChevronRight, FolderKanban,
  DollarSign, Receipt, Wallet, Percent, CalendarClock, HelpCircle, FileDiff, Flag,
  ClipboardX, MessageSquare, FileCheck2, HardHat, Clock, PackageX, Target, Flame,
  RefreshCw, TrendingUp, Palette, ShieldCheck,
} from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import ERPSidebar from '@/components/erp/ERPSidebar'
import ERPAvatar from '@/components/erp/ERPAvatar'
import {
  getMe, getDashboardSummary,
  type User, type DashboardSummary, type DashboardProjectHealth, type DashboardAttentionItem,
} from '@/lib/api'

// ─── Helpers ──────────────────────────────────────────────────────────────────

const MONO = { fontFamily: 'Space Mono, monospace' }
const HEAD = { fontFamily: 'Montserrat, sans-serif' }

function fmtGtq(val: number | null | undefined) {
  return `Q ${Number(val ?? 0).toLocaleString('es-GT', { maximumFractionDigits: 0 })}`
}

function fmtGtqShort(val: number) {
  if (Math.abs(val) >= 1_000_000) return `Q${(val / 1_000_000).toFixed(1)}M`
  if (Math.abs(val) >= 1_000) return `Q${(val / 1_000).toFixed(0)}k`
  return `Q${val.toFixed(0)}`
}

function fmtDate(d: string | null | undefined) {
  if (!d) return '—'
  return new Date(`${d}T00:00:00`).toLocaleDateString('es-GT', { day: '2-digit', month: 'short' })
}

function fmtPct(v: number | null | undefined) {
  return v === null || v === undefined ? '—' : `${v.toFixed(v % 1 === 0 ? 0 : 1)}%`
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

const HEALTH = {
  ok:       { label: 'En curso', dot: '#4A9E6B', cls: 'bg-[#4A9E6B]/15 text-[#4A9E6B]' },
  warning:  { label: 'Atención', dot: '#F59E0B', cls: 'bg-amber-500/15 text-amber-400' },
  critical: { label: 'En riesgo', dot: '#EF4444', cls: 'bg-red-500/15 text-red-400' },
} as const

// ─── Building blocks ─────────────────────────────────────────────────────────

function Card({ title, action, children, className }: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('p-5 rounded-xl bg-[#1F2D3A] border border-[#27384A] flex flex-col min-w-0', className)}>
      <div className="flex items-center justify-between mb-4 gap-2">
        <h2 className="text-xs font-semibold text-[#F0EDE8]" style={HEAD}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Kpi({ label, value, sub, Icon, color, tone }: {
  label: string
  value: string
  sub?: string
  Icon: React.ElementType
  color: string
  tone?: 'bad' | 'good'
}) {
  return (
    <div className="p-4 rounded-xl bg-[#1F2D3A] border border-[#27384A] min-w-0">
      <div className="flex items-start justify-between mb-3 gap-2">
        <p className="text-[10px] text-[#8A95A5] leading-tight">{label}</p>
        <Icon size={13} style={{ color }} className="flex-shrink-0" />
      </div>
      <p className="text-lg font-semibold truncate text-[#F0EDE8]" style={MONO}>{value}</p>
      {sub && (
        <p className={cn(
          'text-[10px] mt-1 truncate',
          tone === 'bad' ? 'text-red-400' : tone === 'good' ? 'text-[#4A9E6B]' : 'text-[#8A95A5]',
        )}>
          {sub}
        </p>
      )}
    </div>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-[#8A95A5] text-center py-8">{children}</p>
}

function MiniBar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-1.5 rounded-full bg-[#27384A] overflow-hidden">
      <div className="h-full rounded-full" style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, background: color }} />
    </div>
  )
}

// ─── Project health table ────────────────────────────────────────────────────

function ProjectHealthRow({ p, financial }: { p: DashboardProjectHealth; financial: boolean }) {
  const h = HEALTH[p.health]
  const costPct = p.cost_used_pct ?? null
  const costColor = costPct === null ? '#8A95A5' : costPct > 100 ? '#EF4444' : costPct > p.progress_pct + 15 ? '#F59E0B' : '#4A9E6B'

  return (
    <Link
      href={`/erp/proyectos/${p.id}`}
      className="grid grid-cols-12 gap-3 items-center px-3 py-3 rounded-lg hover:bg-[#131D28]/60 transition-colors group"
    >
      <div className="col-span-12 sm:col-span-4 min-w-0">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: h.dot }} />
          <p className="text-xs font-medium text-[#F0EDE8] truncate group-hover:text-[#FF6B35] transition-colors">{p.name}</p>
        </div>
        <p className="text-[10px] text-[#8A95A5] truncate pl-4">{p.client_name}</p>
        {p.reasons.length > 0 && (
          <p className="text-[10px] pl-4 mt-0.5 truncate" style={{ color: h.dot }} title={p.reasons.join(' · ')}>
            {p.reasons[0]}{p.reasons.length > 1 ? ` (+${p.reasons.length - 1})` : ''}
          </p>
        )}
      </div>

      <div className="col-span-6 sm:col-span-3">
        <div className="flex justify-between text-[10px] mb-1">
          <span className="text-[#8A95A5]">Avance</span>
          <span className="text-[#F0EDE8]" style={MONO}>{p.progress_pct}%</span>
        </div>
        <MiniBar pct={p.progress_pct} color="#FF6B35" />
      </div>

      {financial ? (
        <div className="col-span-6 sm:col-span-3">
          <div className="flex justify-between text-[10px] mb-1">
            <span className="text-[#8A95A5]">Costo / ppto.</span>
            <span style={{ ...MONO, color: costColor }}>{fmtPct(costPct)}</span>
          </div>
          <MiniBar pct={costPct ?? 0} color={costColor} />
        </div>
      ) : (
        <div className="col-span-6 sm:col-span-3" />
      )}

      <div className="col-span-12 sm:col-span-2 flex sm:flex-col sm:items-end justify-between gap-1">
        <span className={cn('inline-flex text-[10px] px-2 py-0.5 rounded-full font-medium', h.cls)}>{h.label}</span>
        <span className="text-[10px] text-[#8A95A5]" style={MONO}>
          {p.days_left === null ? 'Sin fecha' : p.days_left < 0 ? `${-p.days_left}d tarde` : `${p.days_left}d`}
        </span>
      </div>
    </Link>
  )
}

// ─── Attention list ──────────────────────────────────────────────────────────

const ATTENTION_ICON: Record<DashboardAttentionItem['kind'], React.ElementType> = {
  rfi: HelpCircle,
  change_order: FileDiff,
  milestone: Flag,
  punch: ClipboardX,
  receipt: Wallet,
  selection: Palette,
  warranty: ShieldCheck,
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function ERPDashboard() {
  const router = useRouter()
  const [user, setUser]               = useState<User | null>(null)
  const [data, setData]               = useState<DashboardSummary | null>(null)
  const [loading, setLoading]         = useState(true)
  const [refreshing, setRefreshing]   = useState(false)
  const [error, setError]             = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const fetchData = useCallback(async () => {
    try {
      const me = await getMe()
      if (me.role === 'client_portal') {
        router.push('/portal')
        return
      }
      setUser(me)
      setData(await getDashboardSummary())
      setError('')
    } catch (e: any) {
      if (e.message === 'Sesión expirada') return
      setError(e.message ?? 'Error al cargar el dashboard')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [router])

  useEffect(() => { fetchData() }, [fetchData])

  // Redirigido desde una sección no disponible para el rol (middleware)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.has('denied')) {
      toast.error('Tu rol no tiene acceso a esa sección.')
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  const initials = user
    ? `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? ''}`.toUpperCase() || 'ST'
    : 'ST'

  if (loading) {
    return (
      <div className="min-h-screen bg-[#131D28] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 size={32} className="animate-spin text-[#FF6B35]" />
          <p className="text-sm text-[#8A95A5]">Cargando dashboard…</p>
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#131D28] flex items-center justify-center">
        <div className="text-center space-y-4">
          <AlertCircle size={32} className="text-red-400 mx-auto" />
          <p className="text-sm text-[#8A95A5]">{error || 'Sin datos'}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-[#FF6B35] text-[#131D28] text-sm font-semibold rounded-lg"
          >
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  const fin      = data.can_view_financials
  const k        = data.kpis
  const cf       = data.cash_flow
  const com      = data.commercial
  const att      = data.attention.counts
  const ops      = data.operations
  const health   = data.projects_health
  const atRisk   = health.filter((p) => p.health !== 'ok').length
  const pendingTotal =
    att.rfis_open + att.change_orders_pending + att.milestones_pending +
    att.punch_overdue + att.submittals_pending + (att.expenses_pending ?? 0) + (att.receipts_pending ?? 0)

  const trend = (cf?.monthly_trend ?? []).map((m) => ({
    ...m,
    label: MONTHS[Number(m.month.slice(5, 7)) - 1],
  }))

  const attentionChips = [
    { label: 'RFIs abiertos',         value: att.rfis_open,             warn: att.rfis_overdue,  Icon: HelpCircle },
    { label: 'Órdenes de cambio',     value: att.change_orders_pending, warn: 0,                 Icon: FileDiff },
    { label: 'Hitos por aprobar',     value: att.milestones_pending,    warn: 0,                 Icon: Flag },
    { label: 'Punch vencidos',        value: att.punch_overdue,         warn: att.punch_overdue, Icon: ClipboardX },
    { label: 'Submittals',            value: att.submittals_pending,    warn: 0,                 Icon: FileCheck2 },
    { label: 'Acabados por confirmar', value: att.selections_to_confirm ?? 0, warn: att.selections_overdue ?? 0, Icon: Palette },
    { label: 'Garantías abiertas',     value: att.warranty_open ?? 0,         warn: 0,                          Icon: ShieldCheck },
    { label: 'Mensajes sin leer',     value: att.unread_messages,       warn: 0,                 Icon: MessageSquare, href: '/erp/mensajes' },
    ...(att.expenses_pending !== undefined
      ? [{ label: 'Gastos por aprobar', value: att.expenses_pending, warn: 0, Icon: Receipt, href: '/erp/finanzas' }]
      : []),
    ...(att.receipts_pending !== undefined
      ? [{ label: 'Pagos por verificar', value: att.receipts_pending, warn: 0, Icon: Wallet }]
      : []),
  ]

  const agingRows = cf ? [
    { label: 'Al día',     value: cf.ar_aging.current, color: '#4A9E6B' },
    { label: '1–30 días',  value: cf.ar_aging['1_30'], color: '#F59E0B' },
    { label: '31–60 días', value: cf.ar_aging['31_60'], color: '#FB923C' },
    { label: '61–90 días', value: cf.ar_aging['61_90'], color: '#EF4444' },
    { label: '+90 días',   value: cf.ar_aging.over_90, color: '#B91C1C' },
  ] : []
  const agingMax = Math.max(...agingRows.map((r) => r.value), 1)
  const hoursMax = Math.max(...ops.hours_by_project.map((r) => r.hours), 1)

  return (
    <div className="min-h-screen bg-[#131D28] flex">
      <ERPSidebar
        currentPage="dashboard"
        userName={user?.full_name}
        userInitials={initials}
        userAvatarUrl={user?.avatar_url}
        open={sidebarOpen}
        onToggle={() => setSidebarOpen(!sidebarOpen)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar */}
        <header className="h-16 bg-[#1A2530] border-b border-[#27384A] flex items-center px-6 gap-4 flex-shrink-0">
          <button className="md:hidden text-[#8A95A5]" onClick={() => setSidebarOpen(true)}>
            <Menu size={20} />
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-[#F0EDE8]" style={HEAD}>Dashboard</p>
            <p className="text-[10px] text-[#8A95A5] hidden sm:block">
              {new Date().toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
          <button
            onClick={() => { setRefreshing(true); fetchData() }}
            className="text-[#8A95A5] hover:text-[#F0EDE8] transition-colors"
            title="Actualizar"
          >
            <RefreshCw size={15} className={cn(refreshing && 'animate-spin')} />
          </button>
          <Link
            href="/erp/proyectos"
            className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#3D5166] text-xs text-[#8A95A5] hover:border-[#FF6B35]/40 hover:text-[#FF6B35] transition-colors"
          >
            <FolderKanban size={13} />
            Ver proyectos
          </Link>
          <div className="flex items-center gap-2.5">
            <ERPAvatar avatarUrl={user?.avatar_url} initials={initials} size="md" />
            <span className="hidden sm:block text-xs text-[#8A95A5]">{user?.full_name ?? 'Staff'}</span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* ── KPIs ─────────────────────────────────────────────────────── */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
            <Kpi
              label="Proyectos activos"
              value={String(health.length)}
              sub={atRisk ? `${atRisk} requieren atención` : 'Todos en curso'}
              tone={atRisk ? 'bad' : 'good'}
              Icon={FolderKanban}
              color="#FF6B35"
            />
            {fin && k ? (
              <>
                <Kpi label="Valor contratado (activos)" value={fmtGtq(k.contract_value_active)} Icon={DollarSign} color="#6B8CFF" />
                <Kpi
                  label="Facturado"
                  value={fmtGtq(k.invoiced_total)}
                  sub={`Cobrado ${fmtPct(k.collection_rate_pct)}`}
                  Icon={Receipt}
                  color="#F0EDE8"
                />
                <Kpi
                  label="Por cobrar"
                  value={fmtGtq(k.ar_outstanding)}
                  sub={k.ar_overdue > 0 ? `${fmtGtq(k.ar_overdue)} vencido` : 'Nada vencido'}
                  tone={k.ar_overdue > 0 ? 'bad' : 'good'}
                  Icon={Wallet}
                  color="#F59E0B"
                />
                <Kpi
                  label="Margen bruto promedio"
                  value={fmtPct(k.avg_gross_margin_pct)}
                  sub="Proyectos activos con facturación"
                  Icon={Percent}
                  color="#4A9E6B"
                />
                <Kpi
                  label="Hitos de cobro (30 días)"
                  value={fmtGtq(cf?.milestones_buckets.d30)}
                  sub={cf && cf.milestones_buckets.overdue > 0 ? `${fmtGtq(cf.milestones_buckets.overdue)} atrasado` : undefined}
                  tone={cf && cf.milestones_buckets.overdue > 0 ? 'bad' : undefined}
                  Icon={CalendarClock}
                  color="#FF6B35"
                />
              </>
            ) : (
              <>
                <Kpi label="Pendientes" value={String(pendingTotal)} Icon={AlertTriangle} color="#F59E0B" />
                <Kpi label="Horas esta semana" value={ops.hours_week.toLocaleString('es-GT')} Icon={Clock} color="#6B8CFF" />
                <Kpi label="Trabajadores esta semana" value={String(ops.workers_week)} Icon={HardHat} color="#4A9E6B" />
                <Kpi label="Mensajes sin leer" value={String(att.unread_messages)} Icon={MessageSquare} color="#F0EDE8" />
                <Kpi label="Stock bajo" value={String(ops.low_stock_count)} Icon={PackageX} color="#EF4444" />
              </>
            )}
          </div>

          {/* ── Salud + Atención ─────────────────────────────────────────── */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card
              title="Salud de proyectos activos"
              className="xl:col-span-2"
              action={
                <div className="flex items-center gap-3 text-[10px] text-[#8A95A5]">
                  {(['critical', 'warning', 'ok'] as const).map((lvl) => (
                    <span key={lvl} className="flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: HEALTH[lvl].dot }} />
                      {health.filter((p) => p.health === lvl).length}
                    </span>
                  ))}
                </div>
              }
            >
              {health.length === 0 ? (
                <Empty>No hay proyectos activos.</Empty>
              ) : (
                <div className="-mx-3 divide-y divide-[#27384A]/60 max-h-[420px] overflow-y-auto">
                  {health.map((p) => <ProjectHealthRow key={p.id} p={p} financial={fin} />)}
                </div>
              )}
            </Card>

            <Card title="Requiere atención">
              <div className="grid grid-cols-2 gap-2 mb-4">
                {attentionChips.map(({ label, value, warn, Icon, href }) => {
                  const inner = (
                    <div className={cn(
                      'p-2.5 rounded-lg border flex items-center gap-2.5 h-full',
                      value > 0 ? 'bg-[#131D28] border-[#27384A]' : 'bg-transparent border-[#27384A]/50',
                    )}>
                      <Icon size={13} className={warn > 0 ? 'text-red-400' : value > 0 ? 'text-[#F59E0B]' : 'text-[#8A95A5]'} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F0EDE8] leading-none" style={MONO}>{value}</p>
                        <p className="text-[10px] text-[#8A95A5] truncate mt-0.5">{label}</p>
                      </div>
                    </div>
                  )
                  return href
                    ? <Link key={label} href={href} className="hover:opacity-80 transition-opacity">{inner}</Link>
                    : <div key={label}>{inner}</div>
                })}
              </div>

              {data.attention.items.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-6">
                  <CheckCircle2 size={22} className="text-[#4A9E6B]" />
                  <p className="text-xs text-[#8A95A5]">Nada urgente por ahora.</p>
                </div>
              ) : (
                <ul className="space-y-1 max-h-[260px] overflow-y-auto -mx-2">
                  {data.attention.items.map((it, i) => {
                    const Icon = ATTENTION_ICON[it.kind]
                    return (
                      <li key={i}>
                        <Link
                          href={`/erp/proyectos/${it.project_id}`}
                          className="flex items-start gap-2.5 px-2 py-2 rounded-lg hover:bg-[#131D28]/60 transition-colors"
                        >
                          <Icon size={13} className={cn('mt-0.5 flex-shrink-0', it.overdue ? 'text-red-400' : 'text-[#F59E0B]')} />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-[#F0EDE8] truncate">{it.title}</p>
                            <p className="text-[10px] text-[#8A95A5] truncate">
                              {it.project_name}
                              {it.date && <> · <span className={it.overdue ? 'text-red-400' : ''}>{it.overdue ? 'venció ' : ''}{fmtDate(it.date)}</span></>}
                            </p>
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* ── Flujo de caja ────────────────────────────────────────────── */}
          {fin && cf && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <Card title="Facturado vs cobrado (6 meses)">
                {trend.every((m) => m.invoiced === 0 && m.collected === 0) ? (
                  <Empty>Sin facturación en los últimos 6 meses.</Empty>
                ) : (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={trend} margin={{ left: -8, right: 4, top: 4, bottom: 0 }} barGap={2}>
                      <XAxis dataKey="label" tick={{ fill: '#8A95A5', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis
                        tick={{ fill: '#8A95A5', fontSize: 9, ...MONO }}
                        tickFormatter={(v) => fmtGtqShort(Number(v))}
                        axisLine={false}
                        tickLine={false}
                        width={52}
                      />
                      <Tooltip
                        contentStyle={{ background: '#131D28', border: '1px solid #27384A', borderRadius: 8, fontSize: 11 }}
                        labelStyle={{ color: '#F0EDE8' }}
                        formatter={(v, name) => [fmtGtq(Number(v)), name === 'invoiced' ? 'Facturado' : 'Cobrado']}
                        cursor={{ fill: 'rgba(255,107,53,0.05)' }}
                      />
                      <Legend
                        iconType="circle"
                        iconSize={6}
                        wrapperStyle={{ fontSize: 10, color: '#8A95A5' }}
                        formatter={(v) => (v === 'invoiced' ? 'Facturado' : 'Cobrado')}
                      />
                      <Bar dataKey="invoiced" fill="#FF6B35" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="collected" fill="#4A9E6B" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </Card>

              <Card
                title="Próximos hitos de cobro"
                action={
                  <div className="flex gap-3 text-[10px] text-[#8A95A5]" style={MONO}>
                    <span title="31–60 días">60d {fmtGtqShort(cf.milestones_buckets.d60)}</span>
                    <span title="61–90 días">90d {fmtGtqShort(cf.milestones_buckets.d90)}</span>
                  </div>
                }
              >
                {cf.upcoming_milestones.length === 0 ? (
                  <Empty>Sin hitos con fecha en los próximos 90 días.</Empty>
                ) : (
                  <ul className="space-y-1 -mx-2">
                    {cf.upcoming_milestones.map((m) => (
                      <li key={m.id}>
                        <Link
                          href={`/erp/proyectos/${m.project_id}`}
                          className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-[#131D28]/60 transition-colors"
                        >
                          <div className="w-11 flex-shrink-0 text-center">
                            <p className={cn('text-[10px]', m.days < 0 ? 'text-red-400' : 'text-[#8A95A5]')} style={MONO}>
                              {m.days < 0 ? `-${-m.days}d` : m.days === 0 ? 'hoy' : `${m.days}d`}
                            </p>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-[#F0EDE8] truncate">{m.name}</p>
                            <p className="text-[10px] text-[#8A95A5] truncate">{m.project_name}</p>
                          </div>
                          <p className="text-xs text-[#F0EDE8] flex-shrink-0" style={MONO}>{fmtGtq(m.amount)}</p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card
                title="Antigüedad de cuentas por cobrar"
                action={<span className="text-[10px] text-[#8A95A5]" style={MONO}>{fmtGtq(cf.ar_aging.total)}</span>}
              >
                {cf.ar_aging.total === 0 ? (
                  <Empty>No hay facturas pendientes de cobro.</Empty>
                ) : (
                  <div className="space-y-3">
                    {agingRows.map((r) => (
                      <div key={r.label}>
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-[#8A95A5]">{r.label}</span>
                          <span className="text-[#F0EDE8]" style={MONO}>{fmtGtq(r.value)}</span>
                        </div>
                        <MiniBar pct={(r.value / agingMax) * 100} color={r.color} />
                      </div>
                    ))}
                    <Link
                      href="/erp/finanzas"
                      className="flex items-center gap-1 text-[10px] text-[#8A95A5] hover:text-[#FF6B35] transition-colors pt-1"
                    >
                      Ver finanzas <ChevronRight size={10} />
                    </Link>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* ── Operación + Comercial ────────────────────────────────────── */}
          <div className={cn('grid grid-cols-1 gap-4', fin && com ? 'xl:grid-cols-3' : 'xl:grid-cols-2')}>
            <Card
              title="Mano de obra esta semana"
              action={<span className="text-[10px] text-[#8A95A5]">desde {fmtDate(ops.week_start)}</span>}
            >
              <div className="grid grid-cols-3 gap-2 mb-4">
                {[
                  { label: 'Horas',        value: ops.hours_week.toLocaleString('es-GT') },
                  { label: 'Horas extra',  value: ops.overtime_week.toLocaleString('es-GT') },
                  { label: 'Trabajadores', value: String(ops.workers_week) },
                ].map((s) => (
                  <div key={s.label} className="p-2.5 rounded-lg bg-[#131D28] border border-[#27384A]">
                    <p className="text-sm font-semibold text-[#F0EDE8]" style={MONO}>{s.value}</p>
                    <p className="text-[10px] text-[#8A95A5]">{s.label}</p>
                  </div>
                ))}
              </div>
              {ops.hours_by_project.length === 0 ? (
                <Empty>Sin registros de trabajo esta semana.</Empty>
              ) : (
                <div className="space-y-2.5">
                  {ops.hours_by_project.map((r) => (
                    <div key={r.project_id}>
                      <div className="flex justify-between text-[10px] mb-1">
                        <span className="text-[#8A95A5] truncate pr-2">{r.project_name}</span>
                        <span className="text-[#F0EDE8]" style={MONO}>{r.hours}h</span>
                      </div>
                      <MiniBar pct={(r.hours / hoursMax) * 100} color="#6B8CFF" />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title="Inventario con stock bajo"
              action={
                <Link href="/erp/inventory" className="flex items-center gap-1 text-[10px] text-[#8A95A5] hover:text-[#FF6B35] transition-colors">
                  Inventario <ChevronRight size={10} />
                </Link>
              }
            >
              {ops.low_stock_count === 0 ? (
                <div className="flex flex-col items-center gap-2 py-6">
                  <CheckCircle2 size={22} className="text-[#4A9E6B]" />
                  <p className="text-xs text-[#8A95A5]">Todo el inventario está sobre el mínimo.</p>
                </div>
              ) : (
                <>
                  <ul className="space-y-1 -mx-2">
                    {ops.low_stock_items.map((p) => (
                      <li key={p.id} className="flex items-center gap-3 px-2 py-2">
                        <PackageX size={13} className={p.stock <= 0 ? 'text-red-400' : 'text-[#F59E0B]'} />
                        <p className="text-xs text-[#F0EDE8] truncate flex-1">{p.name}</p>
                        <p className="text-[10px] text-[#8A95A5] flex-shrink-0" style={MONO}>
                          <span className={p.stock <= 0 ? 'text-red-400' : 'text-[#F59E0B]'}>{p.stock}</span> / {p.min} {p.unit}
                        </p>
                      </li>
                    ))}
                  </ul>
                  {ops.low_stock_count > ops.low_stock_items.length && (
                    <p className="text-[10px] text-[#8A95A5] mt-2">
                      y {ops.low_stock_count - ops.low_stock_items.length} productos más
                    </p>
                  )}
                </>
              )}
            </Card>

            {fin && com && (
              <Card
                title="Comercial"
                action={
                  <Link href="/erp/crm" className="flex items-center gap-1 text-[10px] text-[#8A95A5] hover:text-[#FF6B35] transition-colors">
                    CRM <ChevronRight size={10} />
                  </Link>
                }
              >
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'Leads activos',       value: String(com.leads_active),       Icon: Target,     color: '#6B8CFF' },
                    { label: 'Leads calientes',     value: String(com.leads_hot),          Icon: Flame,      color: '#FF6B35' },
                    { label: 'Valor del pipeline',  value: fmtGtqShort(com.pipeline_value), Icon: TrendingUp, color: '#4A9E6B' },
                    { label: 'Tasa de cierre (90d)', value: fmtPct(com.win_rate_pct),       Icon: Percent,    color: '#F0EDE8' },
                  ].map(({ label, value, Icon, color }) => (
                    <div key={label} className="p-2.5 rounded-lg bg-[#131D28] border border-[#27384A]">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-sm font-semibold text-[#F0EDE8]" style={MONO}>{value}</p>
                        <Icon size={12} style={{ color }} />
                      </div>
                      <p className="text-[10px] text-[#8A95A5]">{label}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 pt-4 border-t border-[#27384A] space-y-2 text-[10px]">
                  <div className="flex justify-between">
                    <span className="text-[#8A95A5]">Cotizaciones enviadas sin respuesta</span>
                    <span className="text-[#F0EDE8]" style={MONO}>{com.quotes_sent_open}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#8A95A5]">Cotizaciones aprobadas (90d)</span>
                    <span className="text-[#4A9E6B]" style={MONO}>{com.quotes_approved_90d}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#8A95A5]">Cotizaciones rechazadas (90d)</span>
                    <span className="text-red-400" style={MONO}>{com.quotes_rejected_90d}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#8A95A5]">Leads ganados / perdidos (90d)</span>
                    <span className="text-[#F0EDE8]" style={MONO}>{com.leads_won_90d} / {com.leads_lost_90d}</span>
                  </div>
                </div>
              </Card>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
