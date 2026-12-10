from django.apps import AppConfig


class CoreConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.core'
    verbose_name = 'Core'

    def ready(self):
        import apps.core.signals  # noqa: F401

        # Admin de Django: solo superusuarios (+ grupos permitidos). Ver apps/core/admin_security.py
        from django.contrib import admin
        from .admin_security import admin_has_permission
        admin.site.has_permission = admin_has_permission
