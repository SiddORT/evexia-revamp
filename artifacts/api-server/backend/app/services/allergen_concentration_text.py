"""Display form of a saved allergen concentration; matches the portal."""
import re

_VARIANT = re.compile(r"^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:\s*mg/ml)?$", re.IGNORECASE)


def display_concentration(value):
    if value is None:
        return ""
    raw = str(value)
    trimmed = raw.strip()
    match = _VARIANT.fullmatch(trimmed) if len(trimmed) <= 32 else None
    if not match:
        return raw
    integer, _, fraction = match[1].partition(".")
    integer, fraction = integer.lstrip("0") or "0", fraction.rstrip("0")
    key = f"{integer}.{fraction}" if fraction else integer
    return raw if key == "0" else f"{key} mg/mL"
