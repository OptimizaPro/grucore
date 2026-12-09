import json
import uuid
from datetime import timedelta
from pathlib import Path

from django.core.files.storage import default_storage
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import MAX_DESIGNS, ArchStyle, DesignSession, ModelKey, ProjectType, SessionStatus, SessionType
from .serializers import DesignSessionSerializer, AvailableModelSerializer
from .services import clean_features, feature_options, save_image_bytes
from .tasks import dispatch_generation

MAX_INPUT_IMAGES   = 4
MAX_INPUT_BYTES    = 10 * 1024 * 1024
STALE_AFTER        = timedelta(minutes=10)


# ─── Available models endpoint ────────────────────────────────────────────────

# Orden = orden del selector; el primero es el modelo por defecto.
_AVAILABLE_MODELS = [
    {
        'key':         ModelKey.FLUX_SCHNELL_FAL,
        'label':       'FLUX.1-schnell — fal.ai',
        'is_free':     False,
        'description': 'Rápido y económico, ideal para explorar ideas. Solo texto (no usa tus fotos). Requiere FAL_API_KEY.',
    },
    {
        'key':         ModelKey.FLUX_PRO_FAL,
        'label':       'FLUX1.1-pro — fal.ai',
        'is_free':     False,
        'description': 'Máxima calidad para renders; en remodelación parte de tu foto. Requiere FAL_API_KEY.',
    },
    {
        'key':         ModelKey.DALLE3_OPENAI,
        'label':       'GPT Image — OpenAI',
        'is_free':     False,
        'description': 'Alta calidad; en remodelación parte de tu foto. Requiere OPENAI_API_KEY.',
    },
    {
        'key':         ModelKey.FLUX_SCHNELL_HF,
        'label':       'FLUX.1-schnell — HuggingFace',
        'is_free':     False,
        'description': 'Alternativa vía HuggingFace. Solo texto. Requiere HUGGINGFACE_API_TOKEN con créditos (PRO o prepago).',
    },
]


class AvailableModelsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        serializer = AvailableModelSerializer(_AVAILABLE_MODELS, many=True)
        return Response(serializer.data)


class FeatureOptionsView(APIView):
    """GET /api/design-studio/options/ — catálogo de características y límites."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({'max_designs': MAX_DESIGNS, 'features': feature_options()})


def _expire_stale(qs):
    """Sesiones atascadas (p. ej. el servidor se reinició a mitad) pasan a 'failed'."""
    qs.filter(
        status__in=[SessionStatus.PENDING, SessionStatus.GENERATING],
        updated_at__lt=timezone.now() - STALE_AFTER,
    ).update(
        status=SessionStatus.FAILED,
        error_message='La generación se interrumpió. Intenta de nuevo.',
        updated_at=timezone.now(),
    )


# ─── Generate ─────────────────────────────────────────────────────────────────

class GenerateView(APIView):
    """
    POST /api/design-studio/generate/

    Accepts multipart/form-data:
      - session_type, style, project_type, model_key  (required)
      - floors, extra_description, lead               (optional)
      - images[]                                      (files — required for remodel, optional for new_construction)

    Returns the new DesignSession immediately with status='pending'.
    The frontend polls GET /sessions/{id}/ until status='completed'.
    """
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        data = request.data

        def bad(msg):
            return Response({'detail': msg}, status=status.HTTP_400_BAD_REQUEST)

        # ── Validación ────────────────────────────────────────────────────────
        required = ['session_type', 'style', 'project_type', 'model_key']
        missing  = [f for f in required if not data.get(f)]
        if missing:
            return bad(f'Campos requeridos: {", ".join(missing)}')
        for field, choices in (
            ('session_type', SessionType), ('style', ArchStyle),
            ('project_type', ProjectType), ('model_key', ModelKey),
        ):
            if data.get(field) not in choices.values:
                return bad(f'Valor no válido para {field}.')

        try:
            num_designs = int(data.get('num_designs') or MAX_DESIGNS)
        except (TypeError, ValueError):
            return bad('num_designs debe ser un número.')
        if not 1 <= num_designs <= MAX_DESIGNS:
            return bad(f'Puedes generar entre 1 y {MAX_DESIGNS} diseños.')

        floors = data.get('floors') or None
        if floors is not None:
            try:
                floors = int(floors)
            except (TypeError, ValueError):
                return bad('floors debe ser un número.')
            if not 1 <= floors <= 50:
                return bad('El número de pisos debe estar entre 1 y 50.')

        raw_features = data.get('features') or {}
        if isinstance(raw_features, str):
            try:
                raw_features = json.loads(raw_features)
            except ValueError:
                return bad('features no es JSON válido.')
        try:
            features = clean_features(raw_features)
        except ValueError as exc:
            return bad(str(exc))

        uploaded_files = request.FILES.getlist('images')
        if len(uploaded_files) > MAX_INPUT_IMAGES:
            return bad(f'Máximo {MAX_INPUT_IMAGES} imágenes.')
        for f in uploaded_files:
            if not (f.content_type or '').startswith('image/'):
                return bad(f'"{f.name}" no es una imagen.')
            if f.size > MAX_INPUT_BYTES:
                return bad(f'"{f.name}" supera los 10 MB.')
        if data.get('session_type') == SessionType.REMODEL and not uploaded_files:
            return bad('Para remodelación sube al menos una foto del espacio actual.')

        # ── Guardar imágenes de entrada (storage por defecto: Supabase en prod) ─
        input_images = []
        for f in uploaded_files:
            ext = (Path(f.name).suffix or '.jpg').lstrip('.').lower()
            input_images.append(save_image_bytes(f.read(), ext, folder='input'))

        # ── Lead opcional ─────────────────────────────────────────────────────
        lead = None
        if lead_id := data.get('lead'):
            from apps.crm.models import Lead
            lead = Lead.objects.filter(pk=lead_id).first()

        session = DesignSession.objects.create(
            user              = request.user,
            lead              = lead,
            session_type      = data.get('session_type'),
            style             = data.get('style'),
            project_type      = data.get('project_type'),
            floors            = floors,
            extra_description = (data.get('extra_description') or '')[:2000],
            features          = features,
            num_designs       = num_designs,
            model_key         = data.get('model_key'),
            input_images      = input_images,
            status            = SessionStatus.PENDING,
        )

        transaction.on_commit(lambda: dispatch_generation(session.id))

        serializer = DesignSessionSerializer(session, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)


# ─── Session list & detail ────────────────────────────────────────────────────

class SessionListView(generics.ListAPIView):
    serializer_class   = DesignSessionSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class   = None  # return plain list — frontend expects []

    def get_queryset(self):
        _expire_stale(DesignSession.objects.filter(user=self.request.user))
        return (
            DesignSession.objects
            .filter(user=self.request.user)
            .select_related('lead')
            .order_by('-created_at')
        )


class SessionDetailView(generics.RetrieveAPIView):
    serializer_class   = DesignSessionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = DesignSession.objects.filter(user=self.request.user)
        _expire_stale(qs)
        return qs


# ─── Guardar renders en un proyecto ───────────────────────────────────────────

def _project_queryset_for(user):
    """Proyectos donde el usuario interno puede guardar diseños."""
    from apps.communications.views import accessible_projects
    return accessible_projects(user)


class SaveProjectsView(APIView):
    """
    GET /api/design-studio/projects/?session=<id>
    Proyectos disponibles para guardar renders. Si la sesión está vinculada a un
    lead ya convertido, ese proyecto se marca como sugerido y va primero.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if request.user.is_client:
            return Response({'detail': 'No autorizado.'}, status=status.HTTP_403_FORBIDDEN)

        suggested_id = None
        session_id = request.query_params.get('session')
        if session_id and str(session_id).isdigit():
            session = (
                DesignSession.objects.filter(pk=session_id, user=request.user)
                .select_related('lead').first()
            )
            if session and session.lead_id:
                suggested_id = getattr(session.lead, 'converted_project_id', None)

        qs = _project_queryset_for(request.user).select_related('client').order_by('-created_at')
        results = [
            {
                'id': p.id,
                'name': p.name,
                'client_name': str(p.client) if p.client_id else '',
                'suggested': p.id == suggested_id,
            }
            for p in qs[:300]
        ]
        results.sort(key=lambda r: not r['suggested'])
        return Response(results)


class SaveRenderToProjectView(APIView):
    """
    POST /api/design-studio/sessions/<pk>/save-to-project/
    Body: { render_index, project, title?, description?, visible_to_client? }
    Crea un Documento tipo 'render' en el proyecto apuntando a la imagen generada.
    """
    permission_classes = [permissions.IsAuthenticated]
    parser_classes     = [JSONParser]

    def post(self, request, pk):
        from apps.documents.models import Document, DocumentType

        if request.user.is_client:
            return Response({'detail': 'No autorizado.'}, status=status.HTTP_403_FORBIDDEN)

        session = get_object_or_404(DesignSession, pk=pk, user=request.user)
        if session.status != SessionStatus.COMPLETED or not session.renders:
            return Response({'detail': 'La sesión no tiene renders completados.'}, status=status.HTTP_400_BAD_REQUEST)

        data = request.data
        try:
            index = int(data.get('render_index'))
        except (TypeError, ValueError):
            return Response({'detail': 'render_index inválido.'}, status=status.HTTP_400_BAD_REQUEST)
        if not 0 <= index < len(session.renders):
            return Response({'detail': 'render_index fuera de rango.'}, status=status.HTTP_400_BAD_REQUEST)

        project = _project_queryset_for(request.user).filter(pk=data.get('project')).first()
        if project is None:
            return Response({'detail': 'Proyecto no encontrado o sin acceso.'}, status=status.HTTP_404_NOT_FOUND)

        serializer = DesignSessionSerializer(session, context={'request': request})
        file_url = serializer.get_renders_urls(session)[index]

        existing = Document.objects.filter(project=project, file_url=file_url).first()
        if existing:
            return Response(
                {'detail': 'Este diseño ya está guardado en el proyecto.', 'document': existing.id},
                status=status.HTTP_409_CONFLICT,
            )

        path = session.renders[index]
        try:
            size_kb = default_storage.size(path) // 1024
        except Exception:  # noqa: BLE001 — el tamaño es informativo
            size_kb = 0

        style_label = session.get_style_display()
        title = (str(data.get('title') or '').strip()
                 or f'Diseño {style_label} — opción {index + 1}')[:300]
        description = str(data.get('description') or '').strip() or (
            f'{session.get_session_type_display()} · {session.get_project_type_display()} · '
            f'{style_label} · generado con {session.get_model_key_display()}'
        )

        doc = Document.objects.create(
            project=project,
            document_type=DocumentType.RENDER,
            title=title,
            description=description[:2000],
            file_url=file_url,
            file_name=Path(path).name,
            file_size_kb=size_kb,
            uploaded_by=request.user,
            tags=['design_studio', f'session:{session.id}', f'opcion:{index + 1}'],
            visible_to_client=bool(data.get('visible_to_client', False)),
        )
        return Response(
            {'document': doc.id, 'project': project.id, 'project_name': project.name,
             'render_index': index, 'visible_to_client': doc.visible_to_client},
            status=status.HTTP_201_CREATED,
        )
