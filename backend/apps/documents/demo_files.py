"""
PDFs de demostración para documentos sin archivo real.

El seed de demo creaba documentos con enlaces a storage.grucore.com, un dominio
que no existe: el cliente abría una pestaña en blanco. Aquí se genera un PDF de
muestra (marcado claramente como demostración), se sube al storage y se usa su URL.
"""
import io
import os
import uuid
from urllib.parse import urlparse
from xml.sax.saxutils import escape

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone

BROKEN_DEMO_HOSTS = {'storage.grucore.com'}

DOC_TYPE_LABELS = {
    'contract': 'Contrato', 'blueprint': 'Plano', 'specification': 'Especificación técnica',
    'report': 'Informe', 'permit': 'Permiso', 'render': 'Diseño', 'as_built': 'Plano final',
    'warranty': 'Garantía', 'manual': 'Manual de uso', 'other': 'Documento', 'submittal': 'Submittal',
}


def is_broken_demo_url(url: str) -> bool:
    return bool(url) and urlparse(url).hostname in BROKEN_DEMO_HOSTS


def build_demo_pdf(title: str, doc_type: str, project_name: str, description: str = '') -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    try:
        from apps.core.models import CompanySettings
        company = CompanySettings.objects.get_or_create(pk=1)[0].name or 'Grucore'
    except Exception:
        company = 'Grucore'

    ss = getSampleStyleSheet()
    orange, dark, grey = colors.HexColor('#FF6B35'), colors.HexColor('#131D28'), colors.HexColor('#6b7280')
    brand = ParagraphStyle('b', parent=ss['Normal'], textColor=orange, fontName='Helvetica-Bold', fontSize=11)
    h1 = ParagraphStyle('h', parent=ss['Title'], alignment=0, textColor=dark, fontSize=20, spaceAfter=4)
    sub = ParagraphStyle('s', parent=ss['Normal'], textColor=grey, fontSize=10)
    body = ParagraphStyle('p', parent=ss['Normal'], fontSize=10.5, leading=15)
    note = ParagraphStyle('n', parent=body, textColor=colors.HexColor('#7C2D12'))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=2.2 * cm, rightMargin=2.2 * cm,
                            topMargin=2 * cm, bottomMargin=2 * cm, title=title, author=company)
    banner = Table([[Paragraph(
        '<b>DOCUMENTO DE DEMOSTRACIÓN</b> — Este archivo se generó automáticamente para mostrar '
        'cómo se ven los documentos en el portal. Sustitúyelo por el documento real desde el ERP '
        '(Documentos → editar → URL del archivo).', note)]], colWidths=[17 * cm])
    banner.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#FFF4EF')),
        ('BOX', (0, 0), (-1, -1), 0.75, colors.HexColor('#FFD3C0')),
        ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('LEFTPADDING', (0, 0), (-1, -1), 10), ('RIGHTPADDING', (0, 0), (-1, -1), 10),
    ]))
    info = Table([
        [Paragraph('<b>Tipo</b>', body), Paragraph(escape(DOC_TYPE_LABELS.get(doc_type, 'Documento')), body)],
        [Paragraph('<b>Proyecto</b>', body), Paragraph(escape(project_name), body)],
        [Paragraph('<b>Generado</b>', body), Paragraph(timezone.localdate().strftime('%d/%m/%Y'), body)],
    ], colWidths=[3.5 * cm, 13.5 * cm])
    info.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, -1), 0.25, colors.HexColor('#e5e7eb')),
                              ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5)]))
    story = [Paragraph(escape(company), brand), Spacer(1, 6), Paragraph(escape(title), h1),
             Paragraph(escape(project_name), sub), Spacer(1, 16), banner, Spacer(1, 16), info]
    generic = description.startswith(f'Documento {doc_type}:')  # texto genérico del seed
    if description and not generic:
        story += [Spacer(1, 14), Paragraph(escape(description), body)]
    doc.build(story)
    return buf.getvalue()


def store_demo_pdf(project_id, title: str, doc_type: str, project_name: str, description: str = ''):
    """Genera y guarda el PDF. Devuelve (url_absoluta, nombre_archivo, tamaño_kb)."""
    pdf = build_demo_pdf(title, doc_type, project_name, description)
    from django.utils.text import slugify
    slug = slugify(title)[:60] or 'documento'  # ASCII: sin acentos en la URL
    name = default_storage.save(f'documents/demo/{project_id}/{slug}-{uuid.uuid4().hex[:8]}.pdf', ContentFile(pdf))
    url = default_storage.url(name)
    if url.startswith('/'):
        url = settings.BACKEND_PUBLIC_URL.rstrip('/') + url
    return url, os.path.basename(name), max(1, round(len(pdf) / 1024))


def fix_broken_demo_files(dry_run=False):
    """Reemplaza los enlaces rotos de documentos y submittals por PDFs de demostración reales."""
    from .models import Document, Submittal

    fixed = []
    for model, type_of in ((Document, lambda o: o.document_type), (Submittal, lambda o: 'submittal')):
        for obj in model.objects.select_related('project').exclude(file_url=''):
            if not is_broken_demo_url(obj.file_url):
                continue
            fixed.append(f'{model.__name__} #{obj.pk} «{obj.title}» ({obj.project.name})')
            if dry_run:
                continue
            url, fname, size_kb = store_demo_pdf(
                obj.project_id, obj.title, type_of(obj), obj.project.name, getattr(obj, 'description', ''),
            )
            obj.file_url = url
            fields = ['file_url']
            if hasattr(obj, 'file_name'):
                obj.file_name = fname
                fields.append('file_name')
            if hasattr(obj, 'file_size_kb'):
                obj.file_size_kb = size_kb
                fields.append('file_size_kb')
            obj.save(update_fields=fields)
    return fixed
