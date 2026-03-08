"""Lightweight ComfyUI V3 API stubs used by unit tests."""

from __future__ import annotations

import sys
import types
from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class FakeInputDef:
    id: str
    kind: str
    optional: bool = False
    kwargs: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class FakeOutputDef:
    display_name: str | None
    kind: str
    kwargs: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class FakeSchema:
    node_id: str
    display_name: str
    category: str
    description: str
    inputs: list[Any]
    outputs: list[FakeOutputDef]
    is_output_node: bool = False


class FakeNodeOutput(tuple):
    """Tuple-like node output with optional UI payload support."""

    def __new__(cls, *values: Any, ui: dict[str, Any] | None = None):
        instance = super().__new__(cls, values)
        instance.ui = ui or {}
        return instance


def _mk_input(kind: str):
    def factory(input_id: str, **kwargs: Any) -> FakeInputDef:
        optional = kwargs.pop("optional", False)
        return FakeInputDef(id=input_id, kind=kind, optional=bool(optional), kwargs=kwargs)

    return staticmethod(factory)


def _mk_output(kind: str):
    def factory(display_name: str | None = None, **kwargs: Any) -> FakeOutputDef:
        return FakeOutputDef(display_name=display_name, kind=kind, kwargs=kwargs)

    return staticmethod(factory)


class FakeIO:
    class ComfyNode:
        pass

    class String:
        Input = _mk_input("STRING")
        Output = _mk_output("STRING")

    class Combo:
        Input = _mk_input("COMBO")

    class Boolean:
        Input = _mk_input("BOOLEAN")
        Output = _mk_output("BOOLEAN")

    class Int:
        Input = _mk_input("INT")
        Output = _mk_output("INT")

    Schema = FakeSchema
    NodeOutput = FakeNodeOutput


class FakeAutogrow:
    @dataclass(slots=True)
    class TemplatePrefix:
        input: FakeInputDef
        prefix: str = ""
        min: int = 1
        max: int = 64

    @dataclass(slots=True)
    class Input:
        id: str
        template: FakeAutogrow.TemplatePrefix | None = None

    Type = dict


class FakeComfyExtension:
    pass


def install_fake_comfy_api() -> None:
    latest = types.ModuleType("comfy_api.latest")
    latest.io = FakeIO
    latest.ComfyExtension = FakeComfyExtension
    latest._io = types.SimpleNamespace(Autogrow=FakeAutogrow)

    comfy_api = types.ModuleType("comfy_api")
    comfy_api.latest = latest

    sys.modules["comfy_api"] = comfy_api
    sys.modules["comfy_api.latest"] = latest

    typing_extensions = types.ModuleType("typing_extensions")
    typing_extensions.override = lambda fn: fn
    sys.modules["typing_extensions"] = typing_extensions
