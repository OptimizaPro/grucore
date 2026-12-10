"""
Resumen semanal para clientes: avance, bitácora y fotos de la semana,
próximos pagos, pendientes de firma y saldo.
"""
import logging
from datetime import timedelta
from decimal import Decimal
from html import escape

from django.utils import timezone

from .client_notify import (
    client_recipient, fmt_date, fmt_gtq, portal_url, render_email, send_email,
)
from .models import NotificationType, create_notification

logger = logging.getLogger(__name__)


def build_project_digest(project, today=None):
    """Devuelve dict con los datos del resumen, o None si no hay nada que contar."""
    from apps.change_orders.models import ChangeOrderStatus
    from apps.financials.models import Invoice
    from apps.projects.models import MilestoneStatus, ProgressPhoto

    today = today or timezone.localdate()
    since = today - timedelta(days=7)

    updates = list(project.progress_updates.filter(date__gt=since, date__lte=today).order_by('-date'))
    photos  = ProgressPhoto.objects.filter(update__project=project, uploaded_at__date__gt=since).count()
    docs    = project.documents.filter(visible_to_client=True, created_at__date__gt=since).count()

    upcoming = list(
        project.milestones.filter(due_date__gte=today, due_date__lte=today + timedelta(days=14))
        .exclude(status=MilestoneStatus.PAID).order_by('due_date')[:5]
    )
    to_sign_milestones = project.milestones.filter(
        status=MilestoneStatus.AWAITING_APPROVAL, approval__client_approved_at__isnull=True,
    ).count()
    to_sign_cos = project.change_orders.filter(
        status=ChangeOrderStatus.IN_REVIEW,
        approval__company_approved_at__isnull=False, approval__client_approved_at__isnull=True,
    ).count()

    selections_open = project.selections.filter(status='open').count() if hasattr(project, 'selections') else 0

    unpaid = [
        i for i in Invoice.objects.filter(project=project, status__in=('sent', 'viewed', 'overdue'))
    ]
    balance = sum((i.total_with_tax for i in unpaid), Decimal('0'))
    overdue = sum((i.total_with_tax for i in unpaid if i.is_overdue), Decimal('0'))

    has_news = updates or photos or docs or upcoming or to_sign_milestones or to_sign_cos or balance or selections_open
    if not has_news:
        return None

    return {
        'progress':           project.progress_percentage,
        'updates':            updates,
        'photos':             photos,
        'documents':          docs,
        'upcoming':           upcoming,
        'to_sign_milestones': to_sign_milestones,
        'to_sign_cos':        to_sign_cos,
        'selections_open':    selections_open,
        'balance':            balance,
        'overdue':            overdue,
        'since':              since,
        'today':              today,
    }


def _section(title, inner):
    return (
        f'<p style="font-size:12px;font-weight:700;color:#111827;text-transform:uppercase;letter-spacing:.5px;'
        f'margin:24px 0 8px;">{escape(title)}</p>{inner}'
    )


def render_digest(project, d):
    parts = []

    pending = d['to_sign_milestones'] + d['to_sign_cos'] + d['selections_open']
    if pending:
        items = []
        if d['to_sign_milestones']:
            items.append(f'{d["to_sign_milestones"]} hito(s) de pago esperando tu firma')
        if d['to_sign_cos']:
            items.append(f'{d["to_sign_cos"]} orden(es) de cambio esperando tu aprobación')
        if d['selections_open']:
            items.append(f'{d["selections_open"]} acabado(s) por elegir')
        parts.append(
            '<div style="background:#FFF4EF;border:1px solid #FFD3C0;border-radius:8px;padding:12px 16px;margin:16px 0;">'
            '<p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#C2410C;">Requiere tu atención</p>'
            + ''.join(f'<p style="margin:0;font-size:13px;color:#7C2D12;">• {escape(t)}</p>' for t in items)
            + '</div>'
        )

    if d['updates']:
        rows = []
        for u in d['updates'][:4]:
            acts = [a.get('description') or a.get('name') or '' for a in (u.activities or []) if isinstance(a, dict)]
            acts = [a for a in acts if a] or ([u.notes[:140]] if u.notes else [])
            text = '; '.join(acts[:3]) or 'Registro de obra'
            rows.append(
                f'<tr><td style="padding:6px 8px 6px 0;color:#6b7280;font-size:12px;white-space:nowrap;vertical-align:top;">'
                f'{escape(fmt_date(u.date))}</td>'
                f'<td style="padding:6px 0;color:#111827;font-size:13px;">{escape(text)}</td></tr>'
            )
        parts.append(_section('Esta semana en tu obra', f'<table width="100%" cellpadding="0" cellspacing="0">{"".join(rows)}</table>'))

    if d['upcoming']:
        rows = ''.join(
            f'<tr><td style="padding:6px 0;color:#111827;font-size:13px;">{escape(m.name)}</td>'
            f'<td style="padding:6px 0;color:#6b7280;font-size:12px;text-align:center;">{escape(fmt_date(m.due_date))}</td>'
            f'<td style="padding:6px 0;color:#111827;font-size:13px;font-weight:600;text-align:right;">{escape(fmt_gtq(m.amount_gtq))}</td></tr>'
            for m in d['upcoming']
        )
        parts.append(_section('Próximos pagos (14 días)', f'<table width="100%" cellpadding="0" cellspacing="0">{rows}</table>'))

    rows = [
        ('Avance del proyecto', f'{d["progress"]}%'),
        ('Registros de bitácora', str(len(d['updates']))),
        ('Fotos nuevas', str(d['photos'])),
    ]
    if d['documents']:
        rows.append(('Documentos nuevos', str(d['documents'])))
    if d['balance']:
        rows.append(('Saldo pendiente', fmt_gtq(d['balance'])))
    if d['overdue']:
        rows.append(('De ello vencido', fmt_gtq(d['overdue'])))

    html, plain = render_email(
        heading=f'Resumen semanal de tu proyecto',
        intro=f'Esto es lo que pasó en "{project.name}" del {fmt_date(d["since"] + timedelta(days=1))} al {fmt_date(d["today"])}.',
        project=project,
        badge='Resumen semanal',
        rows=rows,
        sections_html=''.join(parts),
        cta_label='Ver avance y fotos en el portal',
        cta_url=portal_url(project, 'progress'),
    )
    return html, plain


def send_weekly_digests(dry_run=False, project_id=None, today=None):
    """Envía el resumen a cada cliente con proyecto activo. Devuelve estadísticas."""
    from apps.projects.models import Project, ProjectStatus

    qs = Project.objects.filter(status=ProjectStatus.ACTIVE).select_related('client__portal_user')
    if project_id:
        qs = qs.filter(pk=project_id)

    stats = {'projects': 0, 'sent': 0, 'skipped_no_news': 0, 'skipped_no_email': 0, 'skipped_opt_out': 0}
    for project in qs:
        stats['projects'] += 1
        user, address = client_recipient(project)
        if not address:
            stats['skipped_no_email'] += 1
            continue
        if user is not None and not getattr(user, 'weekly_digest', True):
            stats['skipped_opt_out'] += 1
            continue
        data = build_project_digest(project, today=today)
        if data is None:
            stats['skipped_no_news'] += 1
            continue

        html, plain = render_digest(project, data)
        if dry_run:
            stats['sent'] += 1
            stats.setdefault('preview', []).append({'project': project.name, 'to': address, 'html': html})
            continue

        if send_email(address, f'Resumen semanal — {project.name}', html, plain):
            stats['sent'] += 1
            if user is not None:
                create_notification(
                    recipient=user, notification_type=NotificationType.WEEKLY_DIGEST,
                    title='Resumen semanal enviado a tu correo',
                    body=f'Avance {data["progress"]}% · {len(data["updates"])} registros · {data["photos"]} fotos',
                    project=project, object_type='weekly_digest',
                )
    logger.info('Resumen semanal: %s', {k: v for k, v in stats.items() if k != 'preview'})
    return stats
