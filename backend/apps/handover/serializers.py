from rest_framework import serializers

from .models import ClientFeedback, Handover, WarrantyClaim


class HandoverSerializer(serializers.ModelSerializer):
    status_display        = serializers.CharField(source='get_status_display', read_only=True)
    warranty_ends_on      = serializers.ReadOnlyField()
    warranty_active       = serializers.ReadOnlyField()
    company_signed_by_name = serializers.StringRelatedField(source='company_signed_by', read_only=True)

    class Meta:
        model  = Handover
        fields = (
            'id', 'project', 'status', 'status_display', 'walkthrough_at', 'warranty_months', 'delivered_on',
            'warranty_ends_on', 'warranty_active', 'notes',
            'company_signed_by_name', 'company_signed_at', 'client_signer_name', 'client_signed_at',
            'created_at', 'updated_at',
        )
        read_only_fields = (
            'project', 'status', 'company_signed_at', 'client_signer_name', 'client_signed_at',
        )

    def validate_warranty_months(self, v):
        if not 0 < v <= 120:
            raise serializers.ValidationError('Entre 1 y 120 meses.')
        return v


class WarrantyClaimSerializer(serializers.ModelSerializer):
    status_display  = serializers.CharField(source='get_status_display', read_only=True)
    urgency_display = serializers.CharField(source='get_urgency_display', read_only=True)
    created_by_name = serializers.StringRelatedField(source='created_by', read_only=True)

    class Meta:
        model  = WarrantyClaim
        fields = (
            'id', 'project', 'number', 'title', 'description', 'location', 'urgency', 'urgency_display',
            'photo_urls', 'status', 'status_display', 'within_warranty', 'visit_at', 'resolution_notes',
            'resolved_at', 'created_by_name', 'created_at', 'updated_at',
        )
        read_only_fields = ('project', 'number', 'photo_urls', 'within_warranty', 'resolved_at')


class ClientFeedbackSerializer(serializers.ModelSerializer):
    nps_group = serializers.ReadOnlyField()

    class Meta:
        model  = ClientFeedback
        fields = ('id', 'score', 'comment', 'allow_testimonial', 'nps_group', 'created_at')

    def validate_score(self, v):
        if v > 10:
            raise serializers.ValidationError('La puntuación va de 0 a 10.')
        return v
