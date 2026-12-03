"""
import_supabase_assets
─────────────────────
Lista todos los objetos de imagen en el bucket de Supabase S3 y crea
registros MediaAsset en la BD para los que aún no existan.

Uso:
    python manage.py import_supabase_assets
    python manage.py import_supabase_assets --prefix assets/     # solo carpeta assets/
    python manage.py import_supabase_assets --dry-run            # simular sin escribir
"""

import os
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'}


def _get_s3_client():
    import boto3
    opts = settings.STORAGES['default']['OPTIONS']
    return boto3.client(
        's3',
        endpoint_url=opts['endpoint_url'],
        aws_access_key_id=opts['access_key'],
        aws_secret_access_key=opts['secret_key'],
        region_name=opts.get('region_name', 'us-east-1'),
    )


class Command(BaseCommand):
    help = 'Importa imágenes existentes en Supabase como registros MediaAsset.'

    def add_arguments(self, parser):
        parser.add_argument('--prefix',  type=str, default='', help='Prefijo/carpeta a filtrar (ej: assets/).')
        parser.add_argument('--dry-run', action='store_true',  help='Muestra qué se importaría sin escribir en BD.')

    def handle(self, *args, **options):
        from apps.media_assets.models import MediaAsset

        if not getattr(settings, 'USE_S3', False):
            self.stdout.write(self.style.ERROR('USE_S3 no está activo. Este comando solo funciona en producción.'))
            return

        prefix  = options['prefix']
        dry_run = options['dry_run']

        opts       = settings.STORAGES['default']['OPTIONS']
        bucket     = opts['bucket_name']
        domain     = opts.get('custom_domain', '')

        self.stdout.write(f'\nBucket: {bucket}  prefix: "{prefix or "(raíz)"}"')
        if dry_run:
            self.stdout.write(self.style.WARNING('  [DRY RUN — no se escribirá en BD]\n'))

        client = _get_s3_client()

        # Listar objetos con paginación
        paginator = client.get_paginator('list_objects_v2')
        pages     = paginator.paginate(Bucket=bucket, Prefix=prefix)

        created = skipped = errors = 0

        for page in pages:
            for obj in page.get('Contents', []):
                key = obj['Key']
                ext = os.path.splitext(key)[1].lower()

                if ext not in IMAGE_EXTENSIONS:
                    continue

                # ¿Ya existe un MediaAsset con este path?
                if MediaAsset.objects.filter(file=key).exists():
                    self.stdout.write(f'  SKIP  {key}')
                    skipped += 1
                    continue

                if dry_run:
                    self.stdout.write(f'  WOULD CREATE  {key}')
                    created += 1
                    continue

                try:
                    # Crear el registro apuntando al archivo ya existente en S3
                    # Sin re-subir: asignamos el path directamente al ImageField
                    asset = MediaAsset(
                        name=os.path.basename(key),
                        context=_guess_context(key),
                    )
                    # Asignar el path S3 directamente (sin re-upload)
                    asset.file.name = key
                    asset.save()
                    self.stdout.write(self.style.SUCCESS(f'  CREATE  {key}'))
                    created += 1
                except Exception as exc:
                    self.stdout.write(self.style.ERROR(f'  ERROR   {key}: {exc}'))
                    errors += 1

        self.stdout.write('')
        self.stdout.write(f'Creados: {created}  |  Omitidos: {skipped}  |  Errores: {errors}')
        if dry_run:
            self.stdout.write(self.style.WARNING('(Dry run — ejecuta sin --dry-run para aplicar)'))


def _guess_context(key: str) -> str:
    """Genera un contexto legible a partir del path S3."""
    parts = key.replace('\\', '/').split('/')
    # Quitar la extensión del último segmento
    name  = os.path.splitext(parts[-1])[0] if parts else key
    folder = '/'.join(parts[:-1]) if len(parts) > 1 else ''
    return f'{folder} / {name}'.strip(' /')
