"""Type coercion helpers for ComfyUI JSON nodes."""

from __future__ import annotations

import json
import math
from typing import Any

from .constants import ARRAY_SEPARATORS
from .parsing import parse_array, parse_object


def coerce_int(value: str) -> int:
    number = float((value or "").strip() or 0)
    if not number.is_integer():
        raise ValueError("Integer value must be a whole number")
    return int(number)


def coerce_field_value(field_type: str, value: str, array_separator: str = "newline") -> Any:
    if field_type == "string":
        return value
    if field_type == "int":
        return coerce_int(value)
    if field_type == "float":
        number = float(value or 0.0)
        if not math.isfinite(number):
            raise ValueError("Float value must be finite (not NaN or Infinity)")
        return number
    if field_type == "boolean":
        return str(value).strip().lower() in {"1", "true", "yes", "on"}
    if field_type == "array":
        raw = (value or "").strip()
        if raw.startswith("["):
            parsed = json.loads(raw)
            if not isinstance(parsed, list):
                raise ValueError("Array value must be valid JSON array")
            return parsed
        return parse_array(value, separator=array_separator)
    if field_type == "object":
        return parse_object(value)
    return value


def normalize_field_execute_args(
    field_type: str,
    array_separator: str = "newline",
    value: str = "",
) -> tuple[str, str]:
    separator = array_separator or "newline"
    raw_value = value
    _ = field_type

    # ComfyUI can omit hidden optional widgets from positional execution.
    # When that happens, the next visible widget shifts into this slot.
    if separator not in ARRAY_SEPARATORS and raw_value == "":
        raw_value = separator
        separator = "newline"

    if separator not in ARRAY_SEPARATORS:
        separator = "newline"

    return separator, raw_value
