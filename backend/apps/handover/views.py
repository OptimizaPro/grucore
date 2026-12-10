import os
import uuid
from datetime import timedelta

from django.core.files.storage import default_storage
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.communications.client_notify import fmt_date, notify_client, notify_team
from apps.communications.models import NotificationType
from apps.projects.views import _assert_project_access

from .models import ClaimStatus, ClientFeedback, Handover, HandoverStatus, Referral, WarrantyClaim
from .serializers import ClientFeedbackSerializer, HandoverSerializer, WarrantyClaimSerializer

EDIT_ROLES = ('admin', 'project_manager', 'site_supervisor')
IMAGE_TYPES = ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
MAX_PHOTOS, MAX_PHOTO_SIZE = 5, 8 * 1024 * 1024


def _is_editor(user):
    return not user.is_client and (user.role in EDIT_ROLES or user.is_superuser)


def _require_editor(user):
    if not _is_editor(user):
        raise PermissionDenied('No tienes permiso para gestionar la entrega.')


def _fmt_dt(dt):
    if not dt:
        return '—'
    dt = timezone.localtime(dt)
    return f'{fmt_date(dt.date())}, {dt:%H:%M}'


def _save_photos(request, project, folder):
    """Guarda hasta 5 imágenes (campo 'photos') y devuelve sus URLs."""
    files = request.FILES.getlist('photos')
    if len(files) > MAX_PHOTOS:
        raise ValidationError({'photos': f'Máximo {MAX_PHOTOS} fotos.'})
    urls = []
    for f in files:
        if f.content_type not in IMAGE_TYPES:
            raise ValidationError({'photos': 'Solo se permiten fotos (JPG, PNG, WEBP o HEIC).'})
        if f.size > MAX_PHOTO_SIZE:
            raise ValidationError({'photos': 'Cada foto debe pesar menos de 8 MB.'})
        ext = os.path.splitext(f.name)[1].lower()[:10] or '.jpg'
        name = default_storage.save(f'{folder}/{project.pk}/{uuid.uuid4().hex}{ext}', f)
        url = default_storage.url(name)
        urls.append(request.build_absolute_uri(url) if url.startswith('/') else url)
    return urls


def _punch_payload(project):
    from apps.documents.models import PunchItem
    items = PunchItem.objects.filter(project=project).order_by('status', '-created_at')
    rows = [{
        'id': p.pk, 'number': p.number, 'description': p.description, 'location': p.location,
        'status': p.status, 'status_display': p.get_status_display(),
        'priority': p.priority, 'photo_urls': p.photo_urls or [], 'resolution_notes': p.resolution_notes,
        'resolved_at': p.resolved_at, 'created_at': p.created_at,
        'reported_by_client': bool(p.created_by_id and p.created_by.is_client),
    } for p in items.select_related('created_by')]
    open_count = sum(1 for r in rows if r['status'] in ('open', 'in_progress'))
    return rows, open_count


def _handover_response(project, request):
    handover = Handover.objects.filter(project=project).select_related('company_signed_by').first()
    punch, open_punch = _punch_payload(project)
    feedback = ClientFeedback.objects.filter(project=project).first()
    claims = WarrantyClaim.objects.filter(project=project).select_related('created_by')
    return {
        'handover': HandoverSerializer(handover).data if handover else None,
        'punch_items': punch,
        'open_punch_count': open_punch,
        'warranty_claims': WarrantyClaimSerializer(claims, many=True).data,
        'feedback': ClientFeedbackSerializer(feedback).data if feedback else None,
        'can_edit': _is_editor(request.user),
        'project': {'id': project.pk, 'name': project.name, 'status': project.status},
    }


# ─── Entrega ──────────────────────────────────────────────────────────────────

class HandoverView(APIView):
    """
    GET   /api/projects/<p>/handover/   — estado de la entrega, punch list, garantía y encuesta.
    PATCH /api/projects/<p>/handover/   — (equipo) recorrido, meses de garantía, notas, fecha de entrega.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, project_pk):
        project = _assert_project_access(project_pk, request.user)
        return Response(_handover_response(project, request))

    def patch(self, request, project_pk):
        _require_editor(request.user)
        project = _assert_project_access(project_pk, request.user)
        handover, _ = Handover.objects.get_or_create(project=project)
        if handover.status == HandoverStatus.SIGNED and set(request.data) - {'notes'}:
            return Response({'detail': 'El acta ya está firmada; solo se pueden editar las notas.'},
                            status=status.HTTP_400_BAD_REQUEST)

        before = handover.walkthrough_at
        ser = HandoverSerializer(handover, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        handover = ser.save()

        if handover.walkthrough_at and handover.walkthrough_at != before:
            if handover.status == HandoverStatus.PLANNING:
                handover.status = HandoverStatus.WALKTHROUGH
                handover.save(update_fields=['status', 'updated_at'])
            notify_client(
                project,
                title='Programamos el recorrido final de tu obra',
                intro=(
                    'Recorreremos juntos la obra terminada para revisar cada detalle. Si ves algo por corregir '
                    'durante el recorrido, puedes reportarlo desde la sección "Entrega" de tu portal, con fotos.'
                ),
                rows=[('Fecha y hora', _fmt_dt(handover.walkthrough_at)), ('Proyecto', project.name)],
                badge='Recorrido final', tab='entrega', cta_label='Ver detalles de la entrega',
                notification_type=NotificationType.SYSTEM,
                object_type='handover', object_id=handover.pk, sender=request.user,
            )
        return Response(_handover_response(project, request))


class HandoverReadyView(APIView):
    """POST …/handover/ready/ — la constructora firma el acta y la deja lista para el cliente."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk):
        _require_editor(request.user)
        project = _assert_project_access(project_pk, request.user)
        handover, _ = Handover.objects.get_or_create(project=project)
        if handover.status == HandoverStatus.SIGNED:
            return Response({'detail': 'El acta ya está firmada.'}, status=status.HTTP_400_BAD_REQUEST)

        _, open_punch = _punch_payload(project)
        if open_punch and not request.data.get('force'):
            return Response(
                {'detail': f'Hay {open_punch} pendiente(s) de obra sin resolver. Resuélvelos o confirma para firmar igualmente.',
                 'open_punch_count': open_punch, 'requires_force': True},
                status=status.HTTP_409_CONFLICT,
            )

        handover.status            = HandoverStatus.PENDING_SIGNATURE
        handover.company_signed_by = request.user
        handover.company_signed_at = timezone.now()
        handover.save(update_fields=['status', 'company_signed_by', 'company_signed_at', 'updated_at'])

        notify_client(
            project,
            title='Tu acta de entrega está lista para firmar',
            intro=(
                '¡Terminamos tu obra! Revisa el acta de entrega en tu portal y fírmala para activar tu garantía.'
                + (f' Quedan {open_punch} detalle(s) menores que resolveremos después de la entrega.' if open_punch else '')
            ),
            rows=[('Proyecto', project.name), ('Garantía', f'{handover.warranty_months} meses desde la firma')],
            badge='Requiere tu firma', tab='entrega', cta_label='Revisar y firmar el acta',
            notification_type=NotificationType.APPROVAL_REQUIRED,
            object_type='handover', object_id=handover.pk, sender=request.user,
        )
        return Response(_handover_response(project, request))


class HandoverSignView(APIView):
    """POST …/handover/sign/   Body: { "signer_name": "…", "accept": true } — firma del cliente."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk):
        user = request.user
        if not user.is_client:
            raise PermissionDenied('Solo el cliente puede firmar el acta de entrega.')
        project = _assert_project_access(project_pk, user)
        signer = (request.data.get('signer_name') or '').strip()
        if request.data.get('accept') is not True or len(signer) < 3:
            return Response({'detail': 'Escribe tu nombre completo y acepta el acta para firmar.'},
                            status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            handover = Handover.objects.select_for_update().filter(project=project).first()
            if handover is None or handover.status != HandoverStatus.PENDING_SIGNATURE:
                return Response({'detail': 'El acta aún no está lista para firmar.'}, status=status.HTTP_400_BAD_REQUEST)
            today = timezone.localdate()
            handover.status             = HandoverStatus.SIGNED
            handover.client_signer_name = signer[:200]
            handover.client_signed_at   = timezone.now()
            handover.client_ip_address  = request.META.get('REMOTE_ADDR')
            handover.delivered_on       = handover.delivered_on or today
            handover.save()

            from apps.projects.models import ProjectStatus
            project.status     = ProjectStatus.COMPLETED
            project.actual_end = project.actual_end or handover.delivered_on
            project.save(update_fields=['status', 'actual_end', 'updated_at'])

        notify_team(
            project,
            title=f'🏁 El cliente firmó el acta de entrega — {project.name}',
            body=f'Firmado por {signer}. Garantía hasta el {fmt_date(handover.warranty_ends_on)}.',
            notification_type=NotificationType.SYSTEM,
            object_type='handover', object_id=handover.pk, sender=user,
        )
        return Response(_handover_response(project, request))


class HandoverPDFView(APIView):
    """GET …/handover/pdf/ — acta de entrega en PDF."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, project_pk):
        from .pdf import render_handover_pdf
        project = _assert_project_access(project_pk, request.user)
        handover = Handover.objects.filter(project=project).first()
        if handover is None or handover.status not in (HandoverStatus.PENDING_SIGNATURE, HandoverStatus.SIGNED):
            return Response({'detail': 'El acta aún no está disponible.'}, status=status.HTTP_404_NOT_FOUND)
        return render_handover_pdf(handover)


# ─── Recorrido final: pendientes reportados por el cliente ───────────────────

class ClientPunchReportView(APIView):
    """POST …/handover/punch/  multipart: description, location, photos[] — el cliente reporta un detalle."""
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [MultiPartParser, FormParser, JSONParser]

    def post(self, request, project_pk):
        from apps.documents.models import PunchItem, PunchItemPriority

        project = _assert_project_access(project_pk, request.user)
        handover = Handover.objects.filter(project=project).first()
        if handover is None or handover.status == HandoverStatus.PLANNING:
            return Response({'detail': 'El recorrido final aún no está programado.'}, status=status.HTTP_400_BAD_REQUEST)
        if handover.status == HandoverStatus.SIGNED:
            return Response({'detail': 'La obra ya fue entregada. Usa "Solicitar garantía".'}, status=status.HTTP_400_BAD_REQUEST)
        description = (request.data.get('description') or '').strip()
        if len(description) < 5:
            return Response({'detail': 'Describe el detalle a corregir.'}, status=status.HTTP_400_BAD_REQUEST)

        photos = _save_photos(request, project, 'punch')
        item = PunchItem.objects.create(
            project=project, description=description[:2000],
            location=(request.data.get('location') or '').strip()[:200],
            priority=PunchItemPriority.MEDIUM, photo_urls=photos, created_by=request.user,
        )
        if request.user.is_client:
            notify_team(
                project,
                title=f'El cliente reportó un pendiente en el recorrido — {project.name}',
                body=f'#{item.number}: {description[:200]}' + (f' ({item.location})' if item.location else ''),
                notification_type=NotificationType.SYSTEM,
                object_type='punch_item', object_id=item.pk, sender=request.user,
            )
        return Response(_handover_response(project, request), status=status.HTTP_201_CREATED)


# ─── Garantía ────────────────────────────────────────────────────────────────

class WarrantyClaimListCreateView(APIView):
    """GET / POST (multipart) …/warranty-claims/"""
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [MultiPartParser, FormParser, JSONParser]

    def get(self, request, project_pk):
        project = _assert_project_access(project_pk, request.user)
        qs = WarrantyClaim.objects.filter(project=project).select_related('created_by')
        return Response(WarrantyClaimSerializer(qs, many=True).data)

    def post(self, request, project_pk):
        user = request.user
        if not (user.is_client or _is_editor(user)):
            raise PermissionDenied('No tienes permiso para registrar solicitudes de garantía.')
        project = _assert_project_access(project_pk, user)
        handover = Handover.objects.filter(project=project, status=HandoverStatus.SIGNED).first()
        if handover is None:
            return Response({'detail': 'La garantía se activa al firmar el acta de entrega.'}, status=status.HTTP_400_BAD_REQUEST)

        ser = WarrantyClaimSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        photos = _save_photos(request, project, 'warranty')
        claim = ser.save(
            project=project, created_by=user, photo_urls=photos,
            status=ClaimStatus.SUBMITTED, within_warranty=handover.warranty_active,
        )
        notify_team(
            project,
            title=f'{"🚨 " if claim.urgency == "urgent" else ""}Solicitud de garantía G-{claim.number:03d} — {project.name}',
            body=f'{claim.title} · {claim.get_urgency_display()}'
                 + ('' if claim.within_warranty else ' · FUERA del periodo de garantía'),
            notification_type=NotificationType.SYSTEM,
            object_type='warranty_claim', object_id=claim.pk, sender=user,
        )
        return Response(WarrantyClaimSerializer(claim).data, status=status.HTTP_201_CREATED)


class WarrantyClaimDetailView(APIView):
    """PATCH …/warranty-claims/<pk>/ — (equipo) estado, visita y respuesta; avisa al cliente."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, project_pk, pk):
        _require_editor(request.user)
        project = _assert_project_access(project_pk, request.user)
        claim = get_object_or_404(WarrantyClaim, pk=pk, project=project)
        before = (claim.status, claim.visit_at)

        allowed = {k: v for k, v in request.data.items() if k in ('status', 'visit_at', 'resolution_notes', 'urgency')}
        ser = WarrantyClaimSerializer(claim, data=allowed, partial=True)
        ser.is_valid(raise_exception=True)
        claim = ser.save()
        if claim.visit_at and claim.status == ClaimStatus.SUBMITTED:
            claim.status = ClaimStatus.SCHEDULED
        if claim.status == ClaimStatus.RESOLVED and not claim.resolved_at:
            claim.resolved_at = timezone.now()
        claim.save()

        if (claim.status, claim.visit_at) != before:
            rows = [('Solicitud', f'G-{claim.number:03d} · {claim.title}'), ('Estado', claim.get_status_display())]
            if claim.visit_at:
                rows.append(('Visita', _fmt_dt(claim.visit_at)))
            notify_client(
                project,
                title=f'Actualización de tu solicitud de garantía G-{claim.number:03d}',
                intro=claim.resolution_notes or f'Tu solicitud ahora está: {claim.get_status_display().lower()}.',
                rows=rows, badge='Garantía', tab='entrega', cta_label='Ver solicitud',
                notification_type=NotificationType.SYSTEM,
                object_type='warranty_claim', object_id=claim.pk, sender=request.user,
            )
        return Response(WarrantyClaimSerializer(claim).data)


# ─── Satisfacción y referidos ────────────────────────────────────────────────

class FeedbackView(APIView):
    """POST …/feedback/ — encuesta (una vez, tras la entrega)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk):
        if not request.user.is_client:
            raise PermissionDenied('Solo el cliente puede responder la encuesta.')
        project = _assert_project_access(project_pk, request.user)
        if not Handover.objects.filter(project=project, status=HandoverStatus.SIGNED).exists():
            return Response({'detail': 'La encuesta se habilita al recibir la obra.'}, status=status.HTTP_400_BAD_REQUEST)
        if ClientFeedback.objects.filter(project=project).exists():
            return Response({'detail': 'Ya respondiste la encuesta. ¡Gracias!'}, status=status.HTTP_400_BAD_REQUEST)
        ser = ClientFeedbackSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        fb = ser.save(project=project, created_by=request.user)
        notify_team(
            project,
            title=f'{"⭐" if fb.score >= 9 else "📝"} Encuesta de satisfacción: {fb.score}/10 — {project.name}',
            body=(fb.comment[:300] or 'Sin comentario.') + (' · Autoriza testimonio.' if fb.allow_testimonial else ''),
            notification_type=NotificationType.SYSTEM,
            object_type='client_feedback', object_id=fb.pk, sender=request.user,
        )
        return Response(ClientFeedbackSerializer(fb).data, status=status.HTTP_201_CREATED)


class ReferralCreateView(APIView):
    """POST …/referrals/   Body: { name, phone, email?, notes? } — crea un lead 'Referido' en el CRM."""
    permission_classes = [permissions.IsAuthenticated]
    MAX_PER_PROJECT_PER_DAY = 10

    def post(self, request, project_pk):
        user = request.user
        if not user.is_client:
            raise PermissionDenied('Solo el cliente puede enviar referidos.')
        project = _assert_project_access(project_pk, user)
        name  = (request.data.get('name') or '').strip()
        phone = (request.data.get('phone') or '').strip()
        email = (request.data.get('email') or '').strip()
        notes = (request.data.get('notes') or '').strip()[:1000]
        if len(name) < 2 or len(phone) < 6:
            return Response({'detail': 'Indica al menos nombre y teléfono.'}, status=status.HTTP_400_BAD_REQUEST)
        if email:
            from django.core.validators import validate_email
            from django.core.exceptions import ValidationError
            try:
                validate_email(email)
            except ValidationError:
                return Response({'detail': 'El correo no es válido.'}, status=status.HTTP_400_BAD_REQUEST)
        since = timezone.now() - timedelta(days=1)
        if Referral.objects.filter(project=project, created_at__gte=since).count() >= self.MAX_PER_PROJECT_PER_DAY:
            return Response({'detail': 'Has enviado muchos referidos hoy. Intenta mañana.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)

        from apps.crm.models import Lead, LeadSource, Pipeline, PipelineStage
        lead = None
        pipeline = Pipeline.objects.filter(is_default=True).first() or Pipeline.objects.order_by('id').first()
        stage = PipelineStage.objects.filter(pipeline=pipeline).order_by('order').first() if pipeline else None
        if pipeline and stage:
            client_name = project.client.name if project.client_id else str(user)
            lead = Lead.objects.create(
                pipeline=pipeline, stage=stage, full_name=name[:300], phone=phone[:50], email=email,
                source=LeadSource.REFERRAL,
                notes=f'Referido por {client_name} (proyecto "{project.name}").' + (f'\n{notes}' if notes else ''),
            )
        ref = Referral.objects.create(project=project, lead=lead, name=name[:200], phone=phone[:50],
                                      email=email, notes=notes, created_by=user)
        notify_team(
            project,
            title=f'🤝 Nuevo referido de {project.client.name if project.client_id else user} — {name}',
            body=f'{phone}' + (f' · {email}' if email else '') + (' · lead creado en el CRM' if lead else ' · ⚠ sin pipeline en CRM'),
            notification_type=NotificationType.SYSTEM,
            object_type='referral', object_id=ref.pk, sender=user,
        )
        return Response({'id': ref.pk, 'detail': '¡Gracias! Nos pondremos en contacto con tu referido.'},
                        status=status.HTTP_201_CREATED)
