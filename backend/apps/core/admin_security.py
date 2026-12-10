"""
Endurecimiento del admin de Django (/djamasy/) y de la documentación del API.

El uso diario se hace en el ERP; el admin queda como herramienta técnica:
- Solo superusuarios, o personal (is_staff) de los grupos ADMIN_STAFF_GROUPS
  (por defecto "CMS Manager", que gestiona el contenido web).
- ADMIN_ENABLED=false            → el admin responde 404.
- ADMIN_ALLOWED_IPS=ip1,ip2       → solo esas IPs; el resto recibe 404.
- /api/schema/, /api/docs/, /api/redoc/ → solo superusuarios (sesión del admin).
"""
from django.conf import settings
from django.http import Http404
from rest_framework.permissions import BasePermission

ADMIN_PREFIX = '/djamasy/'


def admin_has_permission(request):
    user = request.user
    if not (user and user.is_authenticated and user.is_active):
        return False
    if user.is_superuser:
        return True
    groups = getattr(settings, 'ADMIN_STAFF_GROUPS', [])
    return bool(user.is_staff and groups and user.groups.filter(name__in=groups).exists())


def client_ip(request) -> str:
    """IP del cliente. Tras el proxy de Railway, la última entrada de X-Forwarded-For
    es la que añade el propio proxy (las anteriores las puede inventar el cliente)."""
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if forwarded:
        return forwarded.split(',')[-1].strip()
    return request.META.get('REMOTE_ADDR', '')


class AdminGateMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith(ADMIN_PREFIX):
            if not getattr(settings, 'ADMIN_ENABLED', True):
                raise Http404
            allowed = getattr(settings, 'ADMIN_ALLOWED_IPS', [])
            if allowed and client_ip(request) not in allowed:
                raise Http404
        return self.get_response(request)


class IsSuperUser(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_superuser)
