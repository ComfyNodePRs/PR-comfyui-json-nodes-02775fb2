"""JSON Array Merge node."""

from __future__ import annotations

import json
from typing import Any

from comfy_api.latest import _io, io

from ..utils.constants import JSON_CATEGORY
from ..utils.parsing import autogrow_sort_key

ARRAY_INPUT_TEMPLATE_NAME = "item"
ARRAY_INPUT_PREFIX = f"{ARRAY_INPUT_TEMPLATE_NAME}_"


def parse_array_item(raw: str) -> Any:
    text = (raw or "").strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


class JsonArrayMerge(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        item_template = _io.Autogrow.TemplatePrefix(
            input=io.String.Input(ARRAY_INPUT_TEMPLATE_NAME, multiline=True, default="", force_input=True),
            prefix=ARRAY_INPUT_PREFIX,
            min=1,
            max=64,
        )
        return io.Schema(
            node_id="JsonArrayMergeNode",
            display_name="JSON Array Merge",
            category=JSON_CATEGORY,
            description="Build a JSON array from dynamic string inputs.",
            inputs=[
                _io.Autogrow.Input("items", template=item_template),
                io.Boolean.Input("pretty_print", default=True),
            ],
            outputs=[io.String.Output(display_name="JSON_ARRAY")],
        )

    @classmethod
    def execute(cls, items: _io.Autogrow.Type, pretty_print: bool = True):
        items = items or {}
        merged = [parse_array_item(raw) for _, raw in sorted(items.items(), key=lambda item: autogrow_sort_key(item[0]))]
        json_text = json.dumps(merged, ensure_ascii=False, indent=2 if pretty_print else None)
        return io.NodeOutput(json_text)
