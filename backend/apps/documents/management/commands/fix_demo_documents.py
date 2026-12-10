"""
Reemplaza los enlaces rotos de los documentos de demostración (storage.grucore.com)
por PDFs de muestra reales subidos al storage.

    python manage.py fix_demo_documents --dry-run   # solo lista
    python manage.py fix_demo_documents
"""
from django.core.management.base import BaseCommand

from apps.documents.demo_files import fix_broken_demo_files


class Command(BaseCommand):
    help = 'Genera PDFs de demostración para documentos con enlaces rotos.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Solo lista lo que se corregiría.')

    def handle(self, *args, **opts):
        fixed = fix_broken_demo_files(dry_run=opts['dry_run'])
        for line in fixed:
            self.stdout.write(f'  {"·" if opts["dry_run"] else "✓"} {line}')
        verb = 'se corregirían' if opts['dry_run'] else 'corregidos'
        self.stdout.write(self.style.SUCCESS(f'{len(fixed)} {verb}.'))
