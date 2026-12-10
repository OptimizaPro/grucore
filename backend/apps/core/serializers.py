from rest_framework import serializers
from .models import CompanySettings


class CompanySettingsSerializer(serializers.ModelSerializer):
    logo_url       = serializers.SerializerMethodField()
    logo_light_url = serializers.SerializerMethodField()

    class Meta:
        model  = CompanySettings
        fields = [
            'name', 'tagline', 'description',
            'phone', 'email', 'address',
            'whatsapp', 'instagram', 'linkedin', 'facebook',
            'logo_url', 'logo_light_url', 'updated_at',
        ]
        read_only_fields = ['logo_url', 'logo_light_url', 'updated_at']

    def get_logo_url(self, obj):
        if not obj.logo or not obj.logo.name:
            return None
        request = self.context.get('request')
        return request.build_absolute_uri(obj.logo.url) if request else obj.logo.url

    def get_logo_light_url(self, obj):
        if not obj.logo_light or not obj.logo_light.name:
            return None
        request = self.context.get('request')
        return request.build_absolute_uri(obj.logo_light.url) if request else obj.logo_light.url


class CompanyLegalSerializer(serializers.ModelSerializer):
    """Datos legales y bancarios: privados (solo administradores). No van en el endpoint público."""

    class Meta:
        model  = CompanySettings
        fields = [
            'legal_name', 'tax_id', 'legal_address', 'legal_rep_name', 'legal_rep_title',
            'bank_name', 'bank_account_type', 'bank_account_name', 'bank_account_number', 'payment_instructions',
            'updated_at',
        ]
        read_only_fields = ['updated_at']

    def validate_tax_id(self, v):
        v = (v or '').strip().upper()
        import re
        if v and not re.fullmatch(r'[0-9]{1,12}-?[0-9K]|CF', v):
            raise serializers.ValidationError('Formato de NIT no válido (ej: 1234567-8 o 1234567K).')
        return v
