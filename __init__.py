"""ComfyUI JSON Nodes — entry point."""

try:
    from .nodes import comfy_entrypoint
except ImportError:
    # Running outside ComfyUI package context (e.g. tests load via importlib)
    comfy_entrypoint = None  # type: ignore[assignment]

WEB_DIRECTORY = "./web/js"

__all__ = ["WEB_DIRECTORY", "comfy_entrypoint"]
