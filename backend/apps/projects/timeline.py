"""
GET /api/projects/<project_pk>/timeline/

Cronograma del proyecto para el portal y el ERP: fases con fechas y avance,
hitos de pago, decisiones de acabados, reuniones con el cliente, la fecha de
entrega ajustada por órdenes de cambio y un resumen de "qué viene" (14 días).
"""
from datetime import timedelta

from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import MilestoneStatus, ProjectStatus

UPCOMING_DAYS = 14


class ProjectTimelineView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, project_pk):
        from .views import _assert_project_access
        from apps.change_orders.models import ChangeOrderStatus

        project = _assert_project_access(project_pk, request.user)
        today   = timezone.localdate()
        horizon = today + timedelta(days=UPCOMING_DAYS)

        # ── Fases ────────────────────────────────────────────────────────────
        phases = list(
            project.phases.annotate(
                tasks_total=Count('phase_tasks', filter=~Q(phase_tasks__status='cancelled')),
                tasks_done=Count('phase_tasks', filter=Q(phase_tasks__status='done')),
            ).order_by('order', 'start_date', 'pk')
        )
        phase_rows = []
        for ph in phases:
            if ph.status == ProjectStatus.COMPLETED:
                pct = 100
            elif ph.tasks_total:
                pct = round(ph.tasks_done / ph.tasks_total * 100)
            else:
                pct = 0
            late = bool(ph.end_date and ph.end_date < today and ph.status != ProjectStatus.COMPLETED)
            phase_rows.append({
                'id': ph.pk, 'name': ph.name, 'status': ph.status, 'status_display': ph.get_status_display(),
                'start_date': ph.start_date, 'end_date': ph.end_date, 'progress_pct': pct,
                'tasks_total': ph.tasks_total, 'tasks_done': ph.tasks_done, 'is_late': late,
            })

        # ── Fecha de entrega ajustada por órdenes de cambio aprobadas ───────
        days_added = (
            project.change_orders.filter(status=ChangeOrderStatus.APPROVED)
            .aggregate(d=Sum('schedule_days_impact'))['d'] or 0
        )
        adjusted_end = project.estimated_end + timedelta(days=days_added) if project.estimated_end else None

        # ── Hitos ────────────────────────────────────────────────────────────
        milestones = [
            {'id': m.pk, 'name': m.name, 'due_date': m.due_date, 'status': m.status,
             'status_display': m.get_status_display(), 'amount': m.amount_gtq}
            for m in project.milestones.order_by('due_date', 'order', 'pk')
        ]

        # ── Acabados (sin borradores) ────────────────────────────────────────
        selections = []
        if hasattr(project, 'selections'):
            selections = [
                {'id': s.pk, 'title': s.title, 'due_date': s.due_date, 'status': s.status,
                 'status_display': s.get_status_display()}
                for s in project.selections.exclude(status__in=('draft', 'cancelled')).order_by('due_date', 'pk')
            ]

        # ── Reuniones con el cliente ─────────────────────────────────────────
        meetings = []
        try:
            from apps.scheduling.models import Event
            evs = Event.objects.filter(project=project, is_client_meeting=True,
                                       start_datetime__date__gte=today - timedelta(days=60)).order_by('start_datetime')
            if hasattr(Event, 'status'):
                evs = evs.exclude(status='cancelled')
            meetings = [
                {'id': e.pk, 'title': e.title, 'start': e.start_datetime, 'end': e.end_datetime, 'location': e.location}
                for e in evs[:50]
            ]
        except Exception:  # pragma: no cover - app de agenda opcional
            meetings = []

        # ── Próximos 14 días ─────────────────────────────────────────────────
        upcoming = []

        def add(date, kind, title, detail='', action=False):
            if date and today <= date <= horizon:
                upcoming.append({'date': date, 'kind': kind, 'title': title, 'detail': detail, 'action_required': action})

        for ph in phase_rows:
            if ph['status'] != ProjectStatus.COMPLETED:
                add(ph['start_date'], 'phase_start', f'Inicia: {ph["name"]}')
                add(ph['end_date'], 'phase_end', f'Termina: {ph["name"]}', f'{ph["progress_pct"]}% de avance')
        for m in milestones:
            if m['status'] != MilestoneStatus.PAID:
                add(m['due_date'], 'milestone', f'Hito de pago: {m["name"]}', m['status_display'],
                    action=m['status'] == MilestoneStatus.AWAITING_APPROVAL)
        for s in selections:
            if s['status'] == 'open':
                add(s['due_date'], 'selection', f'Elegir acabado: {s["title"]}', 'Decisión pendiente', action=True)
        for e in meetings:
            add(timezone.localtime(e['start']).date(), 'meeting', e['title'],
                timezone.localtime(e['start']).strftime('%H:%M'))
        if adjusted_end:
            add(adjusted_end, 'handover', 'Entrega estimada del proyecto')
        upcoming.sort(key=lambda x: (x['date'], not x['action_required']))

        # Selecciones vencidas → también "requiere acción"
        overdue_actions = [
            {'date': s['due_date'], 'kind': 'selection', 'title': f'Elegir acabado: {s["title"]}',
             'detail': 'Fecha límite vencida', 'action_required': True}
            for s in selections if s['status'] == 'open' and s['due_date'] and s['due_date'] < today
        ]

        dated = [d for ph in phase_rows for d in (ph['start_date'], ph['end_date']) if d]
        dated += [d for d in (project.start_date, adjusted_end, project.estimated_end) if d]
        dated += [m['due_date'] for m in milestones if m['due_date']]

        return Response({
            'today': today,
            'project': {
                'id': project.pk, 'name': project.name, 'status': project.status,
                'start_date': project.start_date, 'estimated_end': project.estimated_end,
                'adjusted_end': adjusted_end, 'schedule_days_added': days_added,
                'actual_end': project.actual_end, 'progress_pct': project.progress_percentage,
                'days_to_end': (adjusted_end - today).days if adjusted_end else None,
            },
            'range': {'start': min(dated) if dated else None, 'end': max(dated) if dated else None},
            'phases': phase_rows,
            'milestones': milestones,
            'selections': selections,
            'meetings': meetings,
            'upcoming': overdue_actions + upcoming,
        })
