"""Monto en letras (español) para contratos: 197500.50 → "CIENTO NOVENTA Y SIETE MIL QUINIENTOS QUETZALES CON 50/100"."""
from decimal import Decimal, ROUND_HALF_UP

_UNITS = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez',
          'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho',
          'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro',
          'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve']
_TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']
_HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos',
             'seiscientos', 'setecientos', 'ochocientos', 'novecientos']


def _below_thousand(n: int) -> str:
    if n == 0:
        return ''
    if n == 100:
        return 'cien'
    h, rest = divmod(n, 100)
    parts = [_HUNDREDS[h]] if h else []
    if rest < 30:
        parts.append(_UNITS[rest])
    else:
        t, u = divmod(rest, 10)
        parts.append(_TENS[t] + (f' y {_UNITS[u]}' if u else ''))
    return ' '.join(p for p in parts if p)


def int_to_words(n: int) -> str:
    if n == 0:
        return 'cero'
    words = []
    millions, rest = divmod(n, 1_000_000)
    thousands, units = divmod(rest, 1000)
    if millions:
        words.append('un millón' if millions == 1 else f'{int_to_words(millions)} millones')
    if thousands:
        words.append('mil' if thousands == 1 else f'{_below_thousand(thousands)} mil')
    if units:
        words.append(_below_thousand(units))
    text = ' '.join(words)
    # Apócope antes de sustantivo: "veintiuno mil" → "veintiún mil", "uno mil" no ocurre
    return text.replace('veintiuno mil', 'veintiún mil').replace(' uno mil', ' un mil')


def amount_in_words(amount, currency_singular='quetzal', currency_plural='quetzales') -> str:
    value = Decimal(str(amount or 0)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    whole = int(value)
    cents = int((value - whole) * 100)
    words = int_to_words(whole)
    if words.endswith('veintiuno'):
        words = words[:-9] + 'veintiún'
    elif words.endswith('uno'):
        words = words[:-3] + 'un'
    currency = currency_singular if whole == 1 else currency_plural
    joiner = ' de ' if words.endswith(('millón', 'millones')) else ' '
    return f'{words}{joiner}{currency} con {cents:02d}/100'.upper()
