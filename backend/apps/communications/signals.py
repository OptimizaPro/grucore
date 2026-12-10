from django.contrib.auth import get_user_model
from django.db.models import Q
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import NotificationType, ProjectMessage, create_notification


def _internal_recipients(project, exclude_user):
    """PM del proyecto + administradores activos (sin duplicados, sin el autor)."""
    User = get_user_model()
    q = Q(role='admin') | Q(is_superuser=True)
    if project.project_manager_id:
        q |= Q(pk=project.project_manager_id)
    return (
        User.objects.filter(q, is_active=True)
        .exclude(role='client_portal')
        .exclude(pk=getattr(exclude_user, 'pk', None))
        .distinct()
    )


@receiver(post_save, sender=ProjectMessage)
def notify_team_on_client_message(sender, instance, created, **kwargs):
    if not created or not instance.author or not instance.author.is_client:
        return

    project = instance.project
    preview = instance.body if len(instance.body) <= 200 else instance.body[:197] + '…'
    for recipient in _internal_recipients(project, instance.author):
        create_notification(
            recipient=recipient,
            sender=instance.author,
            notification_type=NotificationType.MESSAGE_RECEIVED,
            title=f'Nuevo mensaje de {instance.author} — {project.name}',
            body=preview,
            project=project,
            object_type='project_message',
            object_id=instance.pk,
        )


# ─── Avisos al cliente ────────────────────────────────────────────────────────

@receiver(post_save, sender=ProjectMessage)
def notify_client_on_team_message(sender, instance, created, **kwargs):
    """Mensaje del equipo → notificación + email al cliente (con anti-spam de 30 min)."""
    if not created or not instance.author or instance.author.is_client:
        return
    from .client_notify import notify_client

    preview = instance.body if len(instance.body) <= 300 else instance.body[:297] + '…'
    notify_client(
        instance.project,
        title=f'Nuevo mensaje de {instance.author}',
        intro=preview,
        tab='messages', cta_label='Responder en el portal',
        notification_type=NotificationType.MESSAGE_RECEIVED,
        object_type='project_message', object_id=instance.pk, sender=instance.author,
    )


_CLIENT_VISIBLE_INVOICE = ('sent', 'viewed', 'overdue', 'paid')


def _on_invoice_pre_save(sender, instance, **kwargs):
    instance._previous_status = (
        sender.objects.filter(pk=instance.pk).values_list('status', flat=True).first()
        if instance.pk else None
    )


def _on_invoice_post_save(sender, instance, created, **kwargs):
    """Factura pasa a 'enviada' → aviso al cliente."""
    previous = getattr(instance, '_previous_status', None)
    if instance.status != 'sent' or previous in _CLIENT_VISIBLE_INVOICE or not instance.project_id:
        return
    from .client_notify import notify_client, fmt_gtq, fmt_date

    notify_client(
        instance.project,
        title=f'Nueva factura {instance.invoice_number}',
        intro=f'Emitimos la factura "{instance.title}". Puedes verla junto a tu estado de cuenta en el portal.',
        rows=[
            ('Factura', instance.invoice_number + (f' · FEL {instance.fel_number}' if instance.fel_number else '')),
            ('Total (IVA incl.)', fmt_gtq(instance.total_with_tax)),
            ('Vence', fmt_date(instance.due_date)),
        ],
        badge='Nueva factura',
        tab='estado_cuenta', cta_label='Ver estado de cuenta',
        notification_type=NotificationType.INVOICE_ISSUED,
        object_type='invoice', object_id=instance.pk,
    )


from django.db.models.signals import pre_save  # noqa: E402

pre_save.connect(_on_invoice_pre_save, sender='financials.Invoice', dispatch_uid='invoice_prev_status')
post_save.connect(_on_invoice_post_save, sender='financials.Invoice', dispatch_uid='invoice_notify_client')
