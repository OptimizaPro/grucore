"""
Design Studio — catálogo de características, prompt y proveedores de IA.

Añadir un modelo nuevo:
  1. Crear una clase que herede de BaseImageProvider e implementar _one().
  2. Registrarla en PROVIDERS con una clave única.
  3. Añadir la clave a ModelKey en models.py.
"""

from __future__ import annotations

import base64
import logging
import random
import uuid
from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor

import requests
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from .models import MAX_DESIGNS, ArchStyle, DesignSession, ProjectType, SessionType

logger = logging.getLogger(__name__)


# ─── Catálogo de características ──────────────────────────────────────────────
# Fuente única: el frontend lo pide a /api/design-studio/options/.
# Cada opción: key → (etiqueta ES, fragmento de prompt EN).

FEATURE_CHOICES: dict[str, dict[str, tuple[str, str]]] = {
    'amenities': {
        'pool':          ('Piscina',             'swimming pool'),
        'garden':        ('Jardín',              'lush landscaped garden'),
        'terrace':       ('Terraza',             'large outdoor terrace'),
        'rooftop':       ('Rooftop',             'rooftop terrace'),
        'balcony':       ('Balcones',            'balconies'),
        'bbq':           ('Área de BBQ',         'outdoor BBQ and dining area'),
        'fire_pit':      ('Fogata exterior',     'outdoor fire pit lounge'),
        'solar':         ('Paneles solares',     'integrated solar panels on the roof'),
        'double_height': ('Doble altura',        'double-height living space'),
        'big_windows':   ('Ventanales',          'floor-to-ceiling windows'),
        'pergola':       ('Pérgola',             'wooden pergola'),
        'fountain':      ('Fuente / espejo de agua', 'reflecting pool water feature'),
    },
    'materials': {
        'concrete': ('Concreto visto', 'exposed architectural concrete'),
        'wood':     ('Madera',         'warm natural wood cladding'),
        'stone':    ('Piedra',         'natural stone'),
        'glass':    ('Vidrio',         'large glass surfaces'),
        'brick':    ('Ladrillo',       'exposed brick'),
        'metal':    ('Metal / acero',  'black steel details'),
        'stucco':   ('Repello / estuco', 'smooth stucco walls'),
        'marble':   ('Mármol',         'marble'),
        'tile':     ('Teja',           'clay roof tiles'),
    },
    'palette': {
        'neutral': ('Neutros claros',      'light neutral color palette, whites and soft greys'),
        'warm':    ('Cálidos / tierra',    'warm earthy color palette, terracotta, sand and ochre'),
        'dark':    ('Oscuros / contraste', 'dark contrasting palette, charcoal and black accents'),
        'white_wood': ('Blanco y madera',  'white surfaces combined with natural wood tones'),
        'colorful':   ('Colores vivos',    'vibrant Guatemalan-inspired color accents'),
    },
    'setting': {
        'urban':    ('Urbano',          'in an urban residential neighborhood'),
        'suburban': ('Residencial / condominio', 'in a gated residential community'),
        'mountain': ('Montaña',         'on a hillside with mountain and volcano views'),
        'lake':     ('Lago',            'on a lakeside lot with lake views'),
        'beach':    ('Playa',           'near the beach with tropical vegetation'),
        'rural':    ('Campo / finca',   'in a rural countryside setting surrounded by nature'),
    },
    'view': {
        'front':  ('Fachada frontal', 'front facade view'),
        'corner': ('Vista 3/4',       'three-quarter perspective view'),
        'aerial': ('Vista aérea',     'aerial drone view'),
        'back':   ('Jardín trasero',  'view from the backyard'),
    },
    'lighting': {
        'day':    ('Día',        'bright daylight, clear blue sky'),
        'golden': ('Atardecer',  'golden hour lighting'),
        'night':  ('Noche',      'night scene with warm interior lights glowing'),
        'cloudy': ('Nublado',    'soft overcast light'),
    },
    'space': {
        'living':   ('Sala',           'living room'),
        'kitchen':  ('Cocina',         'kitchen'),
        'bathroom': ('Baño',           'bathroom'),
        'bedroom':  ('Dormitorio',     'bedroom'),
        'dining':   ('Comedor',        'dining room'),
        'office':   ('Oficina / estudio', 'home office'),
        'terrace':  ('Terraza',        'outdoor terrace'),
        'facade':   ('Fachada',        'house exterior facade'),
    },
}

MULTI_FEATURES = {'amenities', 'materials'}

# Límites de los campos numéricos: (mín, máx)
NUMERIC_FEATURES: dict[str, tuple[int, int]] = {
    'area_m2':   (10, 20000),
    'bedrooms':  (0, 20),
    'bathrooms': (0, 20),
    'garage':    (0, 10),
}


def feature_options() -> dict:
    """Catálogo serializable para el frontend."""
    return {
        group: [{'value': k, 'label': v[0]} for k, v in opts.items()]
        for group, opts in FEATURE_CHOICES.items()
    }


def clean_features(raw) -> dict:
    """Valida y normaliza las características enviadas. Lanza ValueError si algo es inválido."""
    if not raw:
        return {}
    if not isinstance(raw, dict):
        raise ValueError('features debe ser un objeto JSON.')

    clean: dict = {}
    for key, value in raw.items():
        if value in (None, '', []):
            continue
        if key in NUMERIC_FEATURES:
            lo, hi = NUMERIC_FEATURES[key]
            try:
                num = int(value)
            except (TypeError, ValueError):
                raise ValueError(f'"{key}" debe ser un número entero.')
            if not lo <= num <= hi:
                raise ValueError(f'"{key}" debe estar entre {lo} y {hi}.')
            clean[key] = num
        elif key in MULTI_FEATURES:
            if not isinstance(value, list):
                raise ValueError(f'"{key}" debe ser una lista.')
            invalid = [v for v in value if v not in FEATURE_CHOICES[key]]
            if invalid:
                raise ValueError(f'Valores no válidos en "{key}": {", ".join(map(str, invalid))}')
            clean[key] = list(dict.fromkeys(value))
        elif key in FEATURE_CHOICES:
            if value not in FEATURE_CHOICES[key]:
                raise ValueError(f'Valor no válido en "{key}": {value}')
            clean[key] = value
        # claves desconocidas: se ignoran
    return clean


# ─── Prompt engineering ───────────────────────────────────────────────────────

_STYLE_MAP = {
    ArchStyle.MODERN:        'modern architecture, clean geometric lines, large windows, flat roof, minimalist facade',
    ArchStyle.MINIMALIST:    'minimalist architecture, simple pure forms, neutral palette, open airy spaces, no ornament',
    ArchStyle.MEDITERRANEAN: 'mediterranean architecture, terracotta tiles, arched windows and doorways, whitewashed stucco, courtyard with greenery',
    ArchStyle.INDUSTRIAL:    'industrial style architecture, exposed concrete, structural steel, brick accents, large metal windows',
    ArchStyle.RUSTIC:        'rustic architecture, natural stone, hand-hewn wood beams, warm earth tones, traditional craftsmanship',
    ArchStyle.CONTEMPORARY:  'contemporary architecture, dynamic forms, glass and premium stone cladding, dramatic cantilevers',
    ArchStyle.COLONIAL:      'Guatemalan colonial architecture, symmetrical facade, columns, arched portico, terracotta roof tiles',
}

_PROJECT_TYPE_MAP = {
    ProjectType.HOUSE:      'single-family residential house',
    ProjectType.APARTMENT:  'apartment building',
    ProjectType.COMMERCIAL: 'commercial retail building',
    ProjectType.OFFICE:     'office building',
    ProjectType.OTHER:      'building',
}

_EXTERIOR_SUFFIX = (
    'architectural visualization, photorealistic render, highly detailed, sharp focus, '
    'professional architectural photography, no people, no text, no watermark'
)

_INTERIOR_SUFFIX = (
    'interior design visualization, photorealistic render, highly detailed, '
    'professional interior photography, after renovation, premium finishes, no people, no text'
)

# Cada diseño recibe una variación distinta para que no salgan iguales.
_EXTERIOR_VARIATIONS = [
    'design option A, faithful to the brief',
    'design option B, alternative massing and facade composition',
    'design option C, bolder interpretation with a different material emphasis',
]
_INTERIOR_VARIATIONS = [
    'design option A, faithful to the brief',
    'design option B, alternative layout and furniture arrangement',
    'design option C, bolder interpretation with different finishes and lighting',
]


def _label(group: str, key: str | None) -> str | None:
    if not key:
        return None
    return FEATURE_CHOICES[group][key][1]


def build_prompt(session: DesignSession) -> str:
    """Prompt base a partir de los parámetros y características de la sesión."""
    f = session.features or {}
    style     = _STYLE_MAP.get(session.style, session.style)
    proj_type = _PROJECT_TYPE_MAP.get(session.project_type, session.project_type)
    parts: list[str] = []

    if session.session_type == SessionType.NEW_CONSTRUCTION:
        floors = f'{session.floors}-story ' if session.floors else ''
        parts.append(f'{floors}{proj_type}, {style}')

        program = []
        if f.get('area_m2'):
            program.append(f'approximately {f["area_m2"]} square meters')
        if f.get('bedrooms'):
            program.append(f'{f["bedrooms"]} bedrooms')
        if f.get('bathrooms'):
            program.append(f'{f["bathrooms"]} bathrooms')
        if f.get('garage'):
            program.append(f'garage for {f["garage"]} car{"s" if f["garage"] > 1 else ""}')
        if program:
            parts.append(', '.join(program))

        parts.append(_label('view', f.get('view')) or 'exterior view')
        if setting := _label('setting', f.get('setting')):
            parts.append(setting)
        else:
            parts.append('landscaped surroundings')
    else:
        space = _label('space', f.get('space')) or 'interior space'
        parts.append(f'renovated {space}, {proj_type}, {style}')
        if f.get('area_m2'):
            parts.append(f'approximately {f["area_m2"]} square meters')

    if amenities := [FEATURE_CHOICES['amenities'][a][1] for a in f.get('amenities', [])]:
        parts.append('featuring ' + ', '.join(amenities))
    if materials := [FEATURE_CHOICES['materials'][m][1] for m in f.get('materials', [])]:
        parts.append('materials: ' + ', '.join(materials))
    if palette := _label('palette', f.get('palette')):
        parts.append(palette)

    extra = (session.extra_description or '').strip()
    if extra:
        parts.append(extra)

    if session.session_type == SessionType.NEW_CONSTRUCTION:
        parts.append(_label('lighting', f.get('lighting')) or 'golden hour lighting')
        parts.append(_EXTERIOR_SUFFIX)
    else:
        parts.append(_label('lighting', f.get('lighting')) or 'natural light')
        parts.append(_INTERIOR_SUFFIX)

    return ', '.join(parts)


def build_prompts(session: DesignSession) -> tuple[str, list[str]]:
    """Devuelve (prompt base, un prompt por diseño solicitado)."""
    base = build_prompt(session)
    n = max(1, min(session.num_designs or 1, MAX_DESIGNS))
    variations = _EXTERIOR_VARIATIONS if session.session_type == SessionType.NEW_CONSTRUCTION else _INTERIOR_VARIATIONS
    if n == 1:
        return base, [base]
    return base, [f'{base}, {variations[i]}' for i in range(n)]


# ─── Almacenamiento ───────────────────────────────────────────────────────────

def save_image_bytes(data: bytes, ext: str = 'jpg', folder: str = 'renders') -> str:
    """Guarda en el storage por defecto (Supabase en prod, disco en dev) y devuelve la ruta."""
    name = f'design_studio/{folder}/{uuid.uuid4()}.{ext}'
    return default_storage.save(name, ContentFile(data))


def _download_and_save(url: str) -> str:
    resp = requests.get(url, timeout=60)
    resp.raise_for_status()
    ext = 'png' if 'png' in resp.headers.get('Content-Type', '') else 'jpg'
    return save_image_bytes(resp.content, ext)


def read_input_image(path: str) -> bytes:
    with default_storage.open(path, 'rb') as fh:
        return fh.read()


def _mime_for(data: bytes) -> str:
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'image/webp'
    return 'image/jpeg'


# ─── Proveedores ──────────────────────────────────────────────────────────────

class BaseImageProvider(ABC):
    #: True si el modelo puede partir de una foto (remodelación)
    supports_reference_image = False

    def generate(self, prompts: list[str], reference_images: list[bytes] | None = None) -> list[str]:
        """Genera una imagen por prompt, en paralelo. Devuelve rutas en el storage."""
        refs = reference_images if (reference_images and self.supports_reference_image) else None

        def job(i: int) -> str:
            ref = refs[i % len(refs)] if refs else None
            return self._one(prompts[i], seed=random.randint(1, 2**31 - 1), reference=ref)

        with ThreadPoolExecutor(max_workers=len(prompts)) as pool:
            return list(pool.map(job, range(len(prompts))))

    @abstractmethod
    def _one(self, prompt: str, seed: int, reference: bytes | None) -> str:
        """Genera una imagen y devuelve su ruta en el storage."""


class HuggingFaceFluxSchnellProvider(BaseImageProvider):
    """
    FLUX.1-schnell vía HuggingFace Inference Providers, servido por fal-ai
    (HuggingFace retiró el modelo de su proveedor propio 'hf-inference').
    Requiere HUGGINGFACE_API_TOKEN con permiso de Inference y créditos
    en la cuenta (HuggingFace PRO o créditos prepagados).
    """
    _API_URL = 'https://router.huggingface.co/fal-ai/fal-ai/flux/schnell'

    def _one(self, prompt, seed, reference):
        token = getattr(settings, 'HUGGINGFACE_API_TOKEN', '')
        if not token:
            raise ValueError('HUGGINGFACE_API_TOKEN no está configurado en el servidor.')
        resp = requests.post(
            self._API_URL,
            headers={'Authorization': f'Bearer {token}'},
            json={
                'prompt': prompt, 'image_size': 'landscape_16_9', 'seed': seed,
                'num_images': 1, 'enable_safety_checker': True,
            },
            timeout=120,
        )
        if resp.status_code in (401, 403):
            raise RuntimeError('HuggingFace rechazó el token (HUGGINGFACE_API_TOKEN inválido o sin permiso "Make calls to Inference Providers").')
        if resp.status_code == 402:
            raise RuntimeError(
                'La cuenta de HuggingFace no tiene créditos para generar imágenes. '
                'Activa HuggingFace PRO o compra créditos prepagados, o usa otro modelo (FLUX en fal.ai o GPT Image).'
            )
        if not resp.ok:
            raise RuntimeError(f'HuggingFace ({resp.status_code}): {resp.text[:200]}')
        images = resp.json().get('images') or []
        if not images:
            raise RuntimeError('HuggingFace no devolvió imágenes.')
        return _download_and_save(images[0]['url'])


class OpenAIImageProvider(BaseImageProvider):
    """
    OpenAI Images. Modelo configurable con OPENAI_IMAGE_MODEL (por defecto gpt-image-1).
    Con gpt-image-* la remodelación parte de la foto subida (endpoint /images/edits).
    """
    _BASE = 'https://api.openai.com/v1/images'

    @property
    def model(self) -> str:
        return getattr(settings, 'OPENAI_IMAGE_MODEL', '') or 'gpt-image-1'

    @property
    def supports_reference_image(self) -> bool:  # type: ignore[override]
        return not self.model.startswith('dall-e')

    def _headers(self):
        key = getattr(settings, 'OPENAI_API_KEY', '')
        if not key:
            raise ValueError('OPENAI_API_KEY no está configurado en el servidor.')
        return {'Authorization': f'Bearer {key}'}

    def _one(self, prompt, seed, reference):
        headers = self._headers()
        is_dalle = self.model.startswith('dall-e')

        if reference is not None:
            mime = _mime_for(reference)
            ext = mime.split('/')[1]
            resp = requests.post(
                f'{self._BASE}/edits',
                headers=headers,
                data={'model': self.model, 'prompt': prompt, 'size': '1536x1024', 'n': '1'},
                files={'image': (f'input.{ext}', reference, mime)},
                timeout=180,
            )
        else:
            body = {'model': self.model, 'prompt': prompt[:4000], 'n': 1}
            if is_dalle:
                body.update({'size': '1792x1024', 'response_format': 'b64_json', 'quality': 'standard'})
            else:
                body.update({'size': '1536x1024'})
            resp = requests.post(f'{self._BASE}/generations', headers=headers, json=body, timeout=180)

        if not resp.ok:
            try:
                msg = resp.json().get('error', {}).get('message', '')
            except ValueError:
                msg = resp.text[:200]
            raise RuntimeError(f'OpenAI ({resp.status_code}): {msg}')

        item = resp.json()['data'][0]
        if item.get('b64_json'):
            return save_image_bytes(base64.b64decode(item['b64_json']), 'png')
        return _download_and_save(item['url'])


class FalFluxProProvider(BaseImageProvider):
    """
    fal.ai — FLUX1.1 [pro] para texto→imagen y FLUX [dev] image-to-image para remodelación.
    Requiere FAL_API_KEY.
    """
    supports_reference_image = True
    _TEXT_URL  = 'https://fal.run/fal-ai/flux-pro/v1.1'
    _IMAGE_URL = 'https://fal.run/fal-ai/flux/dev/image-to-image'

    def _one(self, prompt, seed, reference):
        key = getattr(settings, 'FAL_API_KEY', '')
        if not key:
            raise ValueError('FAL_API_KEY no está configurado en el servidor.')
        headers = {'Authorization': f'Key {key}'}

        if reference is not None:
            data_uri = f'data:{_mime_for(reference)};base64,{base64.b64encode(reference).decode()}'
            url, body = self._IMAGE_URL, {
                'image_url': data_uri, 'prompt': prompt, 'strength': 0.85, 'seed': seed,
                'num_images': 1, 'enable_safety_checker': True,
            }
        else:
            url, body = self._TEXT_URL, {
                'prompt': prompt, 'image_size': 'landscape_16_9', 'seed': seed,
                'num_images': 1, 'enable_safety_checker': True, 'output_format': 'jpeg',
            }

        resp = requests.post(url, headers=headers, json=body, timeout=180)
        if resp.status_code in (401, 403):
            raise RuntimeError('fal.ai rechazó la clave (FAL_API_KEY inválida o revocada).')
        if resp.status_code == 402 or 'balance' in resp.text.lower():
            raise RuntimeError('La cuenta de fal.ai no tiene saldo. Recarga créditos en fal.ai/dashboard/billing.')
        if not resp.ok:
            raise RuntimeError(f'fal.ai ({resp.status_code}): {resp.text[:200]}')
        images = resp.json().get('images') or []
        if not images:
            raise RuntimeError('fal.ai no devolvió imágenes.')
        return _download_and_save(images[0]['url'])


class FalFluxSchnellProvider(FalFluxProProvider):
    """fal.ai — FLUX.1 [schnell]: rápido y económico, solo texto→imagen. Requiere FAL_API_KEY."""
    supports_reference_image = False
    _TEXT_URL = 'https://fal.run/fal-ai/flux/schnell'


PROVIDERS: dict[str, type[BaseImageProvider]] = {
    'flux_schnell_hf': HuggingFaceFluxSchnellProvider,
    'dalle3_openai':   OpenAIImageProvider,
    'flux_pro_fal':    FalFluxProProvider,
    'flux_schnell_fal': FalFluxSchnellProvider,
}


def get_provider(model_key: str) -> BaseImageProvider:
    cls = PROVIDERS.get(model_key)
    if cls is None:
        raise ValueError(f'Modelo desconocido: {model_key}')
    return cls()
