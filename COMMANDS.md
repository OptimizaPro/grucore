# Comandos Docker — Grucore

Equivalencias de `make` para Windows (donde `make` no está disponible).

## Servicios

| Acción                 | Comando                           |
|------------------------|-----------------------------------|
| Levantar servicios     | `docker compose up`               |
| Levantar en background | `docker compose up -d`            |
| Detener servicios      | `docker compose down`             |
| Parar sin eliminar contenedores (desde cualquier carpeta) | `docker compose -p grucore stop` |
| Reconstruir imágenes   | `docker compose build --no-cache` |

> **Conflicto de puertos** (`port is already allocated`): otro proyecto está usando 5432/6379/3000/8000.
> Páralo con `docker compose -p <proyecto> stop` (p. ej. `docker compose -p mamugi stop`) y vuelve a ejecutar `docker compose up -d`.

## Logs

| Acción              | Comando                                 |
|---------------------|-----------------------------------------|
| Todos los logs      | `docker compose logs -f`                |
| Solo backend/celery | `docker compose logs -f backend celery` |
| Solo frontend       | `docker compose logs -f frontend`       |

## Django

> **Nota:** `migrate` se ejecuta automáticamente al arrancar el contenedor `backend`.
> Solo necesitas `makemigrations` cuando añades o modificas modelos.

| Acción                             | Comando                                                                |
|------------------------------------|------------------------------------------------------------------------|
| Shell de Django                    | `docker compose exec backend python manage.py shell`                   |
| Crear migraciones (todos los apps) | `docker compose exec backend python manage.py makemigrations`          |
| Crear migraciones (app específica) | `docker compose exec backend python manage.py makemigrations users`    |
| Aplicar migraciones manualmente    | `docker compose exec backend python manage.py migrate`                 |
| Ver migraciones pendientes         | `docker compose exec backend python manage.py showmigrations`          |
| Crear superusuario                 | `docker compose exec backend python manage.py createsuperuser`         |
| Collectstatic                      | `docker compose exec backend python manage.py collectstatic --noinput` |
| Correr tests                       | `docker compose exec backend python manage.py test apps/`              |

## Next.js

| Acción               | Comando                           |
|----------------------|-----------------------------------|
| Shell del contenedor | `docker compose exec frontend sh` |
| Recrear con `node_modules` limpio (si aparece `next: not found` tras reconstruir) | `docker compose up -d -V frontend` |

## Utilidades Windows

Generar secret key (alternativa a `openssl rand -base64 32`):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Instalar `make` en Windows (opcional):

```bash
choco install make
```
