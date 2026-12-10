from rest_framework import serializers

from .models import Contract
from .services import missing_fields


class ContractSerializer(serializers.ModelSerializer):
    status_display         = serializers.CharField(source='get_status_display', read_only=True)
    company_signed_by_name = serializers.StringRelatedField(source='company_signed_by', read_only=True)
    created_by_name        = serializers.StringRelatedField(source='created_by', read_only=True)
    pdf_url                = serializers.SerializerMethodField()
    amount                 = serializers.SerializerMethodField()
    missing_fields         = serializers.SerializerMethodField()

    class Meta:
        model  = Contract
        fields = (
            'id', 'project', 'number', 'version', 'status', 'status_display', 'legal_draft',
            'amount', 'pdf_url', 'missing_fields', 'requires_legalization', 'legalization_notes',
            'sent_at', 'company_signed_by_name', 'company_signed_at',
            'client_signer_name', 'client_signed_at', 'sent_pdf_sha256',
            'created_by_name', 'created_at', 'updated_at',
        )
        read_only_fields = [f for f in fields if f not in ('requires_legalization', 'legalization_notes')]

    def get_pdf_url(self, obj):
        if obj.document_id and obj.document.file:
            from apps.documents.document_files import signed_document_url
            return signed_document_url(obj.document, self.context.get('request'))
        return None

    def get_amount(self, obj):
        return (obj.data.get('contrato') or {}).get('monto', '')

    def get_missing_fields(self, obj):
        return missing_fields(obj.template_body, obj.data)
