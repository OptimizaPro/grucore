"""
Contratos de obra generados desde el ERP y firmados en el portal de cliente.
"""
from django.conf import settings
from django.db import models


class LegalReviewStatus(models.TextChoices):
    PENDING  = 'pending',  'Pendiente de revisión legal'
    APPROVED = 'approved', 'Aprobada por el abogado'


class ContractTemplate(models.Model):
    name         = models.CharField(max_length=200, verbose_name='Nombre')
    body         = models.TextField(verbose_name='Texto del contrato',
                                    help_text='"## Título" = cláusula · {{grupo.campo}} = dato · {{tabla_pagos}} = tabla de hitos.')
    legal_status = models.CharField(max_length=15, choices=LegalReviewStatus.choices,
                                    default=LegalReviewStatus.PENDING, verbose_name='Revisión legal',
                                    help_text='Mientras esté pendiente, los PDFs llevan la marca "BORRADOR — PENDIENTE DE REVISIÓN LEGAL". Se gestiona en ERP → Configuración de empresa.')
    legal_notes  = models.TextField(blank=True, verbose_name='Notas de la revisión legal')
    legal_approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                          related_name='+', verbose_name='Aprobada por')
    legal_approved_at = models.DateTimeField(null=True, blank=True, verbose_name='Aprobada el')
    updated_by   = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                     related_name='+', verbose_name='Última edición por')
    is_default   = models.BooleanField(default=True, verbose_name='Plantilla por defecto')
    created_at   = models.DateTimeField(auto_now_add=True)
    updated_at   = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name        = 'Plantilla de contrato'
        verbose_name_plural = 'Plantillas de contrato'
        ordering            = ['-is_default', '-updated_at']

    def __str__(self):
        return f'{self.name} ({self.get_legal_status_display()})'

    @classmethod
    def get_default(cls):
        """Plantilla por defecto; si no existe, crea el borrador base (pendiente de revisión legal)."""
        tpl = cls.objects.filter(is_default=True).order_by('-updated_at').first() or cls.objects.first()
        if tpl is None:
            from .default_template import DEFAULT_TEMPLATE_BODY, DEFAULT_TEMPLATE_NAME
            tpl = cls.objects.create(name=DEFAULT_TEMPLATE_NAME, body=DEFAULT_TEMPLATE_BODY,
                                     legal_status=LegalReviewStatus.PENDING, is_default=True)
        return tpl


class ContractStatus(models.TextChoices):
    DRAFT      = 'draft',      'Borrador (interno)'
    SENT       = 'sent',       'Enviado al cliente para firma'
    SIGNED     = 'signed',     'Firmado'
    SUPERSEDED = 'superseded', 'Sustituido por otra versión'
    CANCELLED  = 'cancelled',  'Anulado'


class Contract(models.Model):
    project        = models.ForeignKey('projects.Project', on_delete=models.CASCADE,
                                       related_name='contracts', verbose_name='Proyecto')
    template       = models.ForeignKey(ContractTemplate, on_delete=models.SET_NULL, null=True, blank=True,
                                       related_name='contracts', verbose_name='Plantilla')
    number         = models.CharField(max_length=40, unique=True, verbose_name='Número')
    version        = models.PositiveSmallIntegerField(default=1, verbose_name='Versión')
    status         = models.CharField(max_length=15, choices=ContractStatus.choices,
                                      default=ContractStatus.DRAFT, verbose_name='Estado')
    data           = models.JSONField(default=dict, verbose_name='Datos del contrato (instantánea)')
    template_body  = models.TextField(verbose_name='Texto usado (instantánea)')
    legal_draft    = models.BooleanField(default=True, verbose_name='Plantilla pendiente de revisión legal')
    document       = models.OneToOneField('documents.Document', on_delete=models.SET_NULL, null=True, blank=True,
                                          related_name='contract', verbose_name='Documento (PDF)')

    requires_legalization = models.BooleanField(default=False, verbose_name='Requiere firma manuscrita legalizada')
    legalization_notes    = models.TextField(blank=True, verbose_name='Notas de legalización')

    sent_at            = models.DateTimeField(null=True, blank=True, verbose_name='Enviado el')
    company_signed_by  = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                           related_name='+', verbose_name='Firmado por (constructora)')
    company_signed_at  = models.DateTimeField(null=True, blank=True, verbose_name='Firmado por constructora el')
    sent_pdf_sha256    = models.CharField(max_length=64, blank=True, verbose_name='Huella SHA-256 de la versión enviada')
    client_signer_name = models.CharField(max_length=200, blank=True, verbose_name='Firmante (cliente)')
    client_signed_at   = models.DateTimeField(null=True, blank=True, verbose_name='Firmado por cliente el')
    client_ip_address  = models.GenericIPAddressField(null=True, blank=True, verbose_name='IP del cliente')
    client_user_agent  = models.CharField(max_length=300, blank=True, verbose_name='Navegador del cliente')

    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True,
                                   related_name='+', verbose_name='Generado por')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name        = 'Contrato'
        verbose_name_plural = 'Contratos'
        ordering            = ['-created_at']

    def __str__(self):
        return f'{self.number} — {self.project}'
