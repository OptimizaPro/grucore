"""
Lógica de contratos: instantánea de datos, generación del PDF, envío y firma.
"""
import hashlib
import re
from decimal import Decimal

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from .models import Contract, ContractStatus, ContractTemplate, LegalReviewStatus
from .numbers import amount_in_words

PLACEHOLDER = re.compile(r'\{\{\s*([a-z_]+(?:\.[a-z_]+)?)\s*\}\}')
MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
          'septiembre', 'octubre', 'noviembre', 'diciembre']


def long_date(d):
    if not d:
        return ''
    if isinstance(d, str):
        from datetime import date
        d = date.fromisoformat(d[:10])
    return f'{d.day} de {MONTHS[d.month - 1]} de {d.year}'


def money(v):
    return f'Q {Decimal(str(v or 0)):,.2f}'


# ─── Datos sugeridos y snapshot ───────────────────────────────────────────────

def approved_quote(project):
    return project.quotes.filter(status='approved').order_by('-decided_at', '-revision').first()


def quote_total(quote) -> Decimal:
    subtotal = sum((i.quantity * i.unit_price for i in quote.line_items.all()), Decimal('0'))
    after = subtotal - subtotal * quote.discount_pct / 100
    return (after + after * quote.tax_pct / 100).quantize(Decimal('0.01'))


def suggested_terms(project) -> dict:
    """Valores propuestos para el formulario "Generar contrato"."""
    q = approved_quote(project)
    try:
        warranty = project.handover.warranty_months
    except Exception:
        warranty = 12
    return {
        'amount':          str(quote_total(q)) if q else str(project.total_budget_gtq or 0),
        'amount_source':   f'Cotización {q.quote_number} aprobada' if q else 'Presupuesto del proyecto (no hay cotización aprobada)',
        'quote_number':    q.quote_number if q else '',
        'start_date':      project.start_date.isoformat() if project.start_date else '',
        'end_date':        project.estimated_end.isoformat() if project.estimated_end else '',
        'warranty_months': warranty,
        'additional_terms': '',
    }


def build_snapshot(project, terms: dict, number: str, version: int) -> dict:
    from apps.core.models import CompanySettings

    c = CompanySettings.objects.get_or_create(pk=1)[0]
    client = project.client
    amount = Decimal(str(terms.get('amount') or 0))
    start, end = terms.get('start_date') or '', terms.get('end_date') or ''
    plazo = ''
    if start and end:
        from datetime import date
        plazo = str((date.fromisoformat(end) - date.fromisoformat(start)).days)

    milestones = []
    for m in project.milestones.order_by('order', 'due_date', 'pk'):
        pct = (Decimal(m.amount_gtq or 0) / amount * 100).quantize(Decimal('0.1')) if amount else None
        milestones.append({
            'nombre': m.name, 'monto': str(m.amount_gtq or 0), 'porcentaje': str(pct) if pct is not None else '',
            'fecha': m.due_date.isoformat() if m.due_date else '',
            'avance_requerido': m.progress_required_pct,
        })

    project_type = project.get_project_type_display() if hasattr(project, 'get_project_type_display') else ''
    return {
        'empresa': {
            'razon_social': c.legal_name or '', 'nombre': c.name or '', 'nit': c.tax_id or '',
            'domicilio': c.legal_address or c.address or '', 'representante': c.legal_rep_name or '',
            'cargo_representante': c.legal_rep_title or '', 'telefono': c.phone or '', 'email': c.email or '',
        },
        'cliente': {
            'nombre': client.name if client else '', 'empresa': (client.company if client else '') or '',
            'nit': (client.nit if client else '') or '', 'direccion': (client.address if client else '') or '',
            'email': (client.email if client else '') or '', 'telefono': (client.phone if client else '') or '',
        },
        'proyecto': {
            'nombre': project.name, 'direccion': project.address or '', 'ciudad': project.city or '',
            'departamento': project.department or '', 'tipo': project_type,
            'descripcion': project.description or '',
        },
        'contrato': {
            'numero': number, 'version': str(version), 'fecha': long_date(timezone.localdate()),
            'monto': money(amount), 'monto_valor': str(amount), 'monto_letras': amount_in_words(amount),
            'moneda': 'quetzales (GTQ)', 'cotizacion': terms.get('quote_number') or 'anexa',
            'inicio': long_date(start), 'fin': long_date(end), 'plazo_dias': plazo,
            'garantia_meses': str(terms.get('warranty_months') or ''),
            'condiciones_adicionales': (terms.get('additional_terms') or '').strip()
                                       or 'Las partes no pactan condiciones adicionales.',
        },
        'hitos': milestones,
    }


def resolve(snapshot: dict, key: str):
    group, _, field = key.partition('.')
    value = snapshot.get(group, {}).get(field) if field else None
    return value if value not in (None, '') else None


def missing_fields(body: str, snapshot: dict) -> list:
    keys = {m.group(1) for m in PLACEHOLDER.finditer(body)} - {'tabla_pagos'}
    return sorted(k for k in keys if resolve(snapshot, k) is None)


# ─── PDF ─────────────────────────────────────────────────────────────────────

def render_contract_pdf(contract: Contract) -> bytes:
    from .pdf import build_pdf
    return build_pdf(contract)


def _store_pdf(contract: Contract, pdf: bytes, visible: bool):
    """Guarda el PDF en el Documento del contrato (crea o reemplaza el archivo)."""
    from apps.documents.models import Document, DocumentType

    name = f'{contract.number}.pdf'
    doc = contract.document
    if doc is None:
        doc = Document(project=contract.project, document_type=DocumentType.CONTRACT,
                       title=f'Contrato de obra — versión {contract.version}',
                       description=f'Contrato {contract.number}', version=contract.version,
                       uploaded_by=contract.created_by, visible_to_client=visible)
    # Guardar el NOMBRE (no el FieldFile): file.save() modifica el mismo objeto
    old_name = doc.file.name if doc.pk and doc.file else None
    doc.file.save(name, ContentFile(pdf), save=False)
    doc.file_name, doc.file_size_kb, doc.file_url = name, max(1, round(len(pdf) / 1024)), ''
    doc.visible_to_client = visible
    doc.save()
    if old_name and old_name != doc.file.name:
        doc.file.storage.delete(old_name)
    if contract.document_id != doc.pk:
        contract.document = doc
        contract.save(update_fields=['document', 'updated_at'])
    return doc


# ─── Flujo ────────────────────────────────────────────────────────────────────

class ContractError(Exception):
    pass


@transaction.atomic
def generate_contract(project, user, terms: dict, replace_signed=False) -> Contract:
    if project.contracts.filter(status=ContractStatus.SIGNED).exists() and not replace_signed:
        raise ContractError('Este proyecto ya tiene un contrato firmado. Para modificarlo usa una orden de cambio '
                            'o confirma que quieres generar una nueva versión.')
    template = ContractTemplate.get_default()
    version = (project.contracts.order_by('-version').values_list('version', flat=True).first() or 0) + 1
    number = f'CON-{timezone.localdate().year}-{project.pk:04d}-v{version}'

    # Las versiones anteriores no firmadas quedan sustituidas y se ocultan al cliente
    for old in project.contracts.filter(status__in=[ContractStatus.DRAFT, ContractStatus.SENT]):
        old.status = ContractStatus.SUPERSEDED
        old.save(update_fields=['status', 'updated_at'])
        if old.document_id:
            old.document.visible_to_client = False
            old.document.is_archived = True
            old.document.save(update_fields=['visible_to_client', 'is_archived', 'updated_at'])

    contract = Contract.objects.create(
        project=project, template=template, number=number, version=version,
        data=build_snapshot(project, terms, number, version), template_body=template.body,
        legal_draft=template.legal_status != LegalReviewStatus.APPROVED, created_by=user,
    )
    _store_pdf(contract, render_contract_pdf(contract), visible=False)
    return contract


@transaction.atomic
def send_contract(contract: Contract, user) -> Contract:
    if contract.status != ContractStatus.DRAFT:
        raise ContractError('Solo se envían contratos en borrador.')
    missing = missing_fields(contract.template_body, contract.data)
    if missing:
        raise ContractError('Faltan datos para enviar el contrato: ' + ', '.join(missing))
    contract.status = ContractStatus.SENT
    contract.sent_at = contract.company_signed_at = timezone.now()
    contract.company_signed_by = user
    pdf = render_contract_pdf(contract)
    contract.sent_pdf_sha256 = hashlib.sha256(pdf).hexdigest()
    contract.save()
    _store_pdf(contract, pdf, visible=True)

    from apps.communications.client_notify import notify_client
    from apps.communications.models import NotificationType
    d = contract.data['contrato']
    notify_client(
        contract.project,
        title='Tu contrato de obra está listo para firmar',
        intro='Revisa el contrato en tu portal. Si estás de acuerdo, fírmalo desde la sección "Contrato".',
        rows=[('Contrato', contract.number), ('Monto', d['monto']), ('Inicio estimado', d['inicio'] or '—')],
        badge='Requiere tu firma', tab='contrato', cta_label='Revisar y firmar el contrato',
        notification_type=NotificationType.APPROVAL_REQUIRED,
        object_type='contract', object_id=contract.pk, sender=user,
    )
    return contract


@transaction.atomic
def sign_contract(contract: Contract, user, signer_name: str, ip: str, user_agent: str) -> Contract:
    contract = Contract.objects.select_for_update(of=('self',)).get(pk=contract.pk)
    if contract.status != ContractStatus.SENT:
        raise ContractError('Este contrato no está disponible para firma.')
    contract.status = ContractStatus.SIGNED
    contract.client_signer_name = signer_name[:200]
    contract.client_signed_at = timezone.now()
    contract.client_ip_address = ip
    contract.client_user_agent = (user_agent or '')[:300]
    contract.save()
    _store_pdf(contract, render_contract_pdf(contract), visible=True)

    from apps.communications.client_notify import notify_team
    from apps.communications.models import NotificationType
    notify_team(
        contract.project,
        title=f'✍️ El cliente firmó el contrato {contract.number} — {contract.project.name}',
        body=f'Firmado por {contract.client_signer_name}.'
             + (' Requiere además firma manuscrita legalizada.' if contract.requires_legalization else ''),
        notification_type=NotificationType.SYSTEM,
        object_type='contract', object_id=contract.pk, sender=user,
    )
    return contract
