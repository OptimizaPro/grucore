from django.db import transaction
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.communications.client_notify import fmt_date, fmt_gtq, notify_client, notify_team
from apps.communications.models import NotificationType
from apps.projects.views import _assert_project_access

from .models import Selection, SelectionOption, SelectionStatus
from .serializers import SelectionOptionSerializer, SelectionSerializer

EDIT_ROLES = ('admin', 'project_manager', 'site_supervisor')


def _require_editor(user):
    if user.is_client or (user.role not in EDIT_ROLES and not user.is_superuser):
        raise PermissionDenied('No tienes permiso para gestionar acabados.')


def _selection_qs():
    return Selection.objects.select_related('phase', 'chosen_by', 'change_order').prefetch_related(
        Prefetch('options', queryset=SelectionOption.objects.order_by('order', 'pk'))
    )


def _get_selection(project_pk, pk, user):
    _assert_project_access(project_pk, user)
    qs = _selection_qs().filter(project_id=project_pk)
    if user.is_client:
        qs = qs.exclude(status=SelectionStatus.DRAFT)
    return get_object_or_404(qs, pk=pk)


def _withdraw_pending_co(selection):
    """Retira la orden de cambio generada por una elección anterior, si el cliente no la firmó."""
    from apps.change_orders.models import ChangeOrderStatus

    co = selection.change_order
    if co is None:
        return True
    approval = getattr(co, 'approval', None)
    if co.status == ChangeOrderStatus.APPROVED or (approval and approval.client_approved_at):
        return False
    if co.status not in (ChangeOrderStatus.REJECTED, ChangeOrderStatus.WITHDRAWN):
        co.status = ChangeOrderStatus.WITHDRAWN
        co.save(update_fields=['status', 'updated_at'])
    selection.change_order = None
    return True


# ─── Selecciones ──────────────────────────────────────────────────────────────

class SelectionListCreateView(generics.ListCreateAPIView):
    """GET (equipo y cliente; el cliente no ve borradores) / POST (equipo)."""
    serializer_class   = SelectionSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class   = None

    def get_project(self):
        if not hasattr(self, '_project'):
            self._project = _assert_project_access(self.kwargs['project_pk'], self.request.user)
        return self._project

    def get_queryset(self):
        qs = _selection_qs().filter(project=self.get_project())
        if self.request.user.is_client:
            qs = qs.exclude(status=SelectionStatus.DRAFT)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['project'] = self.get_project()
        return ctx

    def perform_create(self, serializer):
        _require_editor(self.request.user)
        serializer.save(project=self.get_project(), created_by=self.request.user)


class SelectionDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class   = SelectionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return _get_selection(self.kwargs['project_pk'], self.kwargs['pk'], self.request.user)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['project'] = _assert_project_access(self.kwargs['project_pk'], self.request.user)
        return ctx

    def perform_update(self, serializer):
        _require_editor(self.request.user)
        if serializer.instance.status == SelectionStatus.CONFIRMED:
            raise PermissionDenied('Esta selección ya está confirmada. Reábrela para editarla.')
        serializer.save()

    def perform_destroy(self, instance):
        _require_editor(self.request.user)
        if instance.status in (SelectionStatus.SELECTED, SelectionStatus.CONFIRMED):
            raise PermissionDenied('El cliente ya eligió una opción. Cancélala o reábrela en lugar de borrarla.')
        instance.delete()


# ─── Opciones ─────────────────────────────────────────────────────────────────

class SelectionOptionCreateView(generics.CreateAPIView):
    serializer_class   = SelectionOptionSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [MultiPartParser, FormParser, JSONParser]

    def perform_create(self, serializer):
        _require_editor(self.request.user)
        selection = _get_selection(self.kwargs['project_pk'], self.kwargs['selection_pk'], self.request.user)
        if selection.status in (SelectionStatus.SELECTED, SelectionStatus.CONFIRMED):
            raise PermissionDenied('No se pueden añadir opciones después de que el cliente eligió.')
        serializer.save(selection=selection)


class SelectionOptionDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class   = SelectionOptionSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [MultiPartParser, FormParser, JSONParser]

    def get_object(self):
        selection = _get_selection(self.kwargs['project_pk'], self.kwargs['selection_pk'], self.request.user)
        return get_object_or_404(selection.options.all(), pk=self.kwargs['pk'])

    def _check_editable(self, option):
        _require_editor(self.request.user)
        sel = option.selection
        if sel.status in (SelectionStatus.SELECTED, SelectionStatus.CONFIRMED):
            raise PermissionDenied('El cliente ya eligió. Reabre la selección para cambiar las opciones.')

    def perform_update(self, serializer):
        self._check_editable(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        self._check_editable(instance)
        instance.delete()


# ─── Flujo ────────────────────────────────────────────────────────────────────

class SelectionPublishView(APIView):
    """POST …/selections/<pk>/publish/ — la hace visible al cliente y le avisa."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk):
        _require_editor(request.user)
        sel = _get_selection(project_pk, pk, request.user)
        if sel.status != SelectionStatus.DRAFT:
            return Response({'detail': 'Solo se publican selecciones en borrador.'}, status=status.HTTP_400_BAD_REQUEST)
        n = sel.options.count()
        if n < 1:
            return Response({'detail': 'Añade al menos una opción antes de publicar.'}, status=status.HTTP_400_BAD_REQUEST)

        sel.status, sel.published_at = SelectionStatus.OPEN, timezone.now()
        sel.save(update_fields=['status', 'published_at', 'updated_at'])

        notify_client(
            sel.project,
            title='Tienes una decisión de acabados pendiente',
            intro=(
                f'Preparamos {n} opción(es) para "{sel.title}"'
                + (f' ({sel.location})' if sel.location else '')
                + '. Elige la que prefieras desde tu portal'
                + (f' antes del {fmt_date(sel.due_date)}' if sel.due_date else '')
                + ' para no retrasar la obra.'
            ),
            rows=[('Decisión', sel.title), ('Opciones', str(n)), ('Fecha límite', fmt_date(sel.due_date))],
            badge='Elige tu acabado', tab='acabados', cta_label='Ver opciones',
            notification_type=NotificationType.APPROVAL_REQUIRED,
            object_type='selection', object_id=sel.pk, sender=request.user,
        )
        return Response(SelectionSerializer(_get_selection(project_pk, pk, request.user), context={'request': request}).data)


class SelectionChooseView(APIView):
    """
    POST …/selections/<pk>/choose/   Body: { "option": <id>, "notes": "" }
    Solo el cliente. Si la opción tiene costo distinto de 0, genera una orden de
    cambio (enviada) que la constructora aprueba y luego el cliente firma.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk):
        user = request.user
        if not user.is_client:
            raise PermissionDenied('Solo el cliente puede elegir el acabado.')

        with transaction.atomic():
            sel = _get_selection(project_pk, pk, user)
            # of=('self',): Postgres no permite FOR UPDATE sobre el lado nullable de un JOIN
            sel = (Selection.objects.select_for_update(of=('self',))
                   .select_related('change_order__approval', 'project').get(pk=sel.pk))
            if sel.status not in (SelectionStatus.OPEN, SelectionStatus.SELECTED):
                return Response({'detail': 'Esta selección ya no admite cambios. Escríbenos si necesitas modificarla.'},
                                status=status.HTTP_400_BAD_REQUEST)
            option = sel.options.filter(pk=request.data.get('option')).first()
            if option is None:
                return Response({'detail': 'Elige una de las opciones disponibles.'}, status=status.HTTP_400_BAD_REQUEST)
            if sel.chosen_option_id == option.pk:
                return Response(SelectionSerializer(_get_selection(project_pk, pk, user), context={'request': request}).data)
            if not _withdraw_pending_co(sel):
                return Response({'detail': 'Ya firmaste la orden de cambio de tu elección anterior. Escríbenos para cambiarla.'},
                                status=status.HTTP_400_BAD_REQUEST)

            sel.chosen_option = option
            sel.chosen_by     = user
            sel.chosen_at     = timezone.now()
            sel.client_notes  = (request.data.get('notes') or '').strip()[:2000]
            sel.status        = SelectionStatus.SELECTED

            if option.price_delta_gtq:
                from apps.change_orders.models import ChangeOrder, ChangeOrderReason, ChangeOrderStatus
                sel.change_order = ChangeOrder.objects.create(
                    project=sel.project, phase=sel.phase,
                    title=f'Acabado: {sel.title} — {option.name}'[:300],
                    description=(
                        f'Generada automáticamente por la elección del cliente en "{sel.title}".\n'
                        f'Opción elegida: {option.name}'
                        + (f' ({option.supplier})' if option.supplier else '')
                        + (f'\nComentarios del cliente: {sel.client_notes}' if sel.client_notes else '')
                    ),
                    reason=ChangeOrderReason.OWNER_REQUEST,
                    amount_gtq=option.price_delta_gtq,
                    schedule_days_impact=0,
                    requested_by=user,
                    status=ChangeOrderStatus.SUBMITTED,
                    submitted_at=timezone.now(),
                )
            sel.save()

        extra = (f' · orden de cambio #{sel.change_order.number} por {fmt_gtq(option.price_delta_gtq)} pendiente de aprobar'
                 if sel.change_order_id else ' · sin costo adicional')
        notify_team(
            sel.project,
            title=f'El cliente eligió acabado: {sel.title} — {sel.project.name}',
            body=f'{option.name}{extra}' + (f'. Nota: {sel.client_notes}' if sel.client_notes else ''),
            notification_type=NotificationType.SYSTEM,
            object_type='selection', object_id=sel.pk, sender=user,
        )
        return Response(SelectionSerializer(_get_selection(project_pk, pk, user), context={'request': request}).data)


class SelectionConfirmView(APIView):
    """POST …/selections/<pk>/confirm/ — el equipo confirma (pedido/ejecución)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk):
        from apps.change_orders.models import ChangeOrderStatus

        _require_editor(request.user)
        sel = _get_selection(project_pk, pk, request.user)
        if sel.status != SelectionStatus.SELECTED:
            return Response({'detail': 'Solo se confirman selecciones ya elegidas por el cliente.'},
                            status=status.HTTP_400_BAD_REQUEST)
        if sel.change_order_id and sel.change_order.status != ChangeOrderStatus.APPROVED:
            return Response({'detail': f'La orden de cambio #{sel.change_order.number} debe estar aprobada por ambas partes antes de confirmar.'},
                            status=status.HTTP_400_BAD_REQUEST)
        sel.status, sel.confirmed_at = SelectionStatus.CONFIRMED, timezone.now()
        sel.save(update_fields=['status', 'confirmed_at', 'updated_at'])
        return Response(SelectionSerializer(_get_selection(project_pk, pk, request.user), context={'request': request}).data)


class SelectionReopenView(APIView):
    """POST …/selections/<pk>/reopen/ — vuelve a 'abierta' y descarta la elección (y su OC si no está firmada)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk):
        _require_editor(request.user)
        with transaction.atomic():
            sel = _get_selection(project_pk, pk, request.user)
            if sel.status not in (SelectionStatus.SELECTED, SelectionStatus.CONFIRMED, SelectionStatus.CANCELLED):
                return Response({'detail': 'La selección ya está abierta o en borrador.'}, status=status.HTTP_400_BAD_REQUEST)
            if not _withdraw_pending_co(sel):
                return Response({'detail': 'La orden de cambio ya fue firmada por el cliente; anúlala con otra orden de cambio.'},
                                status=status.HTTP_400_BAD_REQUEST)
            sel.status = SelectionStatus.OPEN
            sel.chosen_option, sel.chosen_by, sel.chosen_at, sel.confirmed_at = None, None, None, None
            sel.save()
        return Response(SelectionSerializer(_get_selection(project_pk, pk, request.user), context={'request': request}).data)


class SelectionCancelView(APIView):
    """POST …/selections/<pk>/cancel/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk):
        _require_editor(request.user)
        with transaction.atomic():
            sel = _get_selection(project_pk, pk, request.user)
            if not _withdraw_pending_co(sel):
                return Response({'detail': 'La orden de cambio ya fue firmada por el cliente.'}, status=status.HTTP_400_BAD_REQUEST)
            sel.status = SelectionStatus.CANCELLED
            sel.save()
        return Response(SelectionSerializer(_get_selection(project_pk, pk, request.user), context={'request': request}).data)
