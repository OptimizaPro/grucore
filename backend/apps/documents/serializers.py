import os
from rest_framework import serializers
from .models import Document, RFI, Submittal, PunchItem


ALLOWED_DOCUMENT_EXTENSIONS = {
    '.pdf', '.png', '.jpg', '.jpeg', '.webp',
    '.doc', '.docx', '.xls', '.xlsx', '.dwg', '.dxf',
}
MAX_DOCUMENT_SIZE = 25 * 1024 * 1024


class DocumentSerializer(serializers.ModelSerializer):
    """
    Un documento lleva un archivo subido (`file`, multipart) o un enlace externo (`file_url`).
    Al leer, si hay archivo, `file_url` devuelve un enlace firmado de corta duración.
    """
    uploaded_by_name = serializers.StringRelatedField(source='uploaded_by', read_only=True)
    file             = serializers.FileField(write_only=True, required=False, allow_null=True)
    has_file         = serializers.SerializerMethodField()

    class Meta:
        model  = Document
        fields = '__all__'
        # project lo fija la vista desde la URL (antes era obligatorio en el cuerpo y el ERP no lo enviaba)
        read_only_fields = ('id', 'project', 'uploaded_by', 'created_at', 'updated_at')

    def get_has_file(self, obj):
        return bool(obj.file)

    def validate_file(self, f):
        if f is None:
            return f
        import os
        ext = os.path.splitext(f.name)[1].lower()
        if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
            raise serializers.ValidationError(
                'Formato no permitido. Sube PDF, imagen (JPG, PNG, WEBP), Word, Excel o plano (DWG, DXF).')
        if f.size > MAX_DOCUMENT_SIZE:
            raise serializers.ValidationError('El archivo no puede superar 25 MB.')
        return f

    def validate(self, attrs):
        has_new_file = bool(attrs.get('file'))
        url = attrs.get('file_url', getattr(self.instance, 'file_url', '') if self.instance else '')
        has_old_file = bool(self.instance and self.instance.file)
        if not (has_new_file or url or has_old_file):
            raise serializers.ValidationError({'file': 'Sube un archivo o indica el enlace del documento.'})
        if has_new_file:
            f = attrs['file']
            attrs['file_name'] = attrs.get('file_name') or os.path.basename(f.name)[:300]
            attrs['file_size_kb'] = max(1, round(f.size / 1024))
            attrs['file_url'] = ''  # el archivo subido sustituye al enlace externo
        elif attrs.get('file_url') and has_old_file:
            attrs['file'] = None    # se cambió a un enlace externo: se descarta el archivo
        return attrs

    def update(self, instance, validated_data):
        old = instance.file if instance.file else None
        new_file = 'file' in validated_data and validated_data['file'] != old
        obj = super().update(instance, validated_data)
        if new_file and old:
            old.storage.delete(old.name)  # no dejar archivos huérfanos al reemplazar
        return obj

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if obj.file:
            from .document_files import signed_document_url
            data['file_url'] = signed_document_url(obj, self.context.get('request'))
        return data


class RFISerializer(serializers.ModelSerializer):
    submitted_by_name = serializers.StringRelatedField(source='submitted_by', read_only=True)
    assigned_to_name  = serializers.StringRelatedField(source='assigned_to', read_only=True)
    answered_by_name  = serializers.StringRelatedField(source='answered_by', read_only=True)

    class Meta:
        model  = RFI
        fields = '__all__'
        read_only_fields = (
            'id', 'number',
            'submitted_by', 'assigned_to', 'answered_by',
            'answered_at', 'created_at', 'updated_at',
        )


class SubmittalSerializer(serializers.ModelSerializer):
    submitted_by_name = serializers.StringRelatedField(source='submitted_by', read_only=True)
    reviewed_by_name  = serializers.StringRelatedField(source='reviewed_by', read_only=True)

    class Meta:
        model  = Submittal
        fields = '__all__'
        read_only_fields = (
            'id', 'number',
            'submitted_by', 'reviewed_by',
            'created_at', 'updated_at',
        )


class PunchItemSerializer(serializers.ModelSerializer):
    assigned_to_name = serializers.StringRelatedField(source='assigned_to', read_only=True)
    created_by_name  = serializers.StringRelatedField(source='created_by', read_only=True)

    class Meta:
        model  = PunchItem
        fields = '__all__'
        read_only_fields = (
            'id', 'number',
            'assigned_to', 'created_by',
            'resolved_at', 'created_at', 'updated_at',
        )
