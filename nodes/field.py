"""JSON Field node."""

from __future__ import annotations

import json

from comfy_api.latest import io

from ..utils.coercion import coerce_field_value, normalize_field_execute_args
from ..utils.constants import ARRAY_SEPARATORS, FIELD_TYPES, JSON_CATEGORY
from ..utils.merge import build_nested_from_path
from ..utils.parsing import parse_key_path


class JsonField(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="JsonFieldNode",
            display_name="JSON Field",
            category=JSON_CATEGORY,
            description="Create one typed key/value field for JSON object assembly.",
            inputs=[
                io.String.Input(
                    "key",
                    tooltip="Dot-separated path (e.g. camera.lens). Supports array indexing (items[0]) and hyphens (lens-mm).",
                ),
                io.Combo.Input(
                    "type",
                    options=FIELD_TYPES,
                    tooltip=(
                        "How to interpret the value. 'int' and 'float' coerce to numbers; "
                        "'array' splits by separator; 'object' parses as JSON."
                    ),
                ),
                io.Combo.Input("array_separator", options=ARRAY_SEPARATORS, default="newline", optional=True),
                io.String.Input(
                    "value",
                    multiline=True,
                    default="",
                    tooltip=(
                        "Value to assign. For arrays: one item per line (or JSON array syntax). "
                        "For objects: valid JSON object."
                    ),
                ),
            ],
            outputs=[io.String.Output(display_name="FIELD_JSON")],
        )

    @classmethod
    def execute(cls, key: str, type: str, array_separator: str = "newline", value: str = ""):
        key = (key or "").strip()
        if not key:
            raise ValueError("JSON Field: key is required.")

        field_type = type
        try:
            array_separator, value = normalize_field_execute_args(field_type, array_separator, value)
            typed_value = coerce_field_value(field_type, value, array_separator=array_separator)
            path = parse_key_path(key)
            nested_obj = build_nested_from_path(path, typed_value)
            field_json = json.dumps(nested_obj, ensure_ascii=False)
            return io.NodeOutput(field_json)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"JSON Field key/value error: {exc}") from exc
