"""
Descarga de documentos subidos (storage privado) con enlace firmado.

El serializer devuelve en `file_url` una URL firmada de corta duración, así el
portal, la carpeta de la obra y el ERP la usan en un <a href> normal sin header
Authorization, y la ubicación real del archivo nunca sale del servidor.
"""
import mimetypes
import os

from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.http import FileResponse, Http404, HttpResponseForbidden
from django.urls import reverse

DOCUMENT_LINK_MAX_AGE = 60 * 60  # 1 hora: el usuario puede tener la página abierta un rato
_signer = TimestampSigner(salt='documents.document-file')

# Se muestran en el navegador; el resto se descarga
INLINE_TYPES = {'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'}


def signed_document_url(document, request=None) -> str:
    path = reverse('document-file', kwargs={'project_pk': document.project_id, 'pk': document.pk})
    url = f'{path}?s={_signer.sign(str(document.pk))}'
    return request.build_absolute_uri(url) if request else url


def serve_document_file(request, project_pk, pk):
    from .models import Document

    try:
        value = _signer.unsign(request.GET.get('s', ''), max_age=DOCUMENT_LINK_MAX_AGE)
    except SignatureExpired:
        return HttpResponseForbidden('El enlace caducó. Vuelve a abrir el documento desde el portal o el ERP.')
    except BadSignature:
        return HttpResponseForbidden('Enlace no válido.')
    if value != str(pk):
        return HttpResponseForbidden('Enlace no válido.')

    doc = Document.objects.filter(pk=pk, project_id=project_pk).first()
    if doc is None or not doc.file:
        raise Http404

    name = doc.file_name or os.path.basename(doc.file.name)
    content_type = mimetypes.guess_type(name)[0] or 'application/octet-stream'
    try:
        fh = doc.file.open('rb')
    except FileNotFoundError:
        raise Http404
    response = FileResponse(fh, content_type=content_type,
                            as_attachment=content_type not in INLINE_TYPES, filename=name)
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Referrer-Policy'] = 'no-referrer'
    return response
