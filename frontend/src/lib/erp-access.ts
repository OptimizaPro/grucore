/**
 * Acceso a páginas del ERP por rol.
 *
 * Refleja la matriz del backend (backend/apps/core/client_portal_guard.py):
 * el backend es quien realmente protege los datos; esto solo evita mostrar
 * secciones que el rol no puede usar (y que fallarían con 403).
 */

export type ERPRole = 'admin' | 'project_manager' | 'site_supervisor' | 'team_member' | 'contractor' | 'viewer'

const FULL: ERPRole[]       = ['admin', 'project_manager']
const SUPERVISOR: ERPRole[] = [...FULL, 'site_supervisor']
const STAFF: ERPRole[]      = [...SUPERVISOR, 'team_member', 'viewer']
const ALL: ERPRole[]        = [...STAFF, 'contractor']

export const PAGE_ROLES: Record<string, ERPRole[]> = {
  dashboard:       ALL,
  proyectos:       ALL,
  mensajes:        ALL,
  team:            ALL,
  documentos:      ALL,
  bitacora:        ALL,
  galeria:         ALL,
  tareas:          ALL,
  calendario:      ALL,
  agendamiento:    ALL,
  clients:         SUPERVISOR,
  trabajadores:    STAFF,
  inventory:       STAFF,
  suppliers:       STAFF,
  design_studio:   SUPERVISOR,
  subcontratistas: SUPERVISOR,
  crm:             FULL,
  crm_config:      FULL,
  presupuesto:     FULL,
  compras:         FULL,
  finanzas:        FULL,
  activos:         FULL,
  tesoreria:       FULL,
  configuracion:   ['admin'],
}

/** Rol guardado en la cookie que también usa el middleware de Next. */
export function getRoleFromCookie(): ERPRole | null {
  if (typeof document === 'undefined') return null
  const m = document.cookie.match(/(?:^|;\s*)grucore_role=([^;]+)/)
  return m ? (decodeURIComponent(m[1]) as ERPRole) : null
}

export function canAccessPage(role: string | null | undefined, page: string): boolean {
  const allowed = PAGE_ROLES[page]
  if (!allowed) return true          // páginas no listadas: sin restricción adicional
  if (!role) return allowed === ALL  // mientras se conoce el rol, solo lo universal
  return allowed.includes(role as ERPRole)
}
