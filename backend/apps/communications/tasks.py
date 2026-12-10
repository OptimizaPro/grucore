from celery import shared_task


@shared_task(name='communications.send_weekly_client_digests')
def send_weekly_client_digests():
    from .digest import send_weekly_digests
    stats = send_weekly_digests()
    return {k: v for k, v in stats.items() if k != 'preview'}
