"""
GET /api/dashboard/summary/

Resumen agregado para el dashboard del ERP: KPIs, salud de proyectos,
flujo de caja, pendientes, operación y comercial. Una sola llamada.
"""
import datetime
from decimal import Decimal, ROUND_HALF_UP

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

FINANCIAL_ROLES = ('admin', 'project_manager')
ZERO = Decimal('0.00')


def _q(value):
    return (value or ZERO).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def _pct(part, whole):
    if not whole:
        return None
    return float((Decimal(part) / Decimal(whole) * 100).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))


class DashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        if user.is_client:
            raise PermissionDenied('Solo disponible para el equipo interno.')

        from apps.communications.views import accessible_projects
        from apps.projects.models import ProjectStatus

        self.today       = timezone.localdate()
        self.can_finance = user.is_superuser or user.role in FINANCIAL_ROLES
        self.projects    = accessible_projects(user)
        self.active      = self.projects.filter(status=ProjectStatus.ACTIVE).select_related('client')
        self.project_ids = list(self.projects.values_list('pk', flat=True))

        health = self._projects_health()
        data = {
            'generated_at':    timezone.now(),
            'can_view_financials': self.can_finance,
            'projects_by_status': self._projects_by_status(),
            'projects_health': health,
            'attention':       self._attention(user),
            'operations':      self._operations(),
        }
        if self.can_finance:
            data['kpis']       = self._kpis(health)
            data['cash_flow']  = self._cash_flow()
            data['commercial'] = self._commercial()
        return Response(data)

    # ── Proyectos ─────────────────────────────────────────────────────────────

    def _projects_by_status(self):
        rows = self.projects.order_by().values('status').annotate(n=Count('pk'))
        return {r['status']: r['n'] for r in rows}

    def _projects_health(self):
        from apps.ledger.services import ProjectPnLService
        from apps.financials.models import Invoice

        overdue_by_project = dict(
            Invoice.objects.filter(
                project__in=self.active,
                status__in=('sent', 'viewed', 'overdue'),
                due_date__lt=self.today,
            ).order_by().values('project').annotate(n=Count('pk')).values_list('project', 'n')
        )

        rows = []
        for p in self.active.prefetch_related('phases'):
            phases   = list(p.phases.all())
            progress = round(sum(1 for ph in phases if ph.status == 'completed') / len(phases) * 100) if phases else 0

            days_left = (p.estimated_end - self.today).days if p.estimated_end else None
            reasons, level = [], 'ok'

            if days_left is not None and days_left < 0 and progress < 100:
                level = 'critical'
                reasons.append(f'Fecha de entrega vencida hace {-days_left} días')
            elif days_left is not None and days_left <= 14 and progress < 80:
                level = 'warning'
                reasons.append(f'Entrega en {days_left} días con {progress}% de avance')

            row = {
                'id':            p.pk,
                'name':          p.name,
                'client_name':   p.client.name if p.client_id else '',
                'progress_pct':  progress,
                'start_date':    p.start_date,
                'estimated_end': p.estimated_end,
                'days_left':     days_left,
            }

            if self.can_finance:
                pnl         = ProjectPnLService(p).get_pnl()
                contract    = pnl['budget_revenue'] or p.total_budget_gtq or ZERO
                budget_cost = pnl['budget_cost']
                actual_cost = pnl['total_direct_cost']
                cost_used   = _pct(actual_cost, budget_cost)

                if cost_used is not None:
                    if cost_used > 100:
                        level = 'critical'
                        reasons.append(f'Costo real supera el presupuesto ({cost_used:.0f}%)')
                    elif cost_used > progress + 15:
                        level = 'critical' if level == 'critical' else 'warning'
                        reasons.append(f'Gasto ({cost_used:.0f}%) va por delante del avance ({progress}%)')

                overdue = overdue_by_project.get(p.pk, 0)
                if overdue:
                    level = 'critical' if level == 'critical' else 'warning'
                    reasons.append(f'{overdue} factura(s) vencida(s)')

                row.update({
                    'contract_value':   _q(contract),
                    'budget_cost':      _q(budget_cost),
                    'actual_cost':      _q(actual_cost),
                    'cost_used_pct':    cost_used,
                    'invoiced':         _q(pnl['gross_revenue']),
                    'invoiced_pct':     _pct(pnl['gross_revenue'], contract),
                    'gross_margin_pct': float(pnl['gross_margin_pct']) if pnl['gross_revenue'] else None,
                })

            row['health']  = level
            row['reasons'] = reasons
            rows.append(row)

        order = {'critical': 0, 'warning': 1, 'ok': 2}
        rows.sort(key=lambda r: (order[r['health']], r['days_left'] if r['days_left'] is not None else 9999))
        return rows

    # ── KPIs financieros ─────────────────────────────────────────────────────

    def _kpis(self, health):
        from apps.financials.models import Invoice
        from apps.ledger.services import ARAgingService

        inv = Invoice.objects.filter(project_id__in=self.project_ids)
        invoiced  = inv.filter(status__in=('sent', 'viewed', 'paid', 'overdue')).aggregate(t=Sum('amount_gtq'))['t']
        collected = inv.filter(status='paid').aggregate(t=Sum('amount_gtq'))['t']

        aging   = ARAgingService(as_of_date=self.today).get_aging()['totals']
        ar_due  = aging['total']
        ar_over = ar_due - aging['current']

        margins = [r['gross_margin_pct'] for r in health if r.get('gross_margin_pct') is not None]
        contract_active = sum((r['contract_value'] for r in health), ZERO)

        return {
            'active_projects':       len(health),
            'at_risk_projects':      sum(1 for r in health if r['health'] != 'ok'),
            'contract_value_active': _q(contract_active),
            'invoiced_total':        _q(invoiced),
            'collected_total':       _q(collected),
            'collection_rate_pct':   _pct(collected or 0, invoiced),
            'ar_outstanding':        _q(ar_due),
            'ar_overdue':            _q(ar_over),
            'avg_gross_margin_pct':  round(sum(margins) / len(margins), 1) if margins else None,
        }

    # ── Flujo de caja ────────────────────────────────────────────────────────

    def _cash_flow(self):
        from apps.projects.models import PaymentMilestone
        from apps.financials.models import Invoice
        from apps.ledger.services import ARAgingService

        pending = PaymentMilestone.objects.filter(
            project_id__in=self.project_ids, due_date__isnull=False,
        ).exclude(status='paid').select_related('project')

        buckets = {'overdue': ZERO, 'd30': ZERO, 'd60': ZERO, 'd90': ZERO}
        upcoming = []
        for m in pending:
            days = (m.due_date - self.today).days
            if days > 90:
                continue
            key = 'overdue' if days < 0 else 'd30' if days <= 30 else 'd60' if days <= 60 else 'd90'
            buckets[key] += m.amount_gtq or ZERO
            upcoming.append({
                'id':           m.pk,
                'name':         m.name,
                'project_id':   m.project_id,
                'project_name': m.project.name,
                'amount':       _q(m.amount_gtq),
                'due_date':     m.due_date,
                'days':         days,
                'status':       m.status,
            })
        upcoming.sort(key=lambda r: r['days'])

        # Tendencia últimos 6 meses: facturado vs cobrado
        start = (self.today.replace(day=1) - datetime.timedelta(days=150)).replace(day=1)
        inv   = Invoice.objects.filter(project_id__in=self.project_ids)
        billed = dict(
            inv.filter(issue_date__gte=start, status__in=('sent', 'viewed', 'paid', 'overdue'))
            .annotate(m=TruncMonth('issue_date')).order_by().values('m')
            .annotate(t=Sum('amount_gtq')).values_list('m', 't')
        )
        paid = dict(
            inv.filter(paid_at__date__gte=start, status='paid')
            .annotate(m=TruncMonth('paid_at')).order_by().values('m')
            .annotate(t=Sum('amount_gtq')).values_list('m', 't')
        )
        paid = {(k.date() if isinstance(k, datetime.datetime) else k): v for k, v in paid.items()}

        trend, cursor = [], start
        for _ in range(6):
            trend.append({
                'month':     cursor.strftime('%Y-%m'),
                'invoiced':  _q(billed.get(cursor)),
                'collected': _q(paid.get(cursor)),
            })
            cursor = (cursor + datetime.timedelta(days=32)).replace(day=1)

        aging = ARAgingService(as_of_date=self.today).get_aging()['totals']

        return {
            'milestones_buckets': {k: _q(v) for k, v in buckets.items()},
            'upcoming_milestones': upcoming[:8],
            'ar_aging':           {k: _q(v) for k, v in aging.items()},
            'monthly_trend':      trend,
        }

    # ── Requiere atención ────────────────────────────────────────────────────

    def _attention(self, user):
        from apps.documents.models import RFI, PunchItem, Submittal
        from apps.change_orders.models import ChangeOrder
        from apps.projects.models import PaymentMilestone
        from apps.financials.models import Expense
        from apps.communications.models import Notification, NotificationType

        ids = self.project_ids
        rfis   = RFI.objects.filter(project_id__in=ids, status__in=('open', 'in_review'))
        punch  = PunchItem.objects.filter(project_id__in=ids, status__in=('open', 'in_progress'))
        cos    = ChangeOrder.objects.filter(project_id__in=ids, status__in=('submitted', 'in_review'))
        subs   = Submittal.objects.filter(project_id__in=ids, status__in=('submitted', 'in_review', 'resubmit'))
        miles  = PaymentMilestone.objects.filter(project_id__in=ids, status__in=('evidence_submitted', 'awaiting_approval', 'disputed'))
        from apps.selections.models import Selection
        sel_overdue    = Selection.objects.filter(project_id__in=ids, status='open', due_date__lt=self.today)
        sel_to_confirm = Selection.objects.filter(project_id__in=ids, status='selected')
        from apps.handover.models import WarrantyClaim
        claims_open    = WarrantyClaim.objects.filter(project_id__in=ids, status__in=('submitted', 'in_review', 'scheduled'))

        counts = {
            'rfis_open':              rfis.count(),
            'rfis_overdue':           rfis.filter(due_date__lt=self.today).count(),
            'punch_open':             punch.count(),
            'punch_overdue':          punch.filter(due_date__lt=self.today).count(),
            'change_orders_pending':  cos.count(),
            'submittals_pending':     subs.count(),
            'milestones_pending':     miles.count(),
            'selections_overdue':     sel_overdue.count(),
            'selections_to_confirm':  sel_to_confirm.count(),
            'warranty_open':          claims_open.count(),
            'unread_messages': Notification.objects.filter(
                recipient=user, is_read=False,
                notification_type=NotificationType.MESSAGE_RECEIVED,
            ).count(),
        }
        if self.can_finance:
            from apps.financials.models import PaymentReceipt
            counts['expenses_pending'] = Expense.objects.filter(
                Q(project_id__in=ids) | Q(project__isnull=True), status='pending',
            ).count()
            counts['receipts_pending'] = PaymentReceipt.objects.filter(
                project_id__in=ids, status='pending',
            ).count()

        items = []
        for r in rfis.filter(due_date__lt=self.today).select_related('project').order_by('due_date')[:5]:
            items.append({'kind': 'rfi', 'title': f'RFI #{r.number}: {r.subject}', 'project_id': r.project_id,
                          'project_name': r.project.name, 'date': r.due_date, 'overdue': True})
        for c in cos.select_related('project').order_by('submitted_at')[:5]:
            items.append({'kind': 'change_order', 'title': f'Orden de cambio #{c.number}: {c.title}',
                          'project_id': c.project_id, 'project_name': c.project.name,
                          'date': c.submitted_at.date() if c.submitted_at else None, 'overdue': False})
        for m in miles.select_related('project').order_by('due_date')[:5]:
            items.append({'kind': 'milestone', 'title': f'Hito: {m.name} ({m.get_status_display()})',
                          'project_id': m.project_id, 'project_name': m.project.name,
                          'date': m.due_date, 'overdue': bool(m.due_date and m.due_date < self.today)})
        for p in punch.filter(due_date__lt=self.today).select_related('project').order_by('due_date')[:5]:
            items.append({'kind': 'punch', 'title': f'Punch #{p.number}: {p.description[:80]}',
                          'project_id': p.project_id, 'project_name': p.project.name,
                          'date': p.due_date, 'overdue': True})

        for wc in claims_open.filter(status='submitted').select_related('project').order_by('-urgency', 'created_at')[:5]:
            items.append({'kind': 'warranty', 'title': f'Garantía G-{wc.number:03d}: {wc.title}',
                          'project_id': wc.project_id, 'project_name': wc.project.name,
                          'date': wc.created_at.date(), 'overdue': wc.urgency == 'urgent'})
        for sl in sel_overdue.select_related('project').order_by('due_date')[:5]:
            items.append({'kind': 'selection', 'title': f'Acabado sin elegir: {sl.title}',
                          'project_id': sl.project_id, 'project_name': sl.project.name,
                          'date': sl.due_date, 'overdue': True})

        if self.can_finance:
            from apps.financials.models import PaymentReceipt
            for r in PaymentReceipt.objects.filter(project_id__in=ids, status='pending').select_related('project').order_by('created_at')[:5]:
                items.append({'kind': 'receipt', 'title': f'Comprobante de pago Q {r.amount_gtq:,.2f} por verificar',
                              'project_id': r.project_id, 'project_name': r.project.name,
                              'date': r.payment_date, 'overdue': False})

        items.sort(key=lambda i: (not i['overdue'], i['date'] or datetime.date.max))
        return {'counts': counts, 'items': items[:12]}

    # ── Operación ────────────────────────────────────────────────────────────

    def _operations(self):
        from apps.workers.models import WorkLog
        from apps.inventory.models import Product
        from django.db.models import F

        week_start = self.today - datetime.timedelta(days=self.today.weekday())
        logs = WorkLog.objects.filter(project_id__in=self.project_ids, date__gte=week_start, date__lte=self.today)
        agg  = logs.aggregate(reg=Sum('regular_hours'), ot=Sum('overtime_hours'),
                              workers=Count('worker', distinct=True))

        hours_by_project = list(
            logs.order_by().values('project_id', 'project__name')
            .annotate(hours=Sum('regular_hours') + Sum('overtime_hours'))
            .order_by('-hours')[:6]
        )

        low = Product.objects.filter(is_active=True, min_stock_alert__gt=0,
                                     stock_quantity__lte=F('min_stock_alert'))
        return {
            'week_start':       week_start,
            'hours_week':       float((agg['reg'] or 0) + (agg['ot'] or 0)),
            'overtime_week':    float(agg['ot'] or 0),
            'workers_week':     agg['workers'] or 0,
            'hours_by_project': [
                {'project_id': r['project_id'], 'project_name': r['project__name'], 'hours': float(r['hours'] or 0)}
                for r in hours_by_project
            ],
            'low_stock_count':  low.count(),
            'low_stock_items':  [
                {'id': p.pk, 'name': p.name, 'stock': float(p.stock_quantity),
                 'min': float(p.min_stock_alert), 'unit': p.unit}
                for p in low.order_by('stock_quantity')[:5]
            ],
        }

    # ── Comercial ────────────────────────────────────────────────────────────

    def _commercial(self):
        from apps.crm.models import Lead
        from apps.projects.models import Quote

        since = timezone.now() - datetime.timedelta(days=90)
        active = Lead.objects.filter(status='active')
        won    = Lead.objects.filter(status='won', updated_at__gte=since).count()
        lost   = Lead.objects.filter(status='lost', updated_at__gte=since).count()

        quotes = Quote.objects.all()
        return {
            'leads_active':        active.count(),
            'leads_hot':           active.filter(lead_tier='hot').count(),
            'pipeline_value':      _q(active.aggregate(t=Sum('estimated_value_gtq'))['t']),
            'leads_won_90d':       won,
            'leads_lost_90d':      lost,
            'win_rate_pct':        _pct(won, won + lost),
            'quotes_sent_open':    quotes.filter(status='sent').count(),
            'quotes_approved_90d': quotes.filter(status='approved', decided_at__gte=since).count(),
            'quotes_rejected_90d': quotes.filter(status='rejected', decided_at__gte=since).count(),
        }
