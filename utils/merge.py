"""JSON object merge helpers for ComfyUI JSON nodes."""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

from .errors import push_error


def format_object_path(path: tuple[str, ...]) -> str:
    return ".".join(path)


def resolve_origin_label(origins: dict[tuple[str, ...], str], path: tuple[str, ...]) -> str | None:
    current = path
    while current:
        if current in origins:
            return origins[current]
        current = current[:-1]
    return None


def humanize_input_name(name: str, fallback_prefix: str) -> str:
    head, separator, tail = name.rpartition("_")
    if separator and tail.isdigit():
        prefix = head.replace("_", " ").strip() or fallback_prefix
        return f"{prefix} {int(tail)}"
    return name.replace("_", " ").strip() or fallback_prefix


def build_nested_from_path(path: list[tuple[str, int | None]], typed_value: Any) -> dict[str, Any]:
    if not path:
        return {}

    root: dict[str, Any] = {}
    cursor: Any = root

    for index, (name, array_index) in enumerate(path):
        is_last = index == len(path) - 1

        if array_index is None:
            if is_last:
                cursor[name] = typed_value
                return root
            if name not in cursor or not isinstance(cursor[name], dict):
                cursor[name] = {}
            cursor = cursor[name]
            continue

        if name not in cursor or not isinstance(cursor[name], list):
            cursor[name] = []
        array_value: list[Any] = cursor[name]
        while len(array_value) <= array_index:
            array_value.append(None)

        if is_last:
            array_value[array_index] = typed_value
            return root

        if array_value[array_index] is None or not isinstance(array_value[array_index], dict):
            array_value[array_index] = {}
        cursor = array_value[array_index]

    return root


def deep_merge_dict(
    dst: dict[str, Any],
    src: dict[str, Any],
    *,
    source_label: str,
    conflict_policy: str = "overwrite",
    errors: list[dict[str, str]] | None = None,
    path: tuple[str, ...] = (),
    origins: dict[tuple[str, ...], str] | None = None,
) -> dict[str, Any]:
    for key, value in src.items():
        sub_path = (*path, key)
        if key in dst and isinstance(dst[key], dict) and isinstance(value, dict):
            deep_merge_dict(
                dst[key],
                value,
                source_label=source_label,
                conflict_policy=conflict_policy,
                errors=errors,
                path=sub_path,
                origins=origins,
            )
            continue

        if key in dst and not (isinstance(dst[key], dict) and isinstance(value, dict)):
            if conflict_policy == "keep_first":
                continue
            if conflict_policy == "error":
                if errors is not None:
                    existing_source = resolve_origin_label(origins or {}, sub_path) or "existing object"
                    display_path = format_object_path(sub_path)
                    push_error(
                        errors,
                        display_path,
                        f"Duplicate key '{display_path}' in {existing_source} and {source_label}.",
                        "duplicate_key",
                    )
                continue

        dst[key] = value
        if origins is not None:
            origins[sub_path] = source_label
    return dst


def load_json_object(raw: str, path: str, errors: list[dict[str, str]]) -> dict[str, Any] | None:
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        push_error(errors, path, f"Invalid JSON: {exc}", "invalid_json")
        return None

    if not isinstance(parsed, dict):
        push_error(errors, path, "Input is not a JSON object", "invalid_object")
        return None
    return parsed


def merge_json_objects(
    inputs: Iterable[tuple[str, str]],
    *,
    conflict_policy: str,
    errors: list[dict[str, str]],
) -> dict[str, Any]:
    merged: dict[str, Any] = {}
    origins: dict[tuple[str, ...], str] = {}
    for source_label, raw in inputs:
        text = (raw or "").strip()
        if not text:
            continue
        parsed = load_json_object(text, source_label, errors)
        if parsed is not None:
            deep_merge_dict(
                merged,
                parsed,
                source_label=source_label,
                conflict_policy=conflict_policy,
                errors=errors,
                origins=origins,
            )
    return merged
