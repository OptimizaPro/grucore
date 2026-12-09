from rest_framework import serializers
from django.core.files.storage import default_storage

from .models import DesignSession, ModelKey


class DesignSessionSerializer(serializers.ModelSerializer):
    renders_urls = serializers.SerializerMethodField()
    input_images_urls = serializers.SerializerMethodField()
    saved_documents = serializers.SerializerMethodField()

    class Meta:
        model  = DesignSession
        fields = [
            'id',
            'session_type',
            'style',
            'project_type',
            'floors',
            'extra_description',
            'features',
            'num_designs',
            'model_key',
            'input_images',
            'input_images_urls',
            'renders',
            'renders_urls',
            'saved_documents',
            'status',
            'error_message',
            'prompt_used',
            'lead',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'renders',
            'renders_urls',
            'saved_documents',
            'input_images',
            'input_images_urls',
            'status',
            'error_message',
            'prompt_used',
            'created_at',
            'updated_at',
        ]

    def _build_url(self, request, path: str) -> str:
        if not path:
            return ''
        if path.startswith('http'):
            return path
        url = default_storage.url(path)
        if url.startswith('http') or not request:
            return url
        return request.build_absolute_uri(url)

    def get_renders_urls(self, obj):
        request = self.context.get('request')
        return [self._build_url(request, p) for p in (obj.renders or [])]

    def get_saved_documents(self, obj):
        """Renders de esta sesión ya guardados como documento en algún proyecto."""
        urls = self.get_renders_urls(obj)
        if not urls:
            return []
        from apps.documents.models import Document
        index_of = {u: i for i, u in enumerate(urls)}
        docs = (
            Document.objects.filter(file_url__in=urls)
            .select_related('project')
            .only('id', 'file_url', 'visible_to_client', 'project__id', 'project__name')
        )
        return [
            {
                'render_index': index_of[d.file_url],
                'document': d.id,
                'project': d.project_id,
                'project_name': d.project.name,
                'visible_to_client': d.visible_to_client,
            }
            for d in docs
        ]

    def get_input_images_urls(self, obj):
        request = self.context.get('request')
        return [self._build_url(request, p) for p in (obj.input_images or [])]


class AvailableModelSerializer(serializers.Serializer):
    """Returns the list of available AI models for the frontend dropdown."""
    key         = serializers.CharField()
    label       = serializers.CharField()
    is_free     = serializers.BooleanField()
    description = serializers.CharField()
