"""
Avisos al cliente (email + notificación en el portal) y al equipo interno.

Uso:
    from apps.communications.client_notify import notify_client, notify_team

    notify_client(
        project,
        notification_type=NotificationType.SYSTEM,
        title='Hito listo para tu firma',
        intro='La constructora completó el hito …',
        rows=[('Hito', m.name), ('Monto', fmt_gtq(m.amount_gtq))],
        tab='milestones',
        cta_label='Revisar y firmar',
    )

Los emails se envían después del commit de la transacción y nunca rompen la
petición que los dispara (errores → log).
"""
import logging
from datetime import timedelta
from decimal import Decimal
from html import escape

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.utils import timezone

from .models import Notification, NotificationType, create_notification

logger = logging.getLogger(__name__)

# Mismo tipo + proyecto dentro de esta ventana → solo notificación en portal, sin email.
EMAIL_THROTTLE = {
    NotificationType.MESSAGE_RECEIVED: timedelta(minutes=30),
}


# ─── Helpers ──────────────────────────────────────────────────────────────────

def fmt_gtq(value) -> str:
    return f'Q {Decimal(value or 0):,.2f}'


def fmt_date(d) -> str:
    if not d:
        return '—'
    months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    return f'{d.day} {months[d.month - 1]} {d.year}'


def portal_url(project=None, tab: str | None = None) -> str:
    base = getattr(settings, 'FRONTEND_URL', 'http://localhost:3000').rstrip('/')
    params = []
    if project is not None:
        params.append(f'project={project.pk}')
    if tab:
        params.append(f'tab={tab}')
    return f'{base}/portal/dashboard' + (f'?{"&".join(params)}' if params else '')


def erp_project_url(project) -> str:
    base = getattr(settings, 'FRONTEND_URL', 'http://localhost:3000').rstrip('/')
    return f'{base}/erp/proyectos/{project.pk}'


def _company():
    try:
        from apps.core.models import CompanySettings
        return CompanySettings.objects.get_or_create(pk=1)[0]
    except Exception:  # pragma: no cover - tabla aún sin migrar
        return None


def client_recipient(project):
    """(user | None, email | None) del cliente del proyecto."""
    client = getattr(project, 'client', None)
    if client is None:
        return None, None
    user = client.portal_user if client.portal_user_id and client.portal_user.is_active else None
    email = (user.email if user and user.email else None) or (client.email or None)
    return user, email


def team_recipients(project, exclude_user=None):
    """PM del proyecto + administradores activos."""
    from django.contrib.auth import get_user_model
    from django.db.models import Q

    User = get_user_model()
    q = Q(role='admin') | Q(is_superuser=True)
    if project.project_manager_id:
        q |= Q(pk=project.project_manager_id)
    qs = User.objects.filter(q, is_active=True).exclude(role='client_portal').distinct()
    if exclude_user is not None:
        qs = qs.exclude(pk=exclude_user.pk)
    return qs


# ─── Render ───────────────────────────────────────────────────────────────────

def render_email(*, heading: str, intro: str, project=None, badge: str = '',
                 rows=None, sections_html: str = '', cta_label: str = '', cta_url: str = '',
                 footer_note: str = '') -> tuple[str, str]:
    """Devuelve (html, texto plano). Todo el texto de entrada se escapa."""
    company = _company()
    company_name = escape(company.name if company and company.name else 'Grucore')
    rows = rows or []

    rows_html = ''.join(
        f'<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;">{escape(str(k))}</td>'
        f'<td style="padding:6px 0;color:#111827;font-size:13px;font-weight:600;text-align:right;">{escape(str(v))}</td></tr>'
        for k, v in rows
    )
    table = (
        f'<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8f8f8;border:1px solid #e5e7eb;'
        f'border-radius:8px;padding:12px 16px;margin:16px 0;">{rows_html}</table>'
        if rows else ''
    )
    cta = (
        f'<a href="{escape(cta_url)}" style="display:block;text-align:center;background:#FF6B35;color:#ffffff;'
        f'text-decoration:none;font-weight:700;font-size:14px;padding:14px 28px;border-radius:8px;margin:24px 0 0;">'
        f'{escape(cta_label)}</a>'
        if cta_label and cta_url else ''
    )
    project_line = f'Portal de cliente — {escape(project.name)}' if project else 'Portal de cliente'
    badge_html = (
        f'<span style="display:inline-block;background:#FF6B35;color:#fff;font-size:11px;font-weight:700;'
        f'padding:3px 10px;border-radius:20px;margin-bottom:16px;">{escape(badge)}</span>'
        if badge else ''
    )
    footer = escape(footer_note) if footer_note else (
        f'Recibes este correo porque eres cliente de {company_name}. '
        f'Puedes desactivar los avisos en Configuración → Preferencias dentro del portal.'
    )

    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:'Helvetica Neue',Arial,sans-serif;background:#f5f5f5;margin:0;padding:24px;">
  <div style="background:#ffffff;border-radius:12px;max-width:560px;margin:0 auto;overflow:hidden;">
    <div style="background:#131D28;padding:28px 32px;">
      <h1 style="color:#FF6B35;font-size:20px;margin:0 0 4px;">{company_name}</h1>
      <p style="color:#8A95A5;font-size:13px;margin:0;">{project_line}</p>
    </div>
    <div style="padding:28px 32px;">
      {badge_html}
      <p style="font-size:16px;color:#111827;font-weight:600;margin:0 0 8px;">{escape(heading)}</p>
      <p style="font-size:14px;color:#4b5563;line-height:1.5;margin:0;">{escape(intro)}</p>
      {table}
      {sections_html}
      {cta}
    </div>
    <div style="padding:16px 32px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:11px;color:#9ca3af;text-align:center;">
      {footer}
    </div>
  </div>
</body></html>"""

    plain = '\n'.join(
        [heading, '', intro, '']
        + [f'{k}: {v}' for k, v in rows]
        + ([f'\n{cta_label}: {cta_url}'] if cta_url else [])
    )
    return html, plain


# ─── Envío ────────────────────────────────────────────────────────────────────

def send_email(to: str, subject: str, html: str, plain: str) -> bool:
    if not to:
        return False
    try:
        msg = EmailMultiAlternatives(
            subject=subject,
            body=plain,
            from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', 'noreply@grucore.com'),
            to=[to],
        )
        msg.attach_alternative(html, 'text/html')
        msg.send(fail_silently=False)
        return True
    except Exception:
        logger.exception('Error enviando email a %s (%s)', to, subject)
        return False


def _throttled(user, project, notification_type) -> bool:
    window = EMAIL_THROTTLE.get(notification_type)
    if not window or user is None:
        return False
    return Notification.objects.filter(
        recipient=user, project=project, notification_type=notification_type,
        created_at__gte=timezone.now() - window,
    ).exists()


def notify_client(project, *, title: str, intro: str,
                  notification_type=NotificationType.SYSTEM,
                  rows=None, tab: str | None = None, cta_label: str = 'Ver en el portal',
                  badge: str = '', object_type: str = '', object_id=None, sender=None,
                  email: bool = True):
    """Notificación en el portal + email (si el cliente lo tiene activado)."""
    user, address = client_recipient(project)
    throttled = _throttled(user, project, notification_type)

    if user is not None:
        create_notification(
            recipient=user, sender=sender, notification_type=notification_type,
            title=title, body=intro, project=project,
            object_type=object_type, object_id=object_id,
        )

    if not email or throttled or not address:
        return
    if user is not None and not getattr(user, 'email_notifications', True):
        return

    html, plain = render_email(
        heading=title, intro=intro, project=project, badge=badge, rows=rows,
        cta_label=cta_label, cta_url=portal_url(project, tab),
    )
    subject = f'{title} — {project.name}'
    transaction.on_commit(lambda: send_email(address, subject, html, plain))


def notify_team(project, *, title: str, body: str,
                notification_type=NotificationType.SYSTEM,
                object_type: str = '', object_id=None, sender=None):
    """Notificación interna (campana del ERP) para admins + PM del proyecto."""
    for recipient in team_recipients(project, exclude_user=sender):
        create_notification(
            recipient=recipient, sender=sender, notification_type=notification_type,
            title=title, body=body, project=project,
            object_type=object_type, object_id=object_id,
        )
