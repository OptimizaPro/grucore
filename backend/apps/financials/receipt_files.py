"""
Descarga de comprobantes de pago con enlace firmado.

El archivo vive en el storage privado. El serializer entrega una URL del tipo
/api/projects/<p>/payment-receipts/<id>/file/?s=<firma> que caduca a los
RECEIPT_LINK_MAX_AGE segundos. Así funciona en un <a href> normal (sin header
Authorization) y la URL real del archivo nunca sale del servidor.
"""
import mimetypes
import os

from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.http import FileResponse, Http404, HttpResponseForbidden
from django.urls import reverse

RECEIPT_LINK_MAX_AGE = 10 * 60
_signer = TimestampSigner(salt='financials.payment-receipt-file')


def signed_receipt_url(receipt, request=None) -> str:
    path = reverse('payment-receipt-file', kwargs={'project_pk': receipt.project_id, 'pk': receipt.pk})
    url = f'{path}?s={_signer.sign(str(receipt.pk))}'
    return request.build_absolute_uri(url) if request else url


def serve_receipt_file(request, project_pk, pk):
    from .models import PaymentReceipt

    try:
        value = _signer.unsign(request.GET.get('s', ''), max_age=RECEIPT_LINK_MAX_AGE)
    except SignatureExpired:
        return HttpResponseForbidden('El enlace caducó. Vuelve a abrir el comprobante desde el portal o el ERP.')
    except BadSignature:
        return HttpResponseForbidden('Enlace no válido.')
    if value != str(pk):
        return HttpResponseForbidden('Enlace no válido.')

    receipt = PaymentReceipt.objects.filter(pk=pk, project_id=project_pk).first()
    if receipt is None or not receipt.file:
        raise Http404

    name = os.path.basename(receipt.file.name)
    content_type = mimetypes.guess_type(name)[0] or 'application/octet-stream'
    try:
        fh = receipt.file.open('rb')
    except FileNotFoundError:
        raise Http404
    response = FileResponse(fh, content_type=content_type, as_attachment=False,
                            filename=f'comprobante-{receipt.pk}{os.path.splitext(name)[1]}')
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    # Sin CSP 'sandbox': Chrome bloquea su visor de PDF en contextos con sandbox.
    # Solo se aceptan PDF e imágenes y el Content-Type lo fija el servidor (+ nosniff).
    response['Referrer-Policy'] = 'no-referrer'
    return response
