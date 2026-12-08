import logging
import threading

from celery import shared_task
from django.conf import settings
from django.db import close_old_connections

from .models import DesignSession, SessionStatus, SessionType
from .services import build_prompts, get_provider, read_input_image

logger = logging.getLogger(__name__)


def run_generation(session_id: int) -> None:
    """
    prompt → proveedor de IA → guarda rutas → actualiza la sesión.
    El frontend consulta GET /api/design-studio/sessions/{id}/ hasta 'completed' o 'failed'.
    """
    try:
        session = DesignSession.objects.get(pk=session_id)
    except DesignSession.DoesNotExist:
        return

    session.status = SessionStatus.GENERATING
    session.save(update_fields=['status', 'updated_at'])

    try:
        provider = get_provider(session.model_key)
        base_prompt, prompts = build_prompts(session)

        references = None
        if session.session_type == SessionType.REMODEL and session.input_images:
            references = [read_input_image(p) for p in session.input_images]

        session.prompt_used = base_prompt
        session.renders     = provider.generate(prompts, reference_images=references)
        session.status      = SessionStatus.COMPLETED
        session.error_message = ''
        session.save(update_fields=['renders', 'prompt_used', 'status', 'error_message', 'updated_at'])

    except Exception as exc:  # noqa: BLE001 — se reporta al usuario
        logger.exception('Design Studio: falló la sesión %s', session_id)
        session.status        = SessionStatus.FAILED
        session.error_message = str(exc)[:1000]
        session.save(update_fields=['status', 'error_message', 'updated_at'])


@shared_task
def generate_renders_task(session_id: int) -> None:
    run_generation(session_id)


def _run_in_thread(session_id: int) -> None:
    try:
        run_generation(session_id)
    finally:
        close_old_connections()


def dispatch_generation(session_id: int) -> None:
    """
    Con DESIGN_STUDIO_USE_CELERY=True usa el worker de Celery; si no (por defecto,
    p. ej. Railway sin worker) ejecuta la generación en un hilo en segundo plano.
    """
    if getattr(settings, 'DESIGN_STUDIO_USE_CELERY', False):
        generate_renders_task.delay(session_id)
    else:
        threading.Thread(target=_run_in_thread, args=(session_id,), daemon=True).start()
