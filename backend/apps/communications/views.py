from django.db.models import Count, IntegerField, Max, OuterRef, Subquery, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from rest_framework import generics, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.filters import SearchFilter, OrderingFilter
from django_filters.rest_framework import DjangoFilterBackend

from apps.projects.models import Project
from .models import Notification, NotificationType, ProjectMessage
from .serializers import NotificationSerializer, ProjectMessageSerializer


# ─── Notificaciones ───────────────────────────────────────────────────────────

class NotificationListView(generics.ListAPIView):
    serializer_class   = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends    = [DjangoFilterBackend, OrderingFilter]
    filterset_fields   = ['is_read', 'notification_type']
    ordering_fields    = ['created_at']
    ordering           = ['-created_at']

    def get_queryset(self):
        return Notification.objects.filter(recipient=self.request.user)


class NotificationMarkReadView(APIView):
    """
    POST /api/notifications/<pk>/read/

    Marca una notificación individual como leída.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        notification = get_object_or_404(Notification, pk=pk, recipient=request.user)

        if not notification.is_read:
            notification.is_read = True
            notification.read_at = timezone.now()
            notification.save(update_fields=['is_read', 'read_at'])

        return Response(NotificationSerializer(notification).data)


class NotificationMarkAllReadView(APIView):
    """
    POST /api/notifications/read-all/

    Marca todas las notificaciones no leídas del usuario como leídas.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        now = timezone.now()
        updated = Notification.objects.filter(
            recipient=request.user,
            is_read=False,
        ).update(is_read=True, read_at=now)

        return Response({'detail': f'{updated} notificaciones marcadas como leídas.'})


# ─── Mensajes de proyecto ─────────────────────────────────────────────────────

def accessible_projects(user):
    """Mismas reglas de visibilidad que ProjectListView."""
    qs = Project.objects.all()
    if user.role in ('admin', 'project_manager') or user.is_superuser:
        return qs
    if user.role == 'client_portal':
        return qs.filter(client__portal_user=user)
    return qs.filter(phases__phase_tasks__assigned_to=user).distinct()


def _get_accessible_project(user, project_pk):
    project = get_object_or_404(Project, pk=project_pk)
    if not accessible_projects(user).filter(pk=project.pk).exists():
        raise PermissionDenied('No tienes acceso a este proyecto.')
    return project


class ProjectMessageListCreateView(generics.ListCreateAPIView):
    serializer_class   = ProjectMessageSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class   = None   # el chat necesita el historial completo
    filter_backends    = [SearchFilter, OrderingFilter]
    search_fields      = ['body']
    ordering_fields    = ['created_at']
    ordering           = ['created_at']

    def get_queryset(self):
        _get_accessible_project(self.request.user, self.kwargs['project_pk'])
        # Only return top-level messages (replies are nested via serializer)
        return ProjectMessage.objects.filter(
            project_id=self.kwargs['project_pk'],
            parent__isnull=True,
        ).select_related('author').prefetch_related('replies__author')

    def perform_create(self, serializer):
        project = _get_accessible_project(self.request.user, self.kwargs['project_pk'])
        serializer.save(project=project, author=self.request.user)


class ProjectMessageDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class   = ProjectMessageSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        _get_accessible_project(self.request.user, self.kwargs['project_pk'])
        return ProjectMessage.objects.filter(
            project_id=self.kwargs['project_pk'],
        ).prefetch_related('replies')


# ─── Bandeja de mensajes (ERP) ────────────────────────────────────────────────

class MessageInboxView(APIView):
    """
    GET /api/messages/inbox/

    Una fila por proyecto con mensajes: último mensaje, total y no leídos
    (no leídos = notificaciones MESSAGE_RECEIVED pendientes del usuario).
    Solo para usuarios internos.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if user.is_client:
            raise PermissionDenied('Solo disponible para el equipo interno.')

        unread_sq = (
            Notification.objects.filter(
                recipient=user,
                project=OuterRef('pk'),
                notification_type=NotificationType.MESSAGE_RECEIVED,
                is_read=False,
            )
            .order_by()
            .values('project')
            .annotate(c=Count('pk'))
            .values('c')
        )
        last_msg_sq = (
            ProjectMessage.objects.filter(project=OuterRef('pk'))
            .order_by('-created_at')
            .values('pk')[:1]
        )
        projects = (
            accessible_projects(user)
            .filter(messages__isnull=False)
            .select_related('client')
            .annotate(
                message_count=Count('messages', distinct=True),
                last_message_at=Max('messages__created_at'),
                unread_count=Coalesce(Subquery(unread_sq, output_field=IntegerField()), Value(0)),
                last_message_id=Subquery(last_msg_sq),
            )
            .order_by('-last_message_at')
        )
        projects = list(projects)
        last_msgs = ProjectMessage.objects.select_related('author').in_bulk(
            [p.last_message_id for p in projects if p.last_message_id]
        )

        rows = []
        for p in projects:
            m = last_msgs.get(p.last_message_id)
            rows.append({
                'project_id':      p.pk,
                'project_name':    p.name,
                'client_name':     p.client.name if p.client_id else '',
                'message_count':   p.message_count,
                'unread_count':    p.unread_count,
                'last_message_at': p.last_message_at,
                'last_message': {
                    'body':             m.body,
                    'author_name':      str(m.author) if m.author else '',
                    'author_is_client': bool(m.author and m.author.is_client),
                } if m else None,
            })
        return Response({
            'results':      rows,
            'total_unread': sum(r['unread_count'] for r in rows),
        })


class MessageInboxMarkReadView(APIView):
    """
    POST /api/messages/inbox/<project_pk>/read/

    Marca como leídas las notificaciones de mensajes de ese proyecto.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, project_pk):
        updated = Notification.objects.filter(
            recipient=request.user,
            project_id=project_pk,
            notification_type=NotificationType.MESSAGE_RECEIVED,
            is_read=False,
        ).update(is_read=True, read_at=timezone.now())
        return Response({'updated': updated})
