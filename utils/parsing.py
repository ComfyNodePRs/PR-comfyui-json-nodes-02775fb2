"""Parsing helpers for ComfyUI JSON nodes."""

from __future__ import annotations

import json
from typing import Any

from .constants import AUTOGROW_INDEX_RE, FLOAT_RE, INTEGER_RE, PATH_TOKEN_RE


def coerce_array_item(value: str) -> Any:
    """Best-effort scalar coercion for delimiter-split array items."""
    if INTEGER_RE.fullmatch(value):
        return int(value)
    if FLOAT_RE.fullmatch(value):
        return float(value)

    lowered = value.lower()
    if lowered == "true":
        return True
    if lowered == "false":
        return False
    if lowered == "null":
        return None
    return value


def parse_array(value: str, separator: str = "newline") -> list[Any]:
    """Parse a string into a list."""
    value = (value or "").strip()
    if not value:
        return []
    try:
        parsed = json.loads(value)
        if isinstance(parsed, list):
            return parsed
    except json.JSONDecodeError:
        pass

    if separator == "comma":
        return [coerce_array_item(v.strip()) for v in value.split(",") if v.strip()]
    return [coerce_array_item(v.strip()) for v in value.splitlines() if v.strip()]


def parse_object(value: str) -> dict[str, Any]:
    value = (value or "").strip()
    if not value:
        return {}
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as exc:
        raise ValueError("Object value must be valid JSON object") from exc

    if not isinstance(parsed, dict):
        raise ValueError("Object value must be valid JSON object")
    return parsed


def parse_key_path(key: str) -> list[tuple[str, int | None]]:
    parts = [part.strip() for part in key.split(".") if part.strip()]
    out: list[tuple[str, int | None]] = []
    for part in parts:
        match = PATH_TOKEN_RE.match(part)
        if not match:
            raise ValueError(f"Invalid key path token: {part}")
        name = match.group("name")
        index_raw = match.group("index")
        out.append((name, int(index_raw) if index_raw is not None else None))
    return out


def autogrow_sort_key(name: str) -> tuple[int, str]:
    match = AUTOGROW_INDEX_RE.search(name)
    if match:
        return int(match.group(1)), name
    return 10**9, name


def parse_quick_json_entry(raw_entry: str) -> tuple[str, str] | None:
    entry = (raw_entry or "").strip()
    if not entry:
        return None

    separators = [idx for idx in (entry.find("="), entry.find(":")) if idx >= 0]
    if not separators:
        raise ValueError("Quick JSON entries must use `key=value` or `key: value`.")

    separator_idx = min(separators)
    key = entry[:separator_idx].strip()
    if not key:
        raise ValueError("Quick JSON entry key is required.")

    value = entry[separator_idx + 1 :].strip()
    return key, value
