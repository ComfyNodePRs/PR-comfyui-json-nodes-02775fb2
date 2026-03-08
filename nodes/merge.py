"""JSON Object Merge node."""

from __future__ import annotations

import json

from comfy_api.latest import _io, io

from ..utils.constants import DUPLICATE_KEY_POLICIES, JSON_CATEGORY
from ..utils.errors import errors_text
from ..utils.merge import humanize_input_name, merge_json_objects
from ..utils.parsing import autogrow_sort_key

MERGE_INPUT_TEMPLATE_NAME = "json_object"
MERGE_INPUT_PREFIX = f"{MERGE_INPUT_TEMPLATE_NAME}_"


def humanize_merge_input_name(name: str) -> str:
    """Keep Merge duplicate-key messages stable across old and new autogrow prefixes."""
    if name.startswith(MERGE_INPUT_PREFIX):
        suffix = name[len(MERGE_INPUT_PREFIX) :]
        name = f"object_{suffix}"
    return humanize_input_name(name, "object")


class JsonObjectMerge(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        object_template = _io.Autogrow.TemplatePrefix(
            input=io.String.Input(MERGE_INPUT_TEMPLATE_NAME, multiline=True, default="", force_input=True),
            prefix=MERGE_INPUT_PREFIX,
            min=2,
            max=64,
        )
        return io.Schema(
            node_id="JsonObjectMergeNode",
            display_name="JSON Object Merge",
            category=JSON_CATEGORY,
            description="Merge multiple JSON object strings with autogrow inputs.",
            inputs=[
                _io.Autogrow.Input("objects", template=object_template),
                io.Combo.Input(
                    "duplicate_key_policy",
                    options=DUPLICATE_KEY_POLICIES,
                    default="error",
                    tooltip="What to do when multiple inputs contain the same key: error (reject), overwrite (last wins), or keep_first (first wins).",
                ),
                io.Boolean.Input("pretty_print", default=True),
            ],
            outputs=[io.String.Output(display_name="JSON_TEXT")],
        )

    @classmethod
    def execute(
        cls,
        objects: _io.Autogrow.Type,
        duplicate_key_policy: str = "error",
        pretty_print: bool = True,
    ):
        objects = objects or {}
        errors: list[dict[str, str]] = []
        merged = merge_json_objects(
            sorted(
                ((humanize_merge_input_name(name), raw) for name, raw in objects.items()),
                key=lambda item: autogrow_sort_key(item[0]),
            ),
            conflict_policy=duplicate_key_policy,
            errors=errors,
        )
        if errors:
            raise ValueError(errors_text(errors) or "JSON Object Merge failed")
        json_text = json.dumps(merged, ensure_ascii=False, indent=2 if pretty_print else None)
        return io.NodeOutput(json_text)
