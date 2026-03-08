"""ComfyUI V3 JSON-building and validation nodes."""

from __future__ import annotations

from comfy_api.latest import ComfyExtension, io
from typing_extensions import override

from .array import JsonArrayMerge
from .field import JsonField
from .merge import JsonObjectMerge
from .quick import QuickJsonNode
from .root import JsonRootObject


class JsonExtension(ComfyExtension):
    @override
    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return [
            JsonField,
            QuickJsonNode,
            JsonArrayMerge,
            JsonObjectMerge,
            JsonRootObject,
        ]


async def comfy_entrypoint() -> JsonExtension:
    return JsonExtension()


__all__ = [
    "JsonExtension",
    "JsonArrayMerge",
    "JsonField",
    "JsonObjectMerge",
    "JsonRootObject",
    "QuickJsonNode",
    "comfy_entrypoint",
]
