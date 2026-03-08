"""JSON Root Object node."""

from __future__ import annotations

import json

from comfy_api.latest import _io, io

from ..utils.constants import DUPLICATE_KEY_POLICIES, JSON_CATEGORY
from ..utils.errors import errors_text, push_error
from ..utils.merge import humanize_input_name, merge_json_objects
from ..utils.parsing import autogrow_sort_key
from ..utils.validation import validate_schema

ROOT_INPUT_TEMPLATE_NAME = "json_input"
ROOT_INPUT_PREFIX = f"{ROOT_INPUT_TEMPLATE_NAME}_"


def humanize_root_input_name(name: str) -> str:
    """Keep Root duplicate-key messages stable across old and new autogrow prefixes."""
    if name.startswith(ROOT_INPUT_PREFIX):
        suffix = name[len(ROOT_INPUT_PREFIX) :]
        name = f"field_{suffix}"
    return humanize_input_name(name, "field")


class JsonRootObject(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        object_template = _io.Autogrow.TemplatePrefix(
            input=io.String.Input(ROOT_INPUT_TEMPLATE_NAME, multiline=True, default="", force_input=True),
            prefix=ROOT_INPUT_PREFIX,
            min=1,
            max=64,
        )
        return io.Schema(
            node_id="JsonRootObjectNode",
            display_name="JSON Root Object",
            category=JSON_CATEGORY,
            description="Preview and validate final JSON object. Accepts dynamic object inputs.",
            inputs=[
                _io.Autogrow.Input("objects", template=object_template),
                io.String.Input("preview_json", multiline=True, default="{}"),
                io.Combo.Input(
                    "duplicate_key_policy",
                    options=DUPLICATE_KEY_POLICIES,
                    default="error",
                    tooltip="What to do when multiple field inputs share the same key: error (reject), overwrite (last wins), or keep_first.",
                ),
                io.String.Input(
                    "schema_json",
                    multiline=True,
                    default="",
                    optional=True,
                    tooltip=(
                        "Optional JSON Schema. Supports type, required, properties, enum, pattern. "
                        "Use 'Create Schema' button to auto-generate from preview."
                    ),
                ),
                io.Boolean.Input(
                    "strict_mode",
                    default=False,
                    tooltip="When enabled, keys not declared in the schema are rejected.",
                ),
                io.Boolean.Input("pretty_print", default=True),
            ],
            outputs=[io.String.Output(display_name="JSON_TEXT")],
            is_output_node=True,
        )

    @classmethod
    def execute(
        cls,
        objects: _io.Autogrow.Type,
        preview_json: str = "{}",
        duplicate_key_policy: str = "error",
        schema_json: str = "",
        strict_mode: bool = False,
        pretty_print: bool = True,
    ):
        objects = objects or {}
        _ = preview_json
        errors: list[dict[str, str]] = []
        parsed_obj = merge_json_objects(
            sorted(
                ((humanize_root_input_name(name), raw) for name, raw in objects.items()),
                key=lambda item: autogrow_sort_key(item[0]),
            ),
            conflict_policy=duplicate_key_policy,
            errors=errors,
        )

        raw_schema = (schema_json or "").strip()
        if raw_schema:
            try:
                parsed_schema = json.loads(raw_schema)
                if not isinstance(parsed_schema, dict):
                    push_error(errors, "$schema", "Schema must be a JSON object", "invalid_schema")
                else:
                    if "type" not in parsed_schema:
                        parsed_schema["type"] = "object"
                    validate_schema(parsed_obj, parsed_schema, "$", strict_mode, errors)
            except json.JSONDecodeError as exc:
                push_error(errors, "$schema", f"Invalid JSON: {exc}", "invalid_schema_json")

        json_text = json.dumps(parsed_obj, ensure_ascii=False, indent=2 if pretty_print else None)
        if errors:
            raise ValueError(errors_text(errors) or "JSON Root Object validation failed")
        return io.NodeOutput(json_text, ui={"text": (json_text,)})
