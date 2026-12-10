from rest_framework import serializers

from .models import Selection, SelectionOption


class SelectionOptionSerializer(serializers.ModelSerializer):
    image_display_url = serializers.SerializerMethodField()

    class Meta:
        model  = SelectionOption
        fields = (
            'id', 'selection', 'name', 'description', 'image', 'image_url', 'image_display_url',
            'price_delta_gtq', 'supplier', 'lead_time_days', 'product', 'is_recommended', 'order',
        )
        read_only_fields = ('selection',)
        extra_kwargs = {'image': {'write_only': True, 'required': False}}

    def get_image_display_url(self, obj):
        if obj.image:
            request = self.context.get('request')
            url = obj.image.url
            return request.build_absolute_uri(url) if request and url.startswith('/') else url
        return obj.image_url or None

    def validate_image(self, f):
        if f and f.size > 8 * 1024 * 1024:
            raise serializers.ValidationError('La imagen no puede superar 8 MB.')
        return f


class SelectionSerializer(serializers.ModelSerializer):
    options            = SelectionOptionSerializer(many=True, read_only=True)
    category_display   = serializers.CharField(source='get_category_display', read_only=True)
    status_display     = serializers.CharField(source='get_status_display', read_only=True)
    phase_name         = serializers.CharField(source='phase.name', read_only=True, default=None)
    chosen_by_name     = serializers.StringRelatedField(source='chosen_by', read_only=True)
    change_order_number = serializers.IntegerField(source='change_order.number', read_only=True, default=None)
    change_order_status = serializers.CharField(source='change_order.status', read_only=True, default=None)
    is_overdue         = serializers.ReadOnlyField()

    class Meta:
        model  = Selection
        fields = (
            'id', 'project', 'phase', 'phase_name', 'title', 'category', 'category_display', 'location',
            'description', 'due_date', 'allowance_gtq', 'status', 'status_display', 'order', 'is_overdue',
            'chosen_option', 'chosen_by_name', 'chosen_at', 'client_notes',
            'change_order', 'change_order_number', 'change_order_status',
            'published_at', 'confirmed_at', 'options', 'created_at', 'updated_at',
        )
        read_only_fields = (
            'project', 'status', 'chosen_option', 'chosen_at', 'client_notes', 'change_order',
            'published_at', 'confirmed_at',
        )

    def validate_phase(self, phase):
        project = self.context.get('project')
        if phase and project and phase.project_id != project.pk:
            raise serializers.ValidationError('La fase no pertenece a este proyecto.')
        return phase
