"""
Entrega y postventa: recorrido final, acta de entrega firmada, garantía,
solicitudes de garantía, encuesta de satisfacción y referidos.
"""
import calendar
from datetime import date

from django.conf import settings
from django.db import models
from django.utils import timezone


def add_months(d: date, months: int) -> date:
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


class HandoverStatus(models.TextChoices):
    PLANNING          = 'planning',          'En preparación'
    WALKTHROUGH       = 'walkthrough',       'Recorrido final programado'
    PENDING_SIGNATURE = 'pending_signature', 'Acta lista para firma del cliente'
    SIGNED            = 'signed',            'Entregado (acta firmada)'


class Handover(models.Model):
    project            = models.OneToOneField('projects.Project', on_delete=models.CASCADE,
                                              related_name='handover', verbose_name='Proyecto')
    status             = models.CharField(max_length=20, choices=HandoverStatus.choices,
                                          default=HandoverStatus.PLANNING, verbose_name='Estado')
    walkthrough_at     = models.DateTimeField(null=True, blank=True, verbose_name='Recorrido final')
    warranty_months    = models.PositiveSmallIntegerField(default=12, verbose_name='Garantía (meses)')
    delivered_on       = models.DateField(null=True, blank=True, verbose_name='Fecha de entrega')
    notes              = models.TextField(blank=True, verbose_name='Notas para el cliente',
                                          help_text='Visible en el portal y en el acta.')
    company_signed_by  = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                           related_name='+', verbose_name='Firmado por (constructora)')
    company_signed_at  = models.DateTimeField(null=True, blank=True, verbose_name='Firmado por constructora el')
    client_signer_name = models.CharField(max_length=200, blank=True, verbose_name='Nombre del firmante (cliente)')
    client_signed_at   = models.DateTimeField(null=True, blank=True, verbose_name='Firmado por cliente el')
    client_ip_address  = models.GenericIPAddressField(null=True, blank=True, verbose_name='IP del cliente')
    created_at         = models.DateTimeField(auto_now_add=True)
    updated_at         = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name        = 'Entrega de proyecto'
        verbose_name_plural = 'Entregas de proyecto'

    def __str__(self):
        return f'Entrega — {self.project}'

    @property
    def warranty_ends_on(self):
        return add_months(self.delivered_on, self.warranty_months) if self.delivered_on else None

    @property
    def warranty_active(self):
        end = self.warranty_ends_on
        return bool(end and timezone.localdate() <= end)


class ClaimUrgency(models.TextChoices):
    LOW    = 'low',    'Puede esperar'
    NORMAL = 'normal', 'Normal'
    URGENT = 'urgent', 'Urgente (fuga, eléctrico, seguridad)'


class ClaimStatus(models.TextChoices):
    SUBMITTED = 'submitted', 'Recibida'
    IN_REVIEW = 'in_review', 'En revisión'
    SCHEDULED = 'scheduled', 'Visita programada'
    RESOLVED  = 'resolved',  'Resuelta'
    REJECTED  = 'rejected',  'No cubierta por garantía'


class WarrantyClaim(models.Model):
    project          = models.ForeignKey('projects.Project', on_delete=models.CASCADE,
                                         related_name='warranty_claims', verbose_name='Proyecto')
    number           = models.PositiveIntegerField(editable=False, verbose_name='Número')
    title            = models.CharField(max_length=200, verbose_name='Problema')
    description      = models.TextField(verbose_name='Descripción')
    location         = models.CharField(max_length=150, blank=True, verbose_name='Ubicación')
    urgency          = models.CharField(max_length=10, choices=ClaimUrgency.choices, default=ClaimUrgency.NORMAL,
                                        verbose_name='Urgencia')
    photo_urls       = models.JSONField(default=list, blank=True, verbose_name='Fotos')
    status           = models.CharField(max_length=15, choices=ClaimStatus.choices, default=ClaimStatus.SUBMITTED,
                                        verbose_name='Estado')
    within_warranty  = models.BooleanField(default=True, verbose_name='Dentro del periodo de garantía')
    visit_at         = models.DateTimeField(null=True, blank=True, verbose_name='Visita programada')
    resolution_notes = models.TextField(blank=True, verbose_name='Respuesta / resolución (visible al cliente)')
    resolved_at      = models.DateTimeField(null=True, blank=True, verbose_name='Resuelta el')
    created_by       = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                                         related_name='+', verbose_name='Reportada por')
    created_at       = models.DateTimeField(auto_now_add=True)
    updated_at       = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name        = 'Solicitud de garantía'
        verbose_name_plural = 'Solicitudes de garantía'
        ordering            = ['-created_at']
        constraints = [models.UniqueConstraint(fields=['project', 'number'], name='uniq_warranty_claim_number')]

    def save(self, *args, **kwargs):
        if not self.pk:
            last = WarrantyClaim.objects.filter(project=self.project).aggregate(models.Max('number'))['number__max'] or 0
            self.number = last + 1
        super().save(*args, **kwargs)

    def __str__(self):
        return f'G-{self.number:03d} {self.title}'


class ClientFeedback(models.Model):
    project           = models.OneToOneField('projects.Project', on_delete=models.CASCADE,
                                             related_name='client_feedback', verbose_name='Proyecto')
    score             = models.PositiveSmallIntegerField(verbose_name='¿Nos recomendarías? (0–10)')
    comment           = models.TextField(blank=True, verbose_name='Comentario')
    allow_testimonial = models.BooleanField(default=False, verbose_name='Autoriza usarlo como testimonio')
    created_by        = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                                          related_name='+', verbose_name='Cliente')
    created_at        = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name        = 'Encuesta de satisfacción'
        verbose_name_plural = 'Encuestas de satisfacción'
        ordering            = ['-created_at']

    def __str__(self):
        return f'{self.project} — {self.score}/10'

    @property
    def nps_group(self):
        return 'promoter' if self.score >= 9 else 'passive' if self.score >= 7 else 'detractor'


class Referral(models.Model):
    project    = models.ForeignKey('projects.Project', on_delete=models.CASCADE, related_name='referrals',
                                   verbose_name='Proyecto que refiere')
    lead       = models.ForeignKey('crm.Lead', on_delete=models.SET_NULL, null=True, blank=True,
                                   related_name='referral', verbose_name='Lead creado')
    name       = models.CharField(max_length=200, verbose_name='Nombre')
    phone      = models.CharField(max_length=50, verbose_name='Teléfono')
    email      = models.EmailField(blank=True, verbose_name='Email')
    notes      = models.TextField(blank=True, verbose_name='Notas')
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                                   related_name='+', verbose_name='Referido por')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name        = 'Referido'
        verbose_name_plural = 'Referidos'
        ordering            = ['-created_at']

    def __str__(self):
        return f'{self.name} (referido de {self.project})'
