"""Acta de entrega en PDF (reportlab)."""
import io
from xml.sax.saxutils import escape

from django.http import HttpResponse
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from apps.communications.client_notify import fmt_date

ORANGE = colors.HexColor('#FF6B35')
DARK   = colors.HexColor('#131D28')
GREY   = colors.HexColor('#6b7280')
LIGHT  = colors.HexColor('#f3f4f6')


def _p(text, style):
    return Paragraph(escape(str(text or '—')).replace('\n', '<br/>'), style)


def _dt(dt):
    if not dt:
        return 'Pendiente'
    dt = timezone.localtime(dt)
    return f'{fmt_date(dt.date())}, {dt:%H:%M}'


def render_handover_pdf(handover):
    from apps.core.models import CompanySettings
    from apps.documents.models import PunchItem

    project = handover.project
    company = CompanySettings.objects.get_or_create(pk=1)[0]
    client  = project.client

    ss = getSampleStyleSheet()
    h1    = ParagraphStyle('h1', parent=ss['Title'], fontSize=18, textColor=DARK, alignment=0, spaceAfter=2)
    sub   = ParagraphStyle('sub', parent=ss['Normal'], fontSize=9, textColor=GREY)
    h2    = ParagraphStyle('h2', parent=ss['Heading3'], fontSize=11, textColor=ORANGE, spaceBefore=14, spaceAfter=6)
    body  = ParagraphStyle('body', parent=ss['Normal'], fontSize=9.5, leading=13)
    small = ParagraphStyle('small', parent=body, fontSize=8, textColor=GREY, leading=10)
    label = ParagraphStyle('label', parent=body, textColor=GREY, fontSize=8.5)

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=2 * cm, rightMargin=2 * cm,
                            topMargin=1.8 * cm, bottomMargin=1.8 * cm,
                            title=f'Acta de entrega — {project.name}', author=company.name or 'Grucore')
    story = [
        _p(company.name or 'Grucore', ParagraphStyle('brand', parent=body, textColor=ORANGE, fontSize=11, fontName='Helvetica-Bold')),
        Spacer(1, 6),
        _p('Acta de entrega de obra', h1),
        _p(f'Proyecto: {project.name}', sub),
        Spacer(1, 10),
    ]

    info = [
        [_p('Cliente', label), _p(client.name if client else '—', body), _p('Proyecto', label), _p(project.name, body)],
        [_p('Dirección', label), _p(project.address or project.city, body), _p('Inicio de obra', label), _p(fmt_date(project.start_date), body)],
        [_p('Fecha de entrega', label), _p(fmt_date(handover.delivered_on) if handover.delivered_on else 'Al firmar', body),
         _p('Garantía', label), _p(f'{handover.warranty_months} meses'
                                   + (f' (hasta {fmt_date(handover.warranty_ends_on)})' if handover.warranty_ends_on else ' desde la firma'), body)],
    ]
    t = Table(info, colWidths=[3 * cm, 5.5 * cm, 3 * cm, 5.5 * cm])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), LIGHT), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#e5e7eb')),
        ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
    ]))
    story += [t]

    story += [_p('Declaración', h2), _p(
        'Por medio de la presente, la constructora hace entrega de la obra descrita y el cliente la recibe, '
        'habiendo realizado el recorrido final de inspección. La garantía cubre defectos de construcción y '
        'de instalación por el plazo indicado, contado a partir de la fecha de entrega, y excluye daños por '
        'uso indebido, falta de mantenimiento o modificaciones realizadas por terceros.', body)]
    if handover.notes:
        story += [_p('Observaciones', h2), _p(handover.notes, body)]

    punch = list(PunchItem.objects.filter(project=project).order_by('status', 'number'))
    story += [_p('Pendientes del recorrido final', h2)]
    if punch:
        rows = [[_p('#', label), _p('Descripción', label), _p('Ubicación', label), _p('Estado', label)]]
        rows += [[_p(p.number, body), _p(p.description[:300], body), _p(p.location, body), _p(p.get_status_display(), body)]
                 for p in punch]
        pt = Table(rows, colWidths=[1 * cm, 9.5 * cm, 3.5 * cm, 3 * cm], repeatRows=1)
        pt.setStyle(TableStyle([
            ('LINEBELOW', (0, 0), (-1, -1), 0.25, colors.HexColor('#e5e7eb')),
            ('BACKGROUND', (0, 0), (-1, 0), LIGHT), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ]))
        story += [pt]
        open_n = sum(1 for p in punch if p.status in ('open', 'in_progress'))
        if open_n:
            story += [Spacer(1, 4), _p(f'{open_n} pendiente(s) quedan abiertos y la constructora se compromete a resolverlos.', small)]
    else:
        story += [_p('Sin pendientes registrados.', body)]

    company_sig = (
        f'{handover.company_signed_by}<br/>{_dt(handover.company_signed_at)}' if handover.company_signed_at else 'Pendiente'
    )
    client_sig = (
        f'{escape(handover.client_signer_name)}<br/>{_dt(handover.client_signed_at)}'
        + (f'<br/>IP {handover.client_ip_address}' if handover.client_ip_address else '')
        if handover.client_signed_at else 'Pendiente de firma'
    )
    sig = Table([
        [Paragraph('<b>Por la constructora</b>', body), Paragraph('<b>Por el cliente</b>', body)],
        [Paragraph(company_sig, body), Paragraph(client_sig, body)],
    ], colWidths=[8.5 * cm, 8.5 * cm])
    sig.setStyle(TableStyle([
        ('LINEABOVE', (0, 1), (-1, 1), 0.75, DARK), ('TOPPADDING', (0, 1), (-1, 1), 8),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
    ]))
    story += [Spacer(1, 26), _p('Firmas', h2), Spacer(1, 18), sig, Spacer(1, 18),
              _p('Firma electrónica registrada en el portal de cliente con fecha, hora y dirección IP. '
                 f'Documento generado el {_dt(timezone.now())}.', small)]

    doc.build(story)
    resp = HttpResponse(buf.getvalue(), content_type='application/pdf')
    resp['Content-Disposition'] = f'inline; filename="acta-entrega-{project.slug or project.pk}.pdf"'
    resp['Cache-Control'] = 'private, no-store'
    return resp
