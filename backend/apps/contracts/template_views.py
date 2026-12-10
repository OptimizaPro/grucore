"""
Gestión de la plantilla de contrato desde el ERP (en lugar del admin de Django).

GET    /api/contracts/template/            — plantilla por defecto (admin y dirección: lectura)
PATCH  /api/contracts/template/            — editar nombre / texto / notas (solo admin)
POST   /api/contracts/template/approve/    — marcar como aprobada por el abogado (solo admin)
POST   /api/contracts/template/revoke/     — volver a "pendiente de revisión legal" (solo admin)
POST   /api/contracts/template/preview/    — PDF de vista previa, sin guardar nada
"""
from datetime import timedelta

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .default_template import CAMPOS_DISPONIBLES
from .models import Contract, ContractTemplate, LegalReviewStatus

MAX_BODY = 60_000


def _require_admin(user):
    if not (user.is_superuser or user.role == 'admin'):
        raise PermissionDenied('Solo un administrador puede modificar la plantilla de contrato.')


def _require_manager(user):
    if user.is_client or not (user.is_superuser or user.role in ('admin', 'project_manager')):
        raise PermissionDenied('Solo administración y dirección de proyectos acceden a la plantilla.')


def _payload(tpl: ContractTemplate, user) -> dict:
    return {
        'id': tpl.pk, 'name': tpl.name, 'body': tpl.body,
        'legal_status': tpl.legal_status, 'legal_status_display': tpl.get_legal_status_display(),
        'legal_notes': tpl.legal_notes,
        'legal_approved_by': str(tpl.legal_approved_by) if tpl.legal_approved_by_id else None,
        'legal_approved_at': tpl.legal_approved_at,
        'updated_by': str(tpl.updated_by) if tpl.updated_by_id else None,
        'updated_at': tpl.updated_at,
        'contracts_count': tpl.contracts.count(),
        'available_fields': CAMPOS_DISPONIBLES,
        'can_edit': user.is_superuser or user.role == 'admin',
    }


class ContractTemplateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        _require_manager(request.user)
        return Response(_payload(ContractTemplate.get_default(), request.user))

    def patch(self, request):
        _require_admin(request.user)
        tpl = ContractTemplate.get_default()
        changed_text = False
        if 'name' in request.data:
            name = (request.data.get('name') or '').strip()
            if not name:
                return Response({'name': ['El nombre no puede estar vacío.']}, status=status.HTTP_400_BAD_REQUEST)
            tpl.name = name[:200]
        if 'body' in request.data:
            body = (request.data.get('body') or '').replace('\r\n', '\n')
            if len(body.strip()) < 50:
                return Response({'body': ['El texto del contrato es demasiado corto.']}, status=status.HTTP_400_BAD_REQUEST)
            if len(body) > MAX_BODY:
                return Response({'body': [f'Máximo {MAX_BODY:,} caracteres.']}, status=status.HTTP_400_BAD_REQUEST)
            changed_text = body != tpl.body
            tpl.body = body
        if 'legal_notes' in request.data:
            tpl.legal_notes = request.data.get('legal_notes') or ''

        # Un texto nuevo no lo ha revisado el abogado: vuelve a "pendiente"
        if changed_text and tpl.legal_status == LegalReviewStatus.APPROVED:
            tpl.legal_status = LegalReviewStatus.PENDING
            tpl.legal_approved_by, tpl.legal_approved_at = None, None
        tpl.updated_by = request.user
        tpl.save()
        data = _payload(tpl, request.user)
        data['approval_reset'] = changed_text and tpl.legal_status == LegalReviewStatus.PENDING
        return Response(data)


class ContractTemplateReviewView(APIView):
    """POST …/template/<approve|revoke>/  Body: { "notes": "..." }"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, action):
        _require_admin(request.user)
        tpl = ContractTemplate.get_default()
        notes = (request.data.get('notes') or '').strip()
        if action == 'approve':
            if not notes:
                return Response({'detail': 'Indica quién revisó la plantilla (nombre del abogado, colegiado, fecha).'},
                                status=status.HTTP_400_BAD_REQUEST)
            tpl.legal_status = LegalReviewStatus.APPROVED
            tpl.legal_approved_by, tpl.legal_approved_at = request.user, timezone.now()
            tpl.legal_notes = notes
        elif action == 'revoke':
            tpl.legal_status = LegalReviewStatus.PENDING
            tpl.legal_approved_by, tpl.legal_approved_at = None, None
            if notes:
                tpl.legal_notes = notes
        else:
            return Response({'detail': 'Acción no válida.'}, status=status.HTTP_404_NOT_FOUND)
        tpl.updated_by = request.user
        tpl.save()
        return Response(_payload(tpl, request.user))


def _sample_snapshot():
    """Datos de ejemplo para la vista previa (empresa real + cliente y proyecto ficticios)."""
    from apps.core.models import CompanySettings
    from .numbers import amount_in_words
    from .services import long_date

    c = CompanySettings.objects.get_or_create(pk=1)[0]
    today = timezone.localdate()
    return {
        'empresa': {'razon_social': c.legal_name, 'nombre': c.name, 'nit': c.tax_id, 'domicilio': c.legal_address or c.address,
                    'representante': c.legal_rep_name, 'cargo_representante': c.legal_rep_title,
                    'telefono': c.phone, 'email': c.email},
        'cliente': {'nombre': 'María Ejemplo López', 'empresa': '', 'nit': '1234567-8',
                    'direccion': '12 Calle 3-45, Zona 10, Guatemala', 'email': 'cliente@ejemplo.com', 'telefono': '5555-0000'},
        'proyecto': {'nombre': 'Remodelación de cocina (ejemplo)', 'direccion': '12 Calle 3-45, Zona 10',
                     'ciudad': 'Ciudad de Guatemala', 'departamento': 'Guatemala', 'tipo': 'Remodelación', 'descripcion': ''},
        'contrato': {'numero': 'CON-EJEMPLO', 'version': '1', 'fecha': long_date(today), 'monto': 'Q 150,000.00',
                     'monto_valor': '150000', 'monto_letras': amount_in_words(150000), 'moneda': 'quetzales (GTQ)',
                     'cotizacion': 'COT-EJEMPLO', 'inicio': long_date(today), 'fin': long_date(today + timedelta(days=365)),
                     'plazo_dias': '365', 'garantia_meses': '12', 'condiciones_adicionales': 'Las partes no pactan condiciones adicionales.'},
        'hitos': [
            {'nombre': 'Anticipo', 'monto': '45000', 'porcentaje': '30.0', 'fecha': today.isoformat(), 'avance_requerido': 0},
            {'nombre': 'Obra gris terminada', 'monto': '60000', 'porcentaje': '40.0', 'fecha': '', 'avance_requerido': 50},
            {'nombre': 'Entrega final', 'monto': '45000', 'porcentaje': '30.0', 'fecha': '', 'avance_requerido': 100},
        ],
    }


class ContractTemplatePreviewView(APIView):
    """POST …/template/preview/  Body: { "body"?: texto sin guardar, "project"?: id } → PDF"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        _require_manager(request.user)
        from .pdf import build_pdf
        from .services import build_snapshot, suggested_terms

        tpl = ContractTemplate.get_default()
        body = (request.data.get('body') or tpl.body).replace('\r\n', '\n')[:MAX_BODY]
        project_id = request.data.get('project')
        if project_id:
            from apps.projects.views import _assert_project_access
            project = _assert_project_access(project_id, request.user)
            data = build_snapshot(project, suggested_terms(project), 'CON-VISTA-PREVIA', 0)
        else:
            data = _sample_snapshot()
        draft = Contract(number='VISTA PREVIA', version=0, data=data, template_body=body,
                         legal_draft=(body != tpl.body) or tpl.legal_status != LegalReviewStatus.APPROVED)
        pdf = build_pdf(draft)
        resp = HttpResponse(pdf, content_type='application/pdf')
        resp['Content-Disposition'] = 'inline; filename="vista-previa-contrato.pdf"'
        resp['Cache-Control'] = 'no-store'
        return resp
