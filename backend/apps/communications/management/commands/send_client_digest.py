"""
Envía (o previsualiza) el resumen semanal a los clientes.

    python manage.py send_client_digest                 # envía a todos los proyectos activos
    python manage.py send_client_digest --project 12    # solo un proyecto
    python manage.py send_client_digest --dry-run --out /tmp/digest.html   # no envía, guarda HTML
"""
from django.core.management.base import BaseCommand

from apps.communications.digest import send_weekly_digests


class Command(BaseCommand):
    help = 'Envía el resumen semanal de obra a los clientes con proyectos activos.'

    def add_arguments(self, parser):
        parser.add_argument('--project', type=int, help='ID de un proyecto concreto.')
        parser.add_argument('--dry-run', action='store_true', help='No envía; muestra a quién se enviaría.')
        parser.add_argument('--out', type=str, help='Con --dry-run, guarda el HTML del primer resumen en este archivo.')

    def handle(self, *args, **opts):
        stats = send_weekly_digests(dry_run=opts['dry_run'], project_id=opts.get('project'))
        previews = stats.pop('preview', [])
        for p in previews:
            self.stdout.write(f"  → {p['project']}  ({p['to']})")
        if previews and opts.get('out'):
            with open(opts['out'], 'w', encoding='utf-8') as fh:
                fh.write(previews[0]['html'])
            self.stdout.write(f"  HTML guardado en {opts['out']}")
        self.stdout.write(self.style.SUCCESS(f'Resumen semanal: {stats}'))
