"""
Selección de acabados: el equipo publica decisiones (piso, grifería, cocina…)
con 2–4 opciones y fecha límite; el cliente elige desde el portal. Si la opción
elegida cuesta más de lo incluido, se genera una orden de cambio.
"""
from decimal import Decimal

from django.conf import settings
from django.db import models


class SelectionCategory(models.TextChoices):
    FLOORING    = 'flooring',    'Pisos'
    TILES       = 'tiles',       'Azulejos / revestimientos'
    COUNTERTOPS = 'countertops', 'Encimeras / tableros'
    CABINETS    = 'cabinets',    'Gabinetes / carpintería'
    FIXTURES    = 'fixtures',    'Grifería y sanitarios'
    LIGHTING    = 'lighting',    'Iluminación'
    PAINT       = 'paint',       'Pintura y colores'
    APPLIANCES  = 'appliances',  'Electrodomésticos'
    OPENINGS    = 'openings',    'Puertas y ventanas'
    OTHER       = 'other',       'Otro'


class SelectionStatus(models.TextChoices):
    DRAFT     = 'draft',     'Borrador'
    OPEN      = 'open',      'Esperando elección del cliente'
    SELECTED  = 'selected',  'Elegido por el cliente'
    CONFIRMED = 'confirmed', 'Confirmado / pedido'
    CANCELLED = 'cancelled', 'Cancelado'


class Selection(models.Model):
    project       = models.ForeignKey('projects.Project', on_delete=models.CASCADE,
                                      related_name='selections', verbose_name='Proyecto')
    phase         = models.ForeignKey('projects.Phase', on_delete=models.SET_NULL, null=True, blank=True,
                                      related_name='selections', verbose_name='Fase')
    title         = models.CharField(max_length=200, verbose_name='Decisión', help_text='Ej: Piso de la cocina')
    category      = models.CharField(max_length=20, choices=SelectionCategory.choices,
                                     default=SelectionCategory.OTHER, verbose_name='Categoría')
    location      = models.CharField(max_length=120, blank=True, verbose_name='Ubicación', help_text='Ej: Cocina, Baño principal')
    description   = models.TextField(blank=True, verbose_name='Indicaciones para el cliente')
    due_date      = models.DateField(null=True, blank=True, verbose_name='Fecha límite para decidir')
    allowance_gtq = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True,
                                        verbose_name='Monto incluido en contrato (GTQ)',
                                        help_text='Informativo. El costo extra de cada opción se define en la opción.')
    status        = models.CharField(max_length=15, choices=SelectionStatus.choices,
                                     default=SelectionStatus.DRAFT, verbose_name='Estado')
    order         = models.PositiveSmallIntegerField(default=0, verbose_name='Orden')

    chosen_option = models.ForeignKey('SelectionOption', on_delete=models.SET_NULL, null=True, blank=True,
                                      related_name='+', verbose_name='Opción elegida')
    chosen_by     = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                      related_name='+', verbose_name='Elegido por')
    chosen_at     = models.DateTimeField(null=True, blank=True, verbose_name='Elegido el')
    client_notes  = models.TextField(blank=True, verbose_name='Comentarios del cliente')
    change_order  = models.ForeignKey('change_orders.ChangeOrder', on_delete=models.SET_NULL, null=True, blank=True,
                                      related_name='selections', verbose_name='Orden de cambio generada')
    published_at  = models.DateTimeField(null=True, blank=True, verbose_name='Publicado el')
    confirmed_at  = models.DateTimeField(null=True, blank=True, verbose_name='Confirmado el')

    created_by    = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                                      related_name='+', verbose_name='Creado por')
    created_at    = models.DateTimeField(auto_now_add=True)
    updated_at    = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name        = 'Selección de acabado'
        verbose_name_plural = 'Selección de acabados'
        ordering            = ['order', 'due_date', 'pk']

    def __str__(self):
        return f'{self.title} — {self.project}'

    @property
    def is_overdue(self):
        from django.utils import timezone
        return bool(self.status == SelectionStatus.OPEN and self.due_date and self.due_date < timezone.localdate())


def _option_upload_to(instance, filename):
    import os
    import uuid
    ext = os.path.splitext(filename)[1].lower()[:10]
    return f'selections/{instance.selection.project_id}/{uuid.uuid4().hex}{ext}'


class SelectionOption(models.Model):
    selection       = models.ForeignKey(Selection, on_delete=models.CASCADE, related_name='options',
                                        verbose_name='Selección')
    name            = models.CharField(max_length=200, verbose_name='Nombre')
    description     = models.TextField(blank=True, verbose_name='Descripción')
    image           = models.ImageField(upload_to=_option_upload_to, null=True, blank=True, verbose_name='Imagen')
    image_url       = models.URLField(blank=True, verbose_name='Imagen (URL externa)')
    price_delta_gtq = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal('0'),
                                          verbose_name='Costo adicional (GTQ)',
                                          help_text='0 = incluido en el contrato. Negativo = crédito a favor del cliente.')
    supplier        = models.CharField(max_length=200, blank=True, verbose_name='Proveedor / marca')
    lead_time_days  = models.PositiveSmallIntegerField(null=True, blank=True, verbose_name='Tiempo de entrega (días)')
    product         = models.ForeignKey('inventory.Product', on_delete=models.SET_NULL, null=True, blank=True,
                                        related_name='selection_options', verbose_name='Producto de inventario')
    is_recommended  = models.BooleanField(default=False, verbose_name='Recomendada')
    order           = models.PositiveSmallIntegerField(default=0, verbose_name='Orden')

    class Meta:
        verbose_name        = 'Opción'
        verbose_name_plural = 'Opciones'
        ordering            = ['order', 'pk']

    def __str__(self):
        return self.name
