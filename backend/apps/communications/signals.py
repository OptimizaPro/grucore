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
