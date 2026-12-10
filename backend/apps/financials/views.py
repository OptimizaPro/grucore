from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.filters import SearchFilter, OrderingFilter
from django_filters.rest_framework import DjangoFilterBackend

from apps.projects.models import Project
from .models import Expense, Invoice, ExpenseStatus, InvoiceStatus
from .serializers import ExpenseSerializer, InvoiceSerializer


class IsInternalUser(permissions.BasePermission):
    """Gastos y facturas en bruto: solo equipo interno (el cliente usa /statement/)."""
    message = 'Solo disponible para el equipo interno.'

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and not request.user.is_client)


# ─── Gastos ───────────────────────────────────────────────────────────────────

class ExpenseListCreateView(generics.ListCreateAPIView):
    serializer_class   = ExpenseSerializer
    permission_classes = [permissions.IsAuthenticated, IsInternalUser]
    filter_backends    = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields   = ['status', 'category']
    search_fields      = ['description', 'notes']
    ordering_fields    = ['expense_date', 'amount_gtq', 'created_at']
    ordering           = ['-expense_date']

    def get_queryset(self):
        return Expense.objects.filter(project_id=self.kwargs['project_pk'])

    def perform_create(self, serializer):
        project = get_object_or_404(Project, pk=self.kwargs['project_pk'])
        serializer.save(project=project, submitted_by=self.request.user)


class ExpenseDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class   = ExpenseSerializer
    permission_classes = [permissions.IsAuthenticated, IsInternalUser]

    def get_queryset(self):
        return Expense.objects.filter(project_id=self.kwargs['project_pk'])


class ExpenseApproveView(APIView):
    """
    POST /api/projects/<project_pk>/expenses/<expense_pk>/approve/

    Solo admins y project managers pueden aprobar gastos.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, expense_pk):
        if request.user.role not in ('admin', 'project_manager'):
            return Response(
                {'detail': 'Solo administradores y directores de proyecto pueden aprobar gastos.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        expense = get_object_or_404(Expense, pk=expense_pk, project_id=project_pk)

        if expense.status != ExpenseStatus.PENDING:
            return Response(
                {'detail': 'Solo se pueden aprobar gastos en estado pendiente.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        expense.approved_by = request.user
        expense.approved_at = timezone.now()
        expense.status      = ExpenseStatus.APPROVED
        expense.save(update_fields=['approved_by', 'approved_at', 'status', 'updated_at'])

        return Response(ExpenseSerializer(expense).data)


# ─── Facturas ─────────────────────────────────────────────────────────────────

class InvoiceListCreateView(generics.ListCreateAPIView):
    serializer_class   = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated, IsInternalUser]
    filter_backends    = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields   = ['status']
    search_fields      = ['title', 'invoice_number', 'description']
    ordering_fields    = ['issue_date', 'amount_gtq', 'due_date']
    ordering           = ['-issue_date']

    def get_queryset(self):
        return Invoice.objects.filter(project_id=self.kwargs['project_pk'])

    def perform_create(self, serializer):
        project = get_object_or_404(Project, pk=self.kwargs['project_pk'])
        serializer.save(project=project, created_by=self.request.user)


class InvoiceDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class   = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated, IsInternalUser]

    def get_queryset(self):
        return Invoice.objects.filter(project_id=self.kwargs['project_pk'])


class InvoiceMarkPaidView(APIView):
    """
    POST /api/projects/<project_pk>/invoices/<invoice_pk>/mark-paid/

    Solo admins y project managers pueden marcar facturas como pagadas.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, invoice_pk):
        if request.user.role not in ('admin', 'project_manager'):
            return Response(
                {'detail': 'Solo administradores y directores de proyecto pueden confirmar pagos.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        invoice = get_object_or_404(Invoice, pk=invoice_pk, project_id=project_pk)

        if invoice.status == InvoiceStatus.PAID:
            return Response(
                {'detail': 'Esta factura ya está marcada como pagada.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if invoice.status == InvoiceStatus.CANCELLED:
            return Response(
                {'detail': 'No se puede marcar como pagada una factura cancelada.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        invoice.paid_at = timezone.now()
        invoice.status  = InvoiceStatus.PAID
        invoice.save(update_fields=['paid_at', 'status', 'updated_at'])

        return Response(InvoiceSerializer(invoice).data)


# ─── Estado de cuenta (portal de cliente) ─────────────────────────────────────

from decimal import Decimal  # noqa: E402

from django.db.models import Sum  # noqa: E402
from rest_framework.parsers import MultiPartParser, FormParser  # noqa: E402

from apps.communications.client_notify import notify_client, notify_team, fmt_gtq  # noqa: E402
from apps.communications.models import NotificationType  # noqa: E402
from apps.projects.views import _assert_project_access  # noqa: E402
from .models import PaymentReceipt, PaymentReceiptStatus  # noqa: E402
from .serializers import PaymentReceiptSerializer  # noqa: E402

CLIENT_VISIBLE_INVOICE_STATUSES = (InvoiceStatus.SENT, InvoiceStatus.VIEWED, InvoiceStatus.OVERDUE, InvoiceStatus.PAID)
FINANCE_ROLES = ('admin', 'project_manager')
Q2 = Decimal('0.01')


def _money(v):
    return (v or Decimal('0')).quantize(Q2)


def _finance_project(project_pk, user):
    """Cliente dueño del proyecto, o roles financieros internos."""
    project = _assert_project_access(project_pk, user)
    if not user.is_client and user.role not in FINANCE_ROLES and not user.is_superuser:
        from rest_framework.exceptions import PermissionDenied
        raise PermissionDenied('No tienes acceso a la información financiera del proyecto.')
    return project


class ProjectStatementView(APIView):
    """
    GET /api/projects/<project_pk>/statement/

    Estado de cuenta del proyecto: contrato vigente (original + órdenes de cambio),
    facturas visibles al cliente, pagos, hitos, comprobantes y datos bancarios.
    Accesible para el cliente dueño del proyecto y para el equipo interno.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, project_pk):
        project = _finance_project(project_pk, request.user)
        today   = timezone.localdate()

        from apps.change_orders.models import ChangeOrder, ChangeOrderStatus
        from apps.core.models import CompanySettings
        from apps.projects.models import MilestoneStatus

        # ── Contrato ─────────────────────────────────────────────────────────
        original_budget = project.original_budget
        original = original_budget.revenue_gtq if original_budget else project.total_budget_gtq
        cos = list(
            ChangeOrder.objects.filter(project=project, status=ChangeOrderStatus.APPROVED)
            .order_by('number').values('id', 'number', 'title', 'amount_gtq', 'schedule_days_impact', 'updated_at')
        )
        co_total = sum((c['amount_gtq'] or Decimal('0') for c in cos), Decimal('0'))
        current  = (original or Decimal('0')) + co_total

        # ── Facturas ─────────────────────────────────────────────────────────
        invoices = list(
            Invoice.objects.filter(project=project, status__in=CLIENT_VISIBLE_INVOICE_STATUSES)
            .order_by('-issue_date', '-pk')
        )
        invoiced_base = sum((i.amount_gtq for i in invoices), Decimal('0'))
        invoiced      = sum((i.total_with_tax for i in invoices), Decimal('0'))
        paid_invoices = sum((i.total_with_tax for i in invoices if i.status == InvoiceStatus.PAID), Decimal('0'))
        unpaid        = [i for i in invoices if i.status != InvoiceStatus.PAID]
        balance       = sum((i.total_with_tax for i in unpaid), Decimal('0'))
        overdue       = sum((i.total_with_tax for i in unpaid if i.is_overdue), Decimal('0'))

        # ── Hitos ────────────────────────────────────────────────────────────
        milestones = list(project.milestones.order_by('order', 'due_date', 'pk'))
        invoiced_milestone_ids = set(
            Invoice.objects.filter(project=project, milestone__isnull=False).values_list('milestone_id', flat=True)
        )
        paid_milestones_uninvoiced = sum(
            (m.amount_gtq or Decimal('0') for m in milestones
             if m.status == MilestoneStatus.PAID and m.pk not in invoiced_milestone_ids),
            Decimal('0'),
        )

        # ── Comprobantes ─────────────────────────────────────────────────────
        receipts = list(
            PaymentReceipt.objects.filter(project=project)
            .select_related('invoice', 'milestone', 'submitted_by', 'reviewed_by')
        )
        confirmed_unlinked = sum(
            (r.amount_gtq for r in receipts
             if r.status == PaymentReceiptStatus.CONFIRMED and not r.invoice_id and not r.milestone_id),
            Decimal('0'),
        )
        pending_receipt_targets = {
            ('invoice', r.invoice_id) for r in receipts if r.status == PaymentReceiptStatus.PENDING and r.invoice_id
        } | {
            ('milestone', r.milestone_id) for r in receipts if r.status == PaymentReceiptStatus.PENDING and r.milestone_id
        }

        paid_total = paid_invoices + paid_milestones_uninvoiced + confirmed_unlinked

        # ── Pagos registrados (línea de tiempo) ─────────────────────────────
        payments = []
        for i in invoices:
            if i.status == InvoiceStatus.PAID:
                payments.append({'kind': 'invoice', 'label': f'Factura {i.invoice_number}',
                                 'amount': _money(i.total_with_tax), 'date': i.paid_at.date() if i.paid_at else i.issue_date})
        for m in milestones:
            if m.status == MilestoneStatus.PAID and m.pk not in invoiced_milestone_ids:
                payments.append({'kind': 'milestone', 'label': f'Hito: {m.name}',
                                 'amount': _money(m.amount_gtq), 'date': m.paid_at.date() if m.paid_at else None})
        for r in receipts:
            if r.status == PaymentReceiptStatus.CONFIRMED and not r.invoice_id and not r.milestone_id:
                payments.append({'kind': 'receipt', 'label': f'Pago {r.get_method_display().lower()}'
                                 + (f' · ref. {r.reference}' if r.reference else ''),
                                 'amount': _money(r.amount_gtq), 'date': r.payment_date})
        payments.sort(key=lambda p: p['date'] or today, reverse=True)

        company = CompanySettings.objects.get_or_create(pk=1)[0]

        return Response({
            'project': {'id': project.pk, 'name': project.name},
            'as_of': today,
            'contract': {
                'original':               _money(original),
                'change_orders_total':    _money(co_total),
                'current':                _money(current),
                'change_orders': [
                    {'id': c['id'], 'number': c['number'], 'title': c['title'],
                     'amount': _money(c['amount_gtq']), 'schedule_days_impact': c['schedule_days_impact']}
                    for c in cos
                ],
            },
            'totals': {
                'invoiced':        _money(invoiced),
                'paid':            _money(paid_total),
                'balance':         _money(balance),
                'overdue':         _money(overdue),
                'to_invoice':      _money(max(current - invoiced_base, Decimal('0'))),
                'paid_pct_of_contract': float((paid_total / current * 100).quantize(Decimal('0.1'))) if current else None,
            },
            'invoices': [
                {
                    'id': i.pk, 'invoice_number': i.invoice_number, 'fel_number': i.fel_number,
                    'title': i.title, 'issue_date': i.issue_date, 'due_date': i.due_date,
                    'amount': _money(i.amount_gtq), 'tax': _money(i.tax_amount), 'total': _money(i.total_with_tax),
                    'status': 'overdue' if i.is_overdue else i.status,
                    'paid_at': i.paid_at,
                    'milestone_id': i.milestone_id,
                    'has_pending_receipt': ('invoice', i.pk) in pending_receipt_targets,
                }
                for i in invoices
            ],
            'milestones': [
                {
                    'id': m.pk, 'name': m.name, 'amount': _money(m.amount_gtq), 'due_date': m.due_date,
                    'status': m.status, 'paid_at': m.paid_at,
                    'has_pending_receipt': ('milestone', m.pk) in pending_receipt_targets,
                }
                for m in milestones
            ],
            'payments': payments,
            'receipts': PaymentReceiptSerializer(receipts, many=True, context={'request': request}).data,
            'bank_info': {
                'bank_name':            company.bank_name,
                'account_name':         company.bank_account_name,
                'account_number':       company.bank_account_number,
                'account_type':         company.bank_account_type,
                'payment_instructions': company.payment_instructions,
            } if company.bank_account_number or company.payment_instructions else None,
        })


class PaymentReceiptListCreateView(generics.ListCreateAPIView):
    """
    GET  /api/projects/<project_pk>/payment-receipts/   (cliente dueño o equipo)
    POST /api/projects/<project_pk>/payment-receipts/   multipart — solo el cliente o finanzas
    """
    serializer_class   = PaymentReceiptSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [MultiPartParser, FormParser]
    pagination_class   = None

    def get_project(self):
        if not hasattr(self, '_project'):
            self._project = _finance_project(self.kwargs['project_pk'], self.request.user)
        return self._project

    def get_queryset(self):
        return PaymentReceipt.objects.filter(project=self.get_project()).select_related(
            'invoice', 'milestone', 'submitted_by', 'reviewed_by',
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['project'] = self.get_project()
        return ctx

    def perform_create(self, serializer):
        user = self.request.user
        if not (user.is_client or user.role in FINANCE_ROLES):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('No tienes permiso para registrar comprobantes.')
        project = self.get_project()
        receipt = serializer.save(project=project, submitted_by=user)

        if user.is_client:
            target = (f'factura {receipt.invoice.invoice_number}' if receipt.invoice_id
                      else f'hito "{receipt.milestone.name}"' if receipt.milestone_id else 'abono a cuenta')
            notify_team(
                project,
                title=f'💳 Comprobante de pago por verificar — {project.name}',
                body=f'{fmt_gtq(receipt.amount_gtq)} · {receipt.get_method_display()} · {target}',
                notification_type=NotificationType.PAYMENT_RECEIPT,
                object_type='payment_receipt', object_id=receipt.pk, sender=user,
            )


class PaymentReceiptReviewView(APIView):
    """
    POST /api/projects/<project_pk>/payment-receipts/<pk>/review/
    Body: { "action": "confirm" | "reject", "notes": "...", "apply": true }

    apply=true (por defecto) al confirmar: marca como pagada la factura vinculada,
    o el hito vinculado si ya está aprobado por ambas partes.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk, pk):
        if request.user.role not in FINANCE_ROLES and not request.user.is_superuser:
            return Response({'detail': 'Solo administradores y directores de proyecto pueden verificar pagos.'},
                            status=status.HTTP_403_FORBIDDEN)

        receipt = get_object_or_404(
            PaymentReceipt.objects.select_related('project', 'invoice', 'milestone'),
            pk=pk, project_id=project_pk,
        )
        if receipt.status != PaymentReceiptStatus.PENDING:
            return Response({'detail': 'Este comprobante ya fue revisado.'}, status=status.HTTP_400_BAD_REQUEST)

        action = request.data.get('action')
        notes  = (request.data.get('notes') or '').strip()
        if action not in ('confirm', 'reject'):
            return Response({'detail': 'La acción debe ser "confirm" o "reject".'}, status=status.HTTP_400_BAD_REQUEST)
        if action == 'reject' and not notes:
            return Response({'detail': 'Indica el motivo del rechazo para el cliente.'}, status=status.HTTP_400_BAD_REQUEST)

        from apps.projects.models import MilestoneStatus

        applied = []
        receipt.status       = PaymentReceiptStatus.CONFIRMED if action == 'confirm' else PaymentReceiptStatus.REJECTED
        receipt.reviewed_by  = request.user
        receipt.reviewed_at  = timezone.now()
        receipt.review_notes = notes
        receipt.save(update_fields=['status', 'reviewed_by', 'reviewed_at', 'review_notes', 'updated_at'])

        if action == 'confirm' and request.data.get('apply', True) not in (False, 'false', '0'):
            inv = receipt.invoice
            if inv and inv.status not in (InvoiceStatus.PAID, InvoiceStatus.CANCELLED):
                inv.status, inv.paid_at = InvoiceStatus.PAID, timezone.now()
                inv.save(update_fields=['status', 'paid_at', 'updated_at'])
                applied.append(f'Factura {inv.invoice_number} marcada como pagada')
            ms = receipt.milestone
            if ms and ms.status == MilestoneStatus.APPROVED:
                ms.status, ms.paid_at = MilestoneStatus.PAID, timezone.now()
                ms.save(update_fields=['status', 'paid_at', 'updated_at'])
                applied.append(f'Hito "{ms.name}" marcado como pagado')

        if action == 'confirm':
            notify_client(
                receipt.project,
                title='Confirmamos tu pago',
                intro='Verificamos tu comprobante de pago. ¡Gracias!',
                rows=[('Monto', fmt_gtq(receipt.amount_gtq)), ('Método', receipt.get_method_display()),
                      ('Referencia', receipt.reference or '—')],
                badge='Pago confirmado', tab='estado_cuenta', cta_label='Ver estado de cuenta',
                notification_type=NotificationType.PAYMENT_RECEIPT,
                object_type='payment_receipt', object_id=receipt.pk, sender=request.user,
            )
        else:
            notify_client(
                receipt.project,
                title='No pudimos verificar tu comprobante',
                intro=f'Revisamos el comprobante que enviaste y necesitamos que lo revises: {notes}',
                rows=[('Monto', fmt_gtq(receipt.amount_gtq)), ('Referencia', receipt.reference or '—')],
                badge='Acción requerida', tab='estado_cuenta', cta_label='Ir a estado de cuenta',
                notification_type=NotificationType.PAYMENT_RECEIPT,
                object_type='payment_receipt', object_id=receipt.pk, sender=request.user,
            )

        data = PaymentReceiptSerializer(receipt, context={'request': request}).data
        data['applied'] = applied
        return Response(data)
