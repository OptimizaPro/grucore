'use client'

import Image from 'next/image'
import { LayoutDashboard, FolderKanban, Users, Package, Truck, FolderOpen, ClipboardList, BarChart2, Images, Settings, LogOut, X, CheckSquare, HardHat, UserSearch, Building2, ChevronDown, BookOpen, ShoppingCart, TrendingUp, Wrench, Landmark, GitBranch, Sparkles, ChevronLeft, ChevronRight, CalendarDays, CalendarClock, MessageSquare } from 'lucide-react'
import { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { logoutERP, getMessageInbox, type User as UserType } from '@/lib/api'
import { getCompanySettings } from '@/lib/company-settings'
import { canAccessPage, getRoleFromCookie } from '@/lib/erp-access'
import ERPAvatar from './ERPAvatar'
import ERPSettingsModal from './ERPSettingsModal'

type ERPPage = 'dashboard' | 'proyectos' | 'configuracion' | 'clients' | 'team' | 'inventory' | 'suppliers' | 'documentos' | 'bitacora' | 'presupuesto' | 'galeria' | 'tareas' | 'trabajadores' | 'crm' | 'crm_config' | 'compras' | 'finanzas' | 'activos' | 'subcontratistas' | 'tesoreria' | 'design_studio' | 'calendario' | 'agendamiento' | 'mensajes'

interface Props {
  currentPage: ERPPage
  userName?: string
  userInitials?: string
  userAvatarUrl?: string | null
  open: boolean
  onToggle: () => void
  onUserUpdate?: (user: UserType) => void
}

type NavItem =
  | { kind: 'link';  page: ERPPage; label: string; Icon: React.ElementType; href: string }
  | { kind: 'group'; id: string;    label: string; Icon: React.ElementType; pages: ERPPage[]; children: { page: ERPPage; label: string; href: string; Icon: React.ElementType }[] }

const NAV_ITEMS: NavItem[] = [
  { kind: 'link',  page: 'dashboard',   label: 'Dashboard',   Icon: LayoutDashboard, href: '/erp/dashboard' },
  { kind: 'link',  page: 'proyectos',   label: 'Proyectos',   Icon: FolderKanban,    href: '/erp/proyectos' },
  { kind: 'link',  page: 'clients',     label: 'Clientes',    Icon: Building2,       href: '/erp/clients' },
  { kind: 'link',  page: 'mensajes',    label: 'Mensajes',    Icon: MessageSquare,   href: '/erp/mensajes' },
  {
    kind: 'group', id: 'colaboradores', label: 'Colaboradores', Icon: Users,
    pages: ['team', 'trabajadores'],
    children: [
      { page: 'team',         label: 'Equipo',       href: '/erp/team',         Icon: Users },
      { page: 'trabajadores', label: 'Trabajadores', href: '/erp/trabajadores', Icon: HardHat },
    ],
  },
  {
    kind: 'group', id: 'recursos', label: 'Recursos', Icon: Package,
    pages: ['inventory', 'suppliers'],
    children: [
      { page: 'inventory', label: 'Inventario',  href: '/erp/inventory', Icon: Package },
      { page: 'suppliers', label: 'Proveedores', href: '/erp/suppliers', Icon: Truck   },
    ],
  },
  {
    kind: 'group', id: 'registro', label: 'Registro', Icon: FolderOpen,
    pages: ['documentos', 'bitacora', 'galeria'],
    children: [
      { page: 'documentos', label: 'Documentos', href: '/erp/documentos', Icon: FolderOpen },
      { page: 'bitacora',   label: 'Bitácora',   href: '/erp/bitacora',   Icon: BookOpen   },
      { page: 'galeria',    label: 'Galería',     href: '/erp/galeria',    Icon: Images     },
    ],
  },
  {
    kind: 'group', id: 'crm', label: 'CRM', Icon: UserSearch,
    pages: ['crm', 'crm_config'],
    children: [
      { page: 'crm',        label: 'Leads',     href: '/erp/crm',          Icon: Users      },
      { page: 'crm_config', label: 'Pipelines', href: '/erp/crm?config=1', Icon: GitBranch  },
    ],
  },
  {
    kind: 'group', id: 'operaciones', label: 'Operaciones', Icon: ClipboardList,
    pages: ['tareas', 'calendario', 'agendamiento'],
    children: [
      { page: 'tareas',       label: 'Tareas',        href: '/erp/tareas',        Icon: CheckSquare  },
      { page: 'calendario',   label: 'Calendario',    href: '/erp/calendario',    Icon: CalendarDays },
      { page: 'agendamiento', label: 'Agendamiento',  href: '/erp/agendamiento',  Icon: CalendarClock },
    ],
  },
  { kind: 'link',  page: 'design_studio', label: 'Estudio Visual', Icon: Sparkles, href: '/erp/design-studio' },
  { kind: 'link',  page: 'presupuesto', label: 'Presupuesto', Icon: BarChart2, href: '/erp/presupuesto' },
  {
    kind: 'group', id: 'financiero', label: 'Financiero', Icon: TrendingUp,
    pages: ['compras', 'finanzas', 'activos', 'subcontratistas', 'tesoreria'],
    children: [
      { page: 'compras',          label: 'Compras',          href: '/erp/compras',          Icon: ShoppingCart },
      { page: 'finanzas',         label: 'Finanzas / P&L',   href: '/erp/finanzas',         Icon: TrendingUp   },
      { page: 'activos',          label: 'Activos fijos',    href: '/erp/activos',          Icon: Wrench       },
      { page: 'subcontratistas',  label: 'Subcontratistas',  href: '/erp/subcontratistas',  Icon: HardHat      },
      { page: 'tesoreria',        label: 'Tesorería',        href: '/erp/tesoreria',        Icon: Landmark     },
    ],
  },
  { kind: 'link',  page: 'configuracion', label: 'Configuración de empresa', Icon: Building2, href: '/erp/configuracion' },
]

export default function ERPSidebar({ currentPage, userName, userInitials, userAvatarUrl, open, onToggle, onUserUpdate }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [unreadMessages, setUnreadMessages] = useState(0)
  const [role, setRole] = useState<string | null>(null)
  useEffect(() => { setRole(getRoleFromCookie()) }, [])

  // Solo las secciones que el rol puede usar (el backend aplica la misma matriz)
  const navItems = NAV_ITEMS
    .map((item) => item.kind === 'group'
      ? { ...item, children: item.children.filter((c) => canAccessPage(role, c.page)) }
      : item)
    .filter((item) => item.kind === 'group' ? item.children.length > 0 : canAccessPage(role, item.page))
  // Groups open by default if current page is inside them
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const item = NAV_ITEMS.find(i => i.kind === 'group' && (i as any).pages.includes(currentPage))
    return item ? { [( item as any).id]: true } : {}
  })

  useEffect(() => {
    getCompanySettings().then(s => setLogoUrl(s.logo_url))
    const stored = localStorage.getItem('erp_sidebar_collapsed')
    if (stored === '1') setCollapsed(true)
  }, [])

  // Contador de mensajes de clientes sin leer (polling 60s; la página de
  // mensajes emite 'erp:messages-read' para refrescarlo al instante)
  useEffect(() => {
    let alive = true
    const refresh = () => getMessageInbox()
      .then(r => { if (alive) setUnreadMessages(r.total_unread) })
      .catch(() => {})
    refresh()
    const id = setInterval(refresh, 60_000)
    window.addEventListener('erp:messages-read', refresh)
    return () => { alive = false; clearInterval(id); window.removeEventListener('erp:messages-read', refresh) }
  }, [])

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    localStorage.setItem('erp_sidebar_collapsed', next ? '1' : '0')
  }

  function toggleGroup(id: string) {
    setOpenGroups(prev => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <>
      {/* Mobile overlay */}
      {open && (
        <div className="fixed inset-0 z-30 bg-black/60 md:hidden" onClick={onToggle} />
      )}

      <aside className={cn(
        'fixed md:sticky top-0 left-0 h-screen bg-[#1A2530] border-r border-[#27384A] flex flex-col z-40 transition-all duration-300',
        open ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
        collapsed ? 'w-64 md:w-16' : 'w-64',
      )}>
        {/* Logo */}
        <div className={cn(
          'h-16 flex items-center border-b border-[#27384A] flex-shrink-0 transition-all duration-300',
          collapsed ? 'px-0 justify-center' : 'px-6',
        )}>
          {!collapsed && (
            <a href="/erp/dashboard">
              <Image
                src={logoUrl ?? '/Grucore-white.png'}
                alt="Grucore"
                width={180}
                height={47}
                className="h-12 w-auto"
                unoptimized={!!logoUrl}
              />
            </a>
          )}
          {/* Mobile close */}
          <button className={cn('text-[#8A95A5] md:hidden', collapsed ? '' : 'ml-auto')} onClick={onToggle}>
            <X size={18} />
          </button>
          {/* Desktop collapse toggle */}
          <button
            className={cn(
              'hidden md:flex items-center justify-center w-7 h-7 rounded-lg text-[#8A95A5] hover:text-[#F0EDE8] hover:bg-[#1F2D3A] transition-colors',
              collapsed ? '' : 'ml-auto',
            )}
            onClick={toggleCollapsed}
            title={collapsed ? 'Expandir sidebar' : 'Colapsar sidebar'}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        </div>

        {/* ERP badge */}
        {!collapsed && (
          <div className="px-6 py-3 border-b border-[#27384A]">
            <p className="text-[10px] text-[#FF6B35] uppercase tracking-widest" style={{ fontFamily: 'Space Mono, monospace' }}>
              Panel de Gestión
            </p>
          </div>
        )}

        {/* Nav */}
        <nav data-tour="erp-nav" className={cn('flex-1 py-4 space-y-1 overflow-y-auto', collapsed ? 'px-1.5' : 'px-3')}>
          {navItems.map(item => {
            if (item.kind === 'link') {
              return (
                <a
                  key={item.page}
                  href={item.href}
                  data-tour={`erp-${item.page}`}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'flex items-center rounded-lg text-sm transition-colors',
                    collapsed ? 'justify-center w-full py-2.5' : 'gap-3 px-3 py-2.5 w-full',
                    currentPage === item.page
                      ? 'bg-[#FF6B35]/10 text-[#FF6B35]'
                      : 'text-[#8A95A5] hover:text-[#F0EDE8] hover:bg-[#1F2D3A]',
                  )}
                >
                  <span className="relative flex">
                    <item.Icon size={16} />
                    {item.page === 'mensajes' && unreadMessages > 0 && collapsed && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#FF6B35]" />
                    )}
                  </span>
                  {!collapsed && <span className="flex-1">{item.label}</span>}
                  {!collapsed && item.page === 'mensajes' && unreadMessages > 0 && (
                    <span
                      className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#FF6B35] text-[10px] font-bold text-white flex items-center justify-center"
                      style={{ fontFamily: 'Space Mono, monospace' }}
                    >
                      {unreadMessages > 99 ? '99+' : unreadMessages}
                    </span>
                  )}
                </a>
              )
            }

            // Group
            const isGroupActive = item.pages.includes(currentPage)
            const isOpen = !!openGroups[item.id]

            // Collapsed: show icon only, navigate to first child
            if (collapsed) {
              return (
                <a
                  key={item.id}
                  href={item.children[0]?.href ?? '#'}
                  title={item.label}
                  className={cn(
                    'flex items-center justify-center w-full py-2.5 rounded-lg text-sm transition-colors',
                    isGroupActive
                      ? 'bg-[#FF6B35]/10 text-[#FF6B35]'
                      : 'text-[#8A95A5] hover:text-[#F0EDE8] hover:bg-[#1F2D3A]',
                  )}
                >
                  <item.Icon size={16} />
                </a>
              )
            }

            return (
              <div key={item.id}>
                <button
                  onClick={() => toggleGroup(item.id)}
                  data-tour={`erp-${item.id}`}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors',
                    isGroupActive
                      ? 'text-[#FF6B35]'
                      : 'text-[#8A95A5] hover:text-[#F0EDE8] hover:bg-[#1F2D3A]',
                  )}
                >
                  <item.Icon size={16} />
                  <span className="flex-1 text-left">{item.label}</span>
                  <ChevronDown
                    size={13}
                    className={cn('transition-transform duration-200', isOpen && 'rotate-180')}
                  />
                </button>
                {isOpen && (
                  <div className="mt-0.5 ml-4 pl-3 border-l border-[#27384A] space-y-0.5">
                    {item.children.map(child => (
                      <a
                        key={child.page}
                        href={child.href}
                        className={cn(
                          'flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors',
                          currentPage === child.page
                            ? 'bg-[#FF6B35]/10 text-[#FF6B35]'
                            : 'text-[#8A95A5] hover:text-[#F0EDE8] hover:bg-[#1F2D3A]',
                        )}
                      >
                        <child.Icon size={13} />
                        {child.label}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        {/* Bottom */}
        <div className={cn('border-t border-[#27384A] space-y-1', collapsed ? 'p-1.5' : 'p-4')}>
          {!collapsed && userName && (
            <div className="flex items-center gap-2.5 px-3 py-2 mb-2">
              <ERPAvatar avatarUrl={userAvatarUrl} initials={userInitials ?? '??'} size="sm" />
              <span className="text-xs text-[#8A95A5] truncate">{userName}</span>
            </div>
          )}
          {collapsed && userName && (
            <div className="flex justify-center py-2 mb-1">
              <ERPAvatar avatarUrl={userAvatarUrl} initials={userInitials ?? '??'} size="sm" />
            </div>
          )}
          <button
            onClick={() => setSettingsOpen(true)}
            title={collapsed ? 'Configuración' : undefined}
            className={cn(
              'w-full flex items-center rounded-lg text-sm text-[#8A95A5] hover:text-[#F0EDE8] hover:bg-[#1F2D3A] transition-colors',
              collapsed ? 'justify-center py-2.5' : 'gap-3 px-3 py-2.5',
            )}
          >
            <Settings size={16} />
            {!collapsed && 'Configuración'}
          </button>
          <button
            onClick={logoutERP}
            title={collapsed ? 'Cerrar sesión' : undefined}
            className={cn(
              'w-full flex items-center rounded-lg text-sm text-[#8A95A5] hover:text-red-400 hover:bg-[#1F2D3A] transition-colors',
              collapsed ? 'justify-center py-2.5' : 'gap-3 px-3 py-2.5',
            )}
          >
            <LogOut size={16} />
            {!collapsed && 'Cerrar sesión'}
          </button>
        </div>
      </aside>

      {settingsOpen && (
        <ERPSettingsModal
          onClose={() => setSettingsOpen(false)}
          onSuccess={(updated) => {
            setSettingsOpen(false)
            onUserUpdate?.(updated)
            // Refresh logo in case brand was updated
            getCompanySettings().then(s => setLogoUrl(s.logo_url))
          }}
        />
      )}
    </>
  )
}
