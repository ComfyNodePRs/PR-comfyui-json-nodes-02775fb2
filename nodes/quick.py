"""Quick JSON node."""

from __future__ import annotations

import json

from comfy_api.latest import io

from ..utils.constants import JSON_CATEGORY
from ..utils.parsing import autogrow_sort_key, parse_quick_json_entry

QUICK_JSON_SLOT_COUNT = 8


class QuickJsonNode(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        entry_inputs = [
            io.String.Input(
                f"entry_{index}",
                display_name=f"entry {index + 1}",
                default="",
                optional=True,
                tooltip="Format: key=value or key: value",
            )
            for index in range(QUICK_JSON_SLOT_COUNT)
        ]
        return io.Schema(
            node_id="JsonObjectFromFieldsNode",
            display_name="Quick JSON",
            category=JSON_CATEGORY,
            description="Build a small JSON object from inline `key=value` or `key: value` entries.",
            inputs=[*entry_inputs, io.Boolean.Input("pretty_print", default=True)],
            outputs=[io.String.Output(display_name="JSON_TEXT")],
        )

    @classmethod
    def execute(
        cls,
        entry_0: str = "",
        entry_1: str = "",
        entry_2: str = "",
        entry_3: str = "",
        entry_4: str = "",
        entry_5: str = "",
        entry_6: str = "",
        entry_7: str = "",
        pretty_print: bool = True,
    ):
        output: dict[str, str] = {}
        entries = {
            "entry_0": entry_0,
            "entry_1": entry_1,
            "entry_2": entry_2,
            "entry_3": entry_3,
            "entry_4": entry_4,
            "entry_5": entry_5,
            "entry_6": entry_6,
            "entry_7": entry_7,
        }

        for input_name in sorted(entries, key=autogrow_sort_key):
            parsed_entry = parse_quick_json_entry(entries[input_name])
            if parsed_entry is None:
                continue
            entry_key, entry_value = parsed_entry
            output[entry_key] = entry_value

        json_text = json.dumps(output, ensure_ascii=False, indent=2 if pretty_print else None)
        return io.NodeOutput(json_text)
