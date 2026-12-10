from django.contrib import admin
from unfold.admin import ModelAdmin, TabularInline

from apps.core.admin_mixins import CRUDActionsMixin

from .models import Selection, SelectionOption


class SelectionOptionInline(TabularInline):
    model  = SelectionOption
    extra  = 0
    fields = ('name', 'price_delta_gtq', 'supplier', 'lead_time_days', 'is_recommended', 'image', 'image_url', 'order')


@admin.register(Selection)
class SelectionAdmin(CRUDActionsMixin, ModelAdmin):
    list_display    = ('title', 'project', 'category', 'status', 'due_date', 'chosen_option', 'change_order')
    list_filter     = ('status', 'category')
    search_fields   = ('title', 'location', 'project__name')
    date_hierarchy  = 'due_date'
    inlines         = [SelectionOptionInline]
    readonly_fields = ('chosen_by', 'chosen_at', 'published_at', 'confirmed_at', 'created_by', 'created_at', 'updated_at')

    fieldsets = (
        (None, {
            'fields': (
                ('project', 'phase'),
                ('title', 'category'),
                ('location', 'due_date'),
                ('allowance_gtq', 'status'),
                'description',
            ),
        }),
        ('Elección del cliente', {
            'fields': (('chosen_option', 'chosen_by', 'chosen_at'), 'client_notes', 'change_order'),
        }),
        ('Auditoría', {
            'fields': (('published_at', 'confirmed_at'), ('created_by', 'created_at', 'updated_at')),
            'classes': ['collapse'],
        }),
    )
