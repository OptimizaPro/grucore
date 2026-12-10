from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver

from .models import Document


@receiver(post_delete, sender=Document, dispatch_uid='document_delete_file')
def delete_document_file(sender, instance, **kwargs):
    """Borra el archivo del storage al eliminar el documento (también en cascada, p. ej. al borrar el proyecto)."""
    if instance.file:
        f = instance.file
        transaction.on_commit(lambda: f.storage.delete(f.name))
