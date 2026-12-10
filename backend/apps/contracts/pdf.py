"""PDF del contrato de obra (reportlab)."""
import io
import re
from xml.sax.saxutils import escape

from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.enums import TA_JUSTIFY
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    CondPageBreak, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle,
)

from .services import PLACEHOLDER, long_date, money, resolve

ORANGE = colors.HexColor('#FF6B35')
DARK   = colors.HexColor('#131D28')
GREY   = colors.HexColor('#6b7280')
LIGHT  = colors.HexColor('#f3f4f6')
RED    = colors.HexColor('#B91C1C')
WATERMARK = 'BORRADOR — PENDIENTE DE REVISIÓN LEGAL'


def _styles():
    ss = getSampleStyleSheet()
    return {
        'brand': ParagraphStyle('brand', parent=ss['Normal'], textColor=ORANGE, fontName='Helvetica-Bold', fontSize=10),
        'title': ParagraphStyle('title', parent=ss['Title'], fontSize=16, textColor=DARK, spaceAfter=2),
        'sub':   ParagraphStyle('sub', parent=ss['Normal'], fontSize=9, textColor=GREY, alignment=1),
        'h':     ParagraphStyle('h', parent=ss['Heading4'], fontSize=10.5, textColor=DARK, spaceBefore=10, spaceAfter=4),
        'p':     ParagraphStyle('p', parent=ss['Normal'], fontSize=10, leading=14.5, alignment=TA_JUSTIFY, spaceAfter=6),
        'small': ParagraphStyle('small', parent=ss['Normal'], fontSize=8, leading=10.5, textColor=GREY),
        'cell':  ParagraphStyle('cell', parent=ss['Normal'], fontSize=9, leading=11.5),
        'warn':  ParagraphStyle('warn', parent=ss['Normal'], fontSize=9, leading=12, textColor=colors.HexColor('#7C2D12')),
    }


def _fill(text: str, data: dict) -> str:
    """Escapa el texto y sustituye {{campos}}; los vacíos quedan en rojo como [PENDIENTE: …]."""
    out, last = [], 0
    for m in PLACEHOLDER.finditer(text):
        out.append(escape(text[last:m.start()]))
        value = resolve(data, m.group(1))
        out.append(f'<b>{escape(str(value))}</b>' if value is not None
                   else f'<font color="#B91C1C"><b>[PENDIENTE: {escape(m.group(1))}]</b></font>')
        last = m.end()
    out.append(escape(text[last:]))
    return ''.join(out)


def _payments_table(data, st):
    hitos = data.get('hitos') or []
    if not hitos:
        return [Paragraph('<font color="#B91C1C"><b>[PENDIENTE: no hay hitos de pago definidos en el proyecto]</b></font>', st['p'])]
    rows = [[Paragraph(f'<b>{h}</b>', st['cell']) for h in ('No.', 'Hito', '% del contrato', 'Monto', 'Fecha estimada')]]
    for i, h in enumerate(hitos, 1):
        rows.append([
            Paragraph(str(i), st['cell']), Paragraph(escape(h['nombre']), st['cell']),
            Paragraph(f"{h['porcentaje']}%" if h['porcentaje'] else '—', st['cell']),
            Paragraph(money(h['monto']), st['cell']), Paragraph(long_date(h['fecha']) or 'Según avance', st['cell']),
        ])
    t = Table(rows, colWidths=[1 * cm, 6.6 * cm, 2.6 * cm, 3.2 * cm, 3.6 * cm], repeatRows=1)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), LIGHT), ('LINEBELOW', (0, 0), (-1, -1), 0.25, colors.HexColor('#d1d5db')),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
    ]))
    return [t, Spacer(1, 6)]


def _dt(dt):
    if not dt:
        return ''
    dt = timezone.localtime(dt)
    return f'{long_date(dt.date())}, {dt:%H:%M} h'


def build_pdf(contract) -> bytes:
    st = _styles()
    data = contract.data
    emp, cli = data['empresa'], data['cliente']

    def on_page(canvas, doc):
        canvas.saveState()
        if contract.legal_draft:
            canvas.setFont('Helvetica-Bold', 30)
            canvas.setFillColor(colors.Color(0.85, 0.1, 0.1, alpha=0.10))
            canvas.translate(letter[0] / 2, letter[1] / 2)
            canvas.rotate(35)
            canvas.drawCentredString(0, 0, WATERMARK)
            canvas.rotate(-35)
            canvas.translate(-letter[0] / 2, -letter[1] / 2)
        canvas.setFont('Helvetica', 7.5)
        canvas.setFillColor(GREY)
        canvas.drawString(2 * cm, 1.2 * cm, f'{contract.number} · versión {contract.version}')
        canvas.drawRightString(letter[0] - 2 * cm, 1.2 * cm, f'Página {doc.page}')
        canvas.restoreState()

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=2.2 * cm, rightMargin=2.2 * cm,
                            topMargin=2 * cm, bottomMargin=2 * cm,
                            title=f'Contrato de obra {contract.number}', author=emp.get('nombre') or 'Grucore')
    story = [
        Paragraph(escape(emp.get('nombre') or 'Grucore'), st['brand']), Spacer(1, 4),
        Paragraph('CONTRATO DE OBRA', st['title']),
        Paragraph(f'{escape(data["proyecto"]["nombre"])} · {escape(contract.number)}', st['sub']), Spacer(1, 10),
    ]
    if contract.legal_draft:
        banner = Table([[Paragraph(
            '<b>BORRADOR PENDIENTE DE REVISIÓN LEGAL.</b> Este texto es un modelo genérico que aún no ha sido '
            'revisado por un abogado. No debe usarse con clientes hasta que la plantilla se marque como '
            'aprobada en ERP → Configuración de empresa → Plantilla de contrato.', st['warn'])]], colWidths=[17.1 * cm])
        banner.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#FFF4EF')),
                                    ('BOX', (0, 0), (-1, -1), 0.75, colors.HexColor('#FFD3C0')),
                                    ('TOPPADDING', (0, 0), (-1, -1), 7), ('BOTTOMPADDING', (0, 0), (-1, -1), 7)]))
        story += [banner, Spacer(1, 10)]

    paragraph = []

    def flush():
        if paragraph:
            story.append(Paragraph(_fill(' '.join(paragraph), data), st['p']))
            paragraph.clear()

    for raw in contract.template_body.splitlines():
        line = raw.strip()
        if not line:
            flush()
        elif line.startswith('## '):
            flush()
            story += [CondPageBreak(2.5 * cm), Paragraph(_fill(line[3:], data), st['h'])]
        elif line == '{{tabla_pagos}}':
            flush()
            story += _payments_table(data, st)
        elif re.match(r'^[a-z]\)\s', line):  # incisos a), b)…: un párrafo cada uno
            flush()
            story.append(Paragraph(_fill(line, data), st['p']))
        else:
            paragraph.append(line)
    flush()

    # ── Firmas ───────────────────────────────────────────────────────────────
    def sig_cell(title, name, role, signed_line):
        return [Paragraph(f'<b>{escape(title)}</b>', st['cell']), Spacer(1, 26),
                Paragraph('_' * 38, st['cell']), Paragraph(escape(name or ''), st['cell']),
                Paragraph(escape(role or ''), st['small']), Spacer(1, 4),
                Paragraph(signed_line, st['small'])]

    company_line = (f'Firmado electrónicamente por {escape(str(contract.company_signed_by))} el {_dt(contract.company_signed_at)}'
                    if contract.company_signed_at else 'Pendiente de firma')
    client_line = (f'Firmado electrónicamente por {escape(contract.client_signer_name)} el {_dt(contract.client_signed_at)}'
                   + (f' · IP {contract.client_ip_address}' if contract.client_ip_address else '')
                   if contract.client_signed_at else 'Pendiente de firma')
    sig = Table([[sig_cell('EL CONTRATISTA', emp.get('representante'), emp.get('cargo_representante'), company_line),
                  sig_cell('EL CLIENTE', cli.get('nombre'), cli.get('empresa'), client_line)]],
                colWidths=[8.55 * cm, 8.55 * cm])
    sig.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    story += [Spacer(1, 18), KeepTogether([Paragraph('FIRMAS', st['h']), sig])]

    # ── Constancia de firma electrónica ─────────────────────────────────────
    if contract.client_signed_at:
        rows = [
            ['Contrato', contract.number],
            ['Firma de la constructora', f'{contract.company_signed_by} · {_dt(contract.company_signed_at)}'],
            ['Firma del cliente', f'{contract.client_signer_name} · {_dt(contract.client_signed_at)}'],
            ['IP del cliente', contract.client_ip_address or '—'],
            ['Navegador', contract.client_user_agent or '—'],
            ['Huella SHA-256 del documento enviado', contract.sent_pdf_sha256 or '—'],
        ]
        t = Table([[Paragraph(f'<b>{escape(k)}</b>', st['cell']), Paragraph(escape(v), st['cell'])] for k, v in rows],
                  colWidths=[5.5 * cm, 11.6 * cm])
        t.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, -1), 0.25, colors.HexColor('#d1d5db')),
                               ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
        story += [PageBreak(), Paragraph('CONSTANCIA DE FIRMA ELECTRÓNICA', st['h']),
                  Paragraph('Registro generado por el portal de cliente. La huella permite comprobar que el '
                            'documento firmado corresponde exactamente a la versión enviada por la constructora.',
                            st['small']), Spacer(1, 8), t]

    # ── Espacio para firma manuscrita y legalización ────────────────────────
    story += [CondPageBreak(9 * cm), Spacer(1, 18),
              Paragraph('FIRMA MANUSCRITA Y LEGALIZACIÓN (si las partes o su abogado lo requieren)', st['h']),
              Paragraph('Lugar y fecha: ______________________________________________', st['p']), Spacer(1, 22),
              Table([[Paragraph('_' * 38 + '<br/>EL CONTRATISTA', st['cell']),
                      Paragraph('_' * 38 + '<br/>EL CLIENTE', st['cell'])]], colWidths=[8.55 * cm, 8.55 * cm]),
              Spacer(1, 16),
              Paragraph('Espacio para la legalización de firmas por notario:', st['small']), Spacer(1, 70)]

    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    return buf.getvalue()

