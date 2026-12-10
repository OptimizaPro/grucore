from django.contrib import admin
from unfold.admin import ModelAdmin

from apps.core.admin_mixins import CRUDActionsMixin

from .models import ClientFeedback, Handover, Referral, WarrantyClaim


@admin.register(Handover)
class HandoverAdmin(CRUDActionsMixin, ModelAdmin):
    list_display    = ('project', 'status', 'walkthrough_at', 'delivered_on', 'warranty_months', 'client_signed_at')
    list_filter     = ('status',)
    search_fields   = ('project__name', 'client_signer_name')
    readonly_fields = ('company_signed_by', 'company_signed_at', 'client_signer_name', 'client_signed_at',
                       'client_ip_address', 'created_at', 'updated_at')
    fieldsets = (
        (None, {'fields': (('project', 'status'), ('walkthrough_at', 'delivered_on', 'warranty_months'), 'notes')}),
        ('Firmas', {'fields': (('company_signed_by', 'company_signed_at'),
                               ('client_signer_name', 'client_signed_at', 'client_ip_address'))}),
        ('Auditoría', {'fields': (('created_at', 'updated_at'),), 'classes': ['collapse']}),
    )


@admin.register(WarrantyClaim)
class WarrantyClaimAdmin(CRUDActionsMixin, ModelAdmin):
    list_display    = ('number', 'title', 'project', 'urgency', 'status', 'within_warranty', 'visit_at', 'created_at')
    list_filter     = ('status', 'urgency', 'within_warranty')
    search_fields   = ('title', 'description', 'project__name')
    readonly_fields = ('number', 'created_by', 'resolved_at', 'created_at', 'updated_at')
    fieldsets = (
        (None, {'fields': (('project', 'number'), ('title', 'urgency'), 'location', 'description', 'photo_urls')}),
        ('Atención', {'fields': (('status', 'within_warranty'), 'visit_at', 'resolution_notes', 'resolved_at')}),
        ('Auditoría', {'fields': (('created_by', 'created_at', 'updated_at'),), 'classes': ['collapse']}),
    )


@admin.register(ClientFeedback)
class ClientFeedbackAdmin(CRUDActionsMixin, ModelAdmin):
    list_display  = ('project', 'score', 'allow_testimonial', 'created_at')
    list_filter   = ('allow_testimonial',)
    search_fields = ('project__name', 'comment')


@admin.register(Referral)
class ReferralAdmin(CRUDActionsMixin, ModelAdmin):
    list_display  = ('name', 'phone', 'email', 'project', 'lead', 'created_at')
    search_fields = ('name', 'phone', 'email', 'project__name')
