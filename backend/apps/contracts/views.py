from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.projects.views import _assert_project_access

from .models import Contract, ContractStatus, ContractTemplate
from .serializers import ContractSerializer
from .services import ContractError, generate_contract, send_contract, sign_contract, suggested_terms

MANAGER_ROLES = ('admin', 'project_manager')


def _require_manager(user):
    if user.is_client or (user.role not in MANAGER_ROLES and not user.is_superuser):
        raise PermissionDenied('Solo administración y dirección de proyectos gestionan contratos.')


class ContractListCreateView(APIView):
    """
    GET  /api/projects/<p>/contracts/   — equipo: todas las versiones · cliente: enviadas y firmadas.
    POST /api/projects/<p>/contracts/   — genera una nueva versión (borrador interno).
         Body: { amount, quote_number, start_date, end_date, warranty_months, additional_terms, replace_signed }
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, project_pk):
        project = _assert_project_access(project_pk, request.user)
        qs = Contract.objects.filter(project=project).select_related('document', 'company_signed_by', 'created_by')
        if request.user.is_client:
            qs = qs.filter(status__in=[ContractStatus.SENT, ContractStatus.SIGNED])
        tpl = ContractTemplate.get_default()
        payload = {
            'results': ContractSerializer(qs, many=True, context={'request': request}).data,
            'template': {'name': tpl.name, 'legal_status': tpl.legal_status,
                         'legal_status_display': tpl.get_legal_status_display()},
        }
        if not request.user.is_client:
            payload['suggested_terms'] = suggested_terms(project)
        return Response(payload)

    def post(self, request, project_pk):
        _require_manager(request.user)
        project = _assert_project_access(project_pk, request.user)
        terms = {**suggested_terms(project), **{k: v for k, v in request.data.items() if v not in (None, '')}}
        try:
            from decimal import Decimal, InvalidOperation
            if Decimal(str(terms.get('amount') or 0)) <= 0:
                return Response({'detail': 'Indica el monto del contrato.'}, status=status.HTTP_400_BAD_REQUEST)
        except InvalidOperation:
            return Response({'detail': 'Monto no válido.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            contract = generate_contract(project, request.user, terms,
                                         replace_signed=request.data.get('replace_signed') in (True, 'true'))
        except ContractError as e:
            return Response({'detail': str(e), 'requires_confirmation': True}, status=status.HTTP_409_CONFLICT)
        return Response(ContractSerializer(contract, context={'request': request}).data, status=status.HTTP_201_CREATED)


class ContractDetailView(APIView):
    """PATCH /api/projects/<p>/contracts/<pk>/ — requires_legalization, legalization_notes."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, project_pk, pk):
        _require_manager(request.user)
        project = _assert_project_access(project_pk, request.user)
        contract = get_object_or_404(Contract, pk=pk, project=project)
        ser = ContractSerializer(contract, data=request.data, partial=True, context={'request': request})
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class ContractActionView(APIView):
    """POST /api/projects/<p>/contracts/<pk>/<send|sign|cancel>/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk, action):
        user = request.user
        project = _assert_project_access(project_pk, user)
        contract = get_object_or_404(Contract, pk=pk, project=project)
        try:
            if action == 'send':
                _require_manager(user)
                contract = send_contract(contract, user)
            elif action == 'sign':
                if not user.is_client:
                    raise PermissionDenied('Solo el cliente firma el contrato desde su portal.')
                signer = (request.data.get('signer_name') or '').strip()
                if request.data.get('accept') is not True or len(signer) < 3:
                    return Response({'detail': 'Escribe tu nombre completo y acepta el contrato para firmar.'},
                                    status=status.HTTP_400_BAD_REQUEST)
                contract = sign_contract(contract, user, signer, request.META.get('REMOTE_ADDR'),
                                         request.META.get('HTTP_USER_AGENT', ''))
            elif action == 'cancel':
                _require_manager(user)
                if contract.status == ContractStatus.SIGNED:
                    return Response({'detail': 'Un contrato firmado no se anula aquí: genera una nueva versión o una orden de cambio.'},
                                    status=status.HTTP_400_BAD_REQUEST)
                contract.status = ContractStatus.CANCELLED
                contract.save(update_fields=['status', 'updated_at'])
                if contract.document_id:
                    contract.document.visible_to_client = False
                    contract.document.is_archived = True
                    contract.document.save(update_fields=['visible_to_client', 'is_archived', 'updated_at'])
            else:
                return Response({'detail': 'Acción no válida.'}, status=status.HTTP_404_NOT_FOUND)
        except ContractError as e:
            return Response({'detail': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        contract.refresh_from_db()
        return Response(ContractSerializer(contract, context={'request': request}).data)
