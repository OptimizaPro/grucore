from django.contrib import admin
from unfold.admin import ModelAdmin
from .models import CompanySettings, CostCenter, CostCode


@admin.register(CompanySettings)
class CompanySettingsAdmin(ModelAdmin):
    fieldsets = (
        ('Identidad visual', {
            'fields': (('logo', 'logo_light'),),
        }),
        ('Textos', {
            'fields': ('name', 'tagline', 'description'),
        }),
        ('Contacto público (sitio web y footer)', {
            'fields': ('phone', 'email', 'address'),
        }),
        ('Redes sociales', {
            'fields': ('whatsapp', 'instagram', 'linkedin', 'facebook'),
        }),
        ('Datos legales (contratos)', {
            'fields': (('legal_name', 'tax_id'), 'legal_address', ('legal_rep_name', 'legal_rep_title')),
        }),
        ('Datos para pagos (portal de cliente)', {
            'fields': (('bank_name', 'bank_account_type'), ('bank_account_name', 'bank_account_number'), 'payment_instructions'),
        }),
        ('Auditoría', {
            'fields': ('updated_at',),
            'classes': ('collapse',),
        }),
    )
    readonly_fields = ('updated_at',)

    def has_add_permission(self, request):
        return not CompanySettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CostCenter)
class CostCenterAdmin(ModelAdmin):
    list_display  = ('code', 'name', 'center_type', 'is_active')
    list_filter   = ('center_type', 'is_active')
    search_fields = ('code', 'name')
    ordering      = ('code',)

    fieldsets = (
        (None, {
            'fields': (('code', 'name'), ('center_type', 'is_active')),
        }),
    )


@admin.register(CostCode)
class CostCodeAdmin(ModelAdmin):
    list_display  = ('code', 'description', 'category', 'cost_behavior', 'default_account', 'is_active')
    list_filter   = ('category', 'cost_behavior', 'is_active')
    search_fields = ('code', 'description')
    ordering      = ('code',)
    autocomplete_fields = ('default_account',)

    fieldsets = (
        (None, {
            'fields': (
                ('code', 'description'),
                ('category', 'cost_behavior'),
                ('default_account', 'is_active'),
            ),
        }),
    )
