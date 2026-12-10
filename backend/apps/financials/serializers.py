from rest_framework import serializers
from .models import Expense, Invoice, PaymentReceipt


class ExpenseSerializer(serializers.ModelSerializer):
    submitted_by_name = serializers.StringRelatedField(source='submitted_by', read_only=True)
    approved_by_name  = serializers.StringRelatedField(source='approved_by', read_only=True)

    class Meta:
        model  = Expense
        fields = '__all__'
        read_only_fields = (
            'id', 'submitted_by', 'approved_by',
            'approved_at', 'created_at', 'updated_at',
        )


class InvoiceSerializer(serializers.ModelSerializer):
    created_by_name = serializers.StringRelatedField(source='created_by', read_only=True)
    total_with_tax  = serializers.ReadOnlyField()
    is_overdue      = serializers.ReadOnlyField()

    class Meta:
        model  = Invoice
        fields = '__all__'
        read_only_fields = (
            'id', 'created_by',
            'paid_at', 'created_at', 'updated_at',
        )


class PaymentReceiptSerializer(serializers.ModelSerializer):
    file_url          = serializers.SerializerMethodField()
    method_display    = serializers.CharField(source='get_method_display', read_only=True)
    status_display    = serializers.CharField(source='get_status_display', read_only=True)
    submitted_by_name = serializers.StringRelatedField(source='submitted_by', read_only=True)
    reviewed_by_name  = serializers.StringRelatedField(source='reviewed_by', read_only=True)
    invoice_number    = serializers.CharField(source='invoice.invoice_number', read_only=True, default=None)
    milestone_name    = serializers.CharField(source='milestone.name', read_only=True, default=None)

    class Meta:
        model  = PaymentReceipt
        fields = (
            'id', 'project', 'invoice', 'invoice_number', 'milestone', 'milestone_name',
            'amount_gtq', 'payment_date', 'method', 'method_display', 'reference',
            'file', 'file_url', 'notes',
            'status', 'status_display', 'submitted_by_name', 'reviewed_by_name',
            'reviewed_at', 'review_notes', 'created_at',
        )
        read_only_fields = (
            'project', 'status', 'reviewed_at', 'review_notes', 'created_at',
        )
        extra_kwargs = {'file': {'write_only': True}}

    ALLOWED_TYPES = ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
    MAX_SIZE      = 10 * 1024 * 1024

    def get_file_url(self, obj):
        """Enlace firmado de corta duración (el archivo es privado)."""
        if not obj.file:
            return None
        from .receipt_files import signed_receipt_url
        return signed_receipt_url(obj, self.context.get('request'))

    def validate_file(self, f):
        if getattr(f, 'content_type', None) not in self.ALLOWED_TYPES:
            raise serializers.ValidationError('Sube un PDF o una imagen (JPG, PNG, WEBP o HEIC).')
        if f.size > self.MAX_SIZE:
            raise serializers.ValidationError('El archivo no puede superar 10 MB.')
        return f

    def validate_amount_gtq(self, value):
        if value <= 0:
            raise serializers.ValidationError('El monto debe ser mayor que cero.')
        return value

    def validate(self, attrs):
        project = self.context['project']
        invoice   = attrs.get('invoice')
        milestone = attrs.get('milestone')
        if invoice and invoice.project_id != project.pk:
            raise serializers.ValidationError({'invoice': 'La factura no pertenece a este proyecto.'})
        if milestone and milestone.project_id != project.pk:
            raise serializers.ValidationError({'milestone': 'El hito no pertenece a este proyecto.'})
        return attrs
