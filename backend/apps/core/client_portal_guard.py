"""
Guardia de acceso al API por rol (portal de cliente y equipo interno).

PORTAL DE CLIENTE — DENEGAR POR DEFECTO.

Los usuarios con rol `client_portal` solo pueden llamar a las rutas del API
listadas en CLIENT_PORTAL_ROUTES. Si la ruta incluye un proyecto, el proyecto
debe pertenecer al cliente. Todo lo demás responde 403.

Motivo: la mayoría de las vistas definen `permission_classes = [IsAuthenticated]`
y no filtran por rol, así que un cliente autenticado podía leer y escribir
datos internos (usuarios, CRM, contabilidad, compras, otros proyectos…).
Centralizar la regla aquí evita depender de que cada vista nueva lo recuerde.

Para exponer una ruta nueva al portal: añádela a CLIENT_PORTAL_ROUTES.
"""
import re

from django.http import JsonResponse

_P = r'(?P<project>\d+)'

# (métodos permitidos, regex de la ruta). OPTIONS/HEAD se tratan como GET.
CLIENT_PORTAL_ROUTES = [
    ({'GET'},          r'^/api/health/$'),
    ({'GET'},          r'^/api/settings/company/$'),
    # Perfil propio
    ({'GET', 'PATCH'}, r'^/api/users/me/$'),
    ({'POST'},         r'^/api/users/me/avatar/$'),
    ({'POST'},         r'^/api/users/me/change-password/$'),
    # Proyectos propios (la lista ya filtra por cliente)
    ({'GET'},          r'^/api/projects/$'),
    ({'GET'},          rf'^/api/projects/{_P}/$'),
    ({'GET'},          rf'^/api/projects/{_P}/progress/$'),
    ({'POST'},         rf'^/api/projects/{_P}/milestones/\d+/approve/$'),
    ({'GET'},          rf'^/api/projects/{_P}/change-orders/$'),
    ({'POST'},         rf'^/api/projects/{_P}/change-orders/\d+/(approve|reject)/$'),
    ({'GET', 'POST'},  rf'^/api/projects/{_P}/messages/$'),
    ({'GET'},          rf'^/api/projects/{_P}/documents/$'),
    ({'GET'},          rf'^/api/projects/{_P}/quotes/$'),
    ({'GET'},          rf'^/api/projects/{_P}/quotes/\d+/(pdf/)?$'),
    ({'POST'},         rf'^/api/projects/{_P}/quotes/\d+/(approve|request_changes|reject)/$'),
    ({'GET'},          rf'^/api/projects/{_P}/statement/$'),
    ({'GET', 'POST'},  rf'^/api/projects/{_P}/payment-receipts/$'),
    ({'GET'},          rf'^/api/projects/{_P}/payment-receipts/\d+/file/$'),
    ({'GET'},          rf'^/api/projects/{_P}/selections/$'),
    ({'POST'},         rf'^/api/projects/{_P}/selections/\d+/choose/$'),
    ({'GET'},          rf'^/api/projects/{_P}/timeline/$'),
    ({'GET'},          rf'^/api/projects/{_P}/contracts/$'),
    ({'POST'},         rf'^/api/projects/{_P}/contracts/\d+/sign/$'),
    ({'GET'},          rf'^/api/projects/{_P}/handover/$'),
    ({'GET'},          rf'^/api/projects/{_P}/handover/pdf/$'),
    ({'POST'},         rf'^/api/projects/{_P}/handover/(sign|punch)/$'),
    ({'GET', 'POST'},  rf'^/api/projects/{_P}/warranty-claims/$'),
    ({'POST'},         rf'^/api/projects/{_P}/(feedback|referrals)/$'),
    # Reuniones (la vista filtra a eventos de sus proyectos)
    ({'GET'},          r'^/api/scheduling/events/$'),
    ({'POST'},         r'^/api/scheduling/events/\d+/client-(approve|reject)/$'),
]
_COMPILED = [(methods, re.compile(rx)) for methods, rx in CLIENT_PORTAL_ROUTES]


def match_client_route(method: str, path: str):
    """Devuelve el match de la ruta permitida, o None."""
    method = 'GET' if method in ('HEAD', 'OPTIONS') else method
    for methods, rx in _COMPILED:
        m = rx.match(path)
        if m and method in methods:
            return m
    return None


def _jwt_user(request):
    """Usuario del header Authorization: Bearer (o None). Nunca lanza."""
    header = request.META.get('HTTP_AUTHORIZATION', '')
    if not header.startswith('Bearer '):
        return None
    try:
        from rest_framework_simplejwt.authentication import JWTAuthentication
        result = JWTAuthentication().authenticate(request)
    except Exception:
        return None  # token inválido: DRF responderá 401 como siempre
    return result[0] if result else None


def _forbidden(detail):
    return JsonResponse({'detail': detail}, status=403)


# ═══ Equipo interno ═══════════════════════════════════════════════════════════
#
# Matriz de acceso por rol (además de los permisos de cada vista):
#
#   Área                                   admin/PM  supervisor  miembro  contratista  observador
#   ─────────────────────────────────────  ────────  ──────────  ───────  ───────────  ──────────
#   Finanzas (contabilidad, facturas,         ✓          ✗          ✗         ✗            ✗
#     estado de cuenta, pagos, retenciones)
#   CRM (leads, pipelines)                    ✓          ✗          ✗         ✗            ✗
#   Configuración / CMS (escritura)           ✓          ✗          ✗         ✗            ✗
#   Crear / borrar / archivar proyectos       ✓          ✗          ✗         ✗            ✗
#   Gastos de obra                            ✓          ✓          ✗         ✗            ✗
#   Catálogos (inventario, proveedores,       ✓          ✓        lectura     ✗         lectura
#     trabajadores, activos, subcontratos,
#     órdenes de compra)
#   Proyectos                               todos    asignados  asignados  asignados   asignados
#   Escritura en general                      ✓          ✓          ✓         ✓            ✗
#
# "Asignados" = los mismos que ya muestra la lista de proyectos (tareas asignadas).
# La gestión de usuarios se controla en la propia vista (solo admin).
# Un rol desconocido no tiene acceso (fail-closed), salvo a su propio perfil.

FULL_ACCESS_ROLES = {'admin', 'project_manager'}
INTERNAL_LIMITED_ROLES = {'site_supervisor', 'team_member', 'contractor', 'viewer'}
SAFE = {'GET', 'HEAD', 'OPTIONS'}

_rx = lambda *xs: [re.compile(x) for x in xs]  # noqa: E731

FINANCE = _rx(
    r'^/api/ledger/',
    r'^/api/projects/\d+/(invoices|statement|payment-receipts|contracts)(/|$)',
    r'^/api/contracts/',
    r'^/api/purchasing/(invoices|payments)(/|$)',
    r'^/api/subcontractors/retentions(/|$)',
)
EXPENSES = _rx(r'^/api/projects/\d+/expenses(/|$)')
CRM = _rx(r'^/api/crm/')
CONFIG_WRITE = _rx(r'^/api/settings/', r'^/api/cms/')
PROJECT_ADMIN = [  # (métodos, regex)
    ({'POST'}, re.compile(r'^/api/projects/$')),
    ({'DELETE'}, re.compile(r'^/api/projects/\d+/$')),
    ({'POST'}, re.compile(r'^/api/projects/\d+/archive/$')),
    ({'POST', 'PUT', 'PATCH', 'DELETE'}, re.compile(r'^/api/projects/clients/')),
]
CATALOGS = _rx(
    r'^/api/inventory/', r'^/api/suppliers/', r'^/api/workers/', r'^/api/assets/',
    r'^/api/subcontractors/', r'^/api/purchasing/',
)
SELF_ONLY = _rx(r'^/api/users/me/', r'^/api/health/$', r'^/api/settings/company/$')
PROJECT_IN_PATH = re.compile(r'^/api/(?:projects|ledger/pnl/project)/(?P<project>\d+)/')


def _any(rxs, path):
    return any(r.match(path) for r in rxs)


def internal_denial(user, method, path):
    """Motivo de denegación para un usuario interno, o None si puede continuar."""
    role = getattr(user, 'role', None)
    if user.is_superuser or role in FULL_ACCESS_ROLES:
        return None
    if role not in INTERNAL_LIMITED_ROLES:
        return None if (_any(SELF_ONLY, path) and (method in SAFE or path.startswith('/api/users/me/')))             else 'Tu usuario no tiene un rol con acceso al sistema.'

    write = method not in SAFE
    if role == 'viewer' and write and not path.startswith('/api/users/me/'):
        return 'Tu rol de observador es de solo lectura.'
    if _any(FINANCE, path):
        return 'La información financiera solo está disponible para administración y dirección de proyectos.'
    if _any(CRM, path):
        return 'El CRM solo está disponible para administración y dirección de proyectos.'
    if write and _any(CONFIG_WRITE, path):
        return 'Solo administración puede cambiar la configuración.'
    if write and any(path_rx.match(path) and method in methods for methods, path_rx in PROJECT_ADMIN):
        return 'Solo administración y dirección de proyectos pueden crear, archivar o eliminar proyectos y clientes.'
    if _any(EXPENSES, path) and role != 'site_supervisor':
        return 'Los gastos de obra los registra el supervisor o la dirección del proyecto.'
    if _any(CATALOGS, path):
        if role == 'contractor':
            return 'Esta sección no está disponible para contratistas externos.'
        if write and role != 'site_supervisor':
            return 'Solo puedes consultar esta sección.'

    m = PROJECT_IN_PATH.match(path)
    if m:
        from apps.communications.views import accessible_projects
        if not accessible_projects(user).filter(pk=m.group('project')).exists():
            return 'No estás asignado a este proyecto.'
    return None


class ClientPortalGuardMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith('/api/'):
            user = _jwt_user(request)
            if user is None:
                session_user = getattr(request, 'user', None)
                user = session_user if session_user is not None and session_user.is_authenticated else None

            if user is not None and getattr(user, 'role', None) != 'client_portal':
                reason = internal_denial(user, request.method, request.path)
                if reason:
                    return _forbidden(reason)

            if user is not None and getattr(user, 'role', None) == 'client_portal':
                m = match_client_route(request.method, request.path)
                if m is None:
                    return _forbidden('Esta acción no está disponible desde el portal de cliente.')
                project_id = m.groupdict().get('project')
                if project_id:
                    from apps.projects.models import Project
                    if not Project.objects.filter(pk=project_id, client__portal_user=user).exists():
                        return _forbidden('No tienes acceso a este proyecto.')

        return self.get_response(request)
