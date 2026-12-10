from django.contrib import admin
from unfold.admin import ModelAdmin

from apps.core.admin_mixins import CRUDActionsMixin

from .default_template import CAMPOS_DISPONIBLES
from .models import Contract, ContractTemplate


@admin.register(ContractTemplate)
class ContractTemplateAdmin(CRUDActionsMixin, ModelAdmin):
    list_display    = ('name', 'legal_status', 'is_default', 'updated_at')
    list_filter     = ('legal_status', 'is_default')
    readonly_fields = ('campos_disponibles', 'created_at', 'updated_at')
    fieldsets = (
        (None, {'fields': (('name', 'is_default'), 'body')}),
        ('Revisión legal', {'fields': ('legal_status', 'legal_notes')}),
        ('Ayuda', {'fields': ('campos_disponibles',), 'classes': ['collapse']}),
        ('Auditoría', {'fields': (('created_at', 'updated_at'),), 'classes': ['collapse']}),
    )

    @admin.display(description='Campos disponibles')
    def campos_disponibles(self, obj):
        from django.utils.html import format_html
        return format_html('<pre style="white-space:pre-wrap">{}</pre>', CAMPOS_DISPONIBLES)


@admin.register(Contract)
class ContractAdmin(CRUDActionsMixin, ModelAdmin):
    list_display    = ('number', 'project', 'version', 'status', 'legal_draft', 'requires_legalization', 'client_signed_at')
    list_filter     = ('status', 'legal_draft', 'requires_legalization')
    search_fields   = ('number', 'project__name', 'client_signer_name')
    readonly_fields = ('number', 'version', 'data', 'template_body', 'legal_draft', 'document', 'sent_at',
                       'company_signed_by', 'company_signed_at', 'sent_pdf_sha256', 'client_signer_name',
                       'client_signed_at', 'client_ip_address', 'client_user_agent', 'created_by', 'created_at', 'updated_at')
    fieldsets = (
        (None, {'fields': (('project', 'number', 'version'), ('status', 'legal_draft'), 'document')}),
        ('Legalización', {'fields': ('requires_legalization', 'legalization_notes')}),
        ('Firmas', {'fields': (('company_signed_by', 'company_signed_at', 'sent_at'), 'sent_pdf_sha256',
                               ('client_signer_name', 'client_signed_at'), ('client_ip_address', 'client_user_agent'))}),
        ('Instantánea', {'fields': ('data', 'template_body'), 'classes': ['collapse']}),
        ('Auditoría', {'fields': (('created_by', 'created_at', 'updated_at'),), 'classes': ['collapse']}),
    )
