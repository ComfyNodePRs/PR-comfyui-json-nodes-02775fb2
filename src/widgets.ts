import type { JsonNode, JsonWidget, WidgetValue } from "./types";

type HiddenWidgetStore = Map<string, { widget: JsonWidget; index: number }>;

export const EXT_ID = "comfyui-json-nodes";
export const ROOT_NODE_TYPES = new Set(["JsonRootObjectNode", "JSON Root Object"]);
export const QUICK_JSON_NODE_TYPES = new Set(["JsonObjectFromFieldsNode", "Quick JSON"]);
export const FIELD_NODE_TYPES = new Set(["JsonFieldNode", "JSON Field"]);
export const OBJECT_NODE_TYPES = new Set([
  "JsonArrayMergeNode",
  "JSON Array Merge",
  "JsonObjectMergeNode",
  "JSON Object Merge",
  ...QUICK_JSON_NODE_TYPES,
]);

export const ROOT_PROTOTYPE_PATCHED = Symbol("jsonNodesRootPrototypePatched");
export const FIELD_PROTOTYPE_PATCHED = Symbol("jsonNodesFieldPrototypePatched");
export const OBJECT_PROTOTYPE_PATCHED = Symbol("jsonNodesObjectPrototypePatched");
const HIDDEN_WIDGETS = Symbol("jsonNodesHiddenWidgets");

export function getWidget(node: JsonNode | null | undefined, name: string): JsonWidget | null {
  return node?.widgets?.find((widget) => widget.name === name) ?? null;
}

function getHiddenWidgetStore(node: JsonNode | null | undefined): HiddenWidgetStore | null {
  if (!node) {
    return null;
  }
  if (!node[HIDDEN_WIDGETS]) {
    node[HIDDEN_WIDGETS] = new Map<string, { widget: JsonWidget; index: number }>();
  }
  return node[HIDDEN_WIDGETS] as HiddenWidgetStore;
}

function getHiddenWidgetEntry(
  node: JsonNode | null | undefined,
  widgetName: string,
): { widget: JsonWidget; index: number } | null {
  return getHiddenWidgetStore(node)?.get(widgetName) ?? null;
}

export function getStoredWidget(node: JsonNode | null | undefined, name: string): JsonWidget | null {
  return getWidget(node, name) ?? getHiddenWidgetEntry(node, name)?.widget ?? null;
}

export function setWidgetValue(node: JsonNode | null | undefined, name: string, value: WidgetValue | undefined): void {
  const widget = getStoredWidget(node, name);
  if (widget && value !== undefined && value !== null) {
    widget.value = value;
    if (widget.inputEl && typeof value === "string") {
      widget.inputEl.value = value;
    }
  }
}

export function resizeNodeToFitWidgets(node: JsonNode | null | undefined, minimumHeight: number | null = null): void {
  if (!Array.isArray(node?.pos) || !Array.isArray(node?.size) || typeof node?.computeSize !== "function") {
    return;
  }

  const nextSize = node.computeSize();
  if (!Array.isArray(nextSize)) {
    return;
  }
  if (Number.isFinite(minimumHeight)) {
    nextSize[1] = Math.max(nextSize[1], minimumHeight as number);
  }

  if (typeof node.setSize === "function") {
    node.setSize(nextSize);
  } else {
    node.size = nextSize;
  }

  if (typeof node.arrange === "function") {
    node.arrange();
  }

  node.setDirtyCanvas?.(true, true);
  app.graph?.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);
}

export function hideWidget(node: JsonNode | null | undefined, widgetName: string): void {
  if (!node?.widgets || !widgetName || getHiddenWidgetEntry(node, widgetName)) {
    return;
  }

  const widgetIndex = node.widgets.findIndex((widget) => widget?.name === widgetName);
  if (widgetIndex < 0) {
    return;
  }

  const widget = node.widgets.splice(widgetIndex, 1)[0];
  if (!widget) return;
  getHiddenWidgetStore(node)?.set(widgetName, { widget, index: widgetIndex });
  widget.hidden = true;
  resizeNodeToFitWidgets(node);
}

export function showWidget(node: JsonNode | null | undefined, widgetName: string): void {
  if (!node?.widgets || !widgetName) {
    return;
  }

  const hiddenWidgets = getHiddenWidgetStore(node);
  if (!hiddenWidgets) return;
  const entry = hiddenWidgets.get(widgetName);
  if (!entry) {
    return;
  }

  const hiddenBeforeTarget = Array.from(hiddenWidgets.entries()).filter(([name, hiddenEntry]) => {
    return name !== widgetName && hiddenEntry.index < entry.index;
  }).length;
  const targetIndex = Math.max(0, entry.index - hiddenBeforeTarget);

  entry.widget.hidden = false;
  node.widgets.splice(Math.min(targetIndex, node.widgets.length), 0, entry.widget);
  hiddenWidgets.delete(widgetName);
  resizeNodeToFitWidgets(node);
}

export function updateArraySeparatorVisibility(node: JsonNode | null | undefined): void {
  const typeWidget = getWidget(node, "type");
  const isArray = typeWidget?.value === "array";
  if (isArray) {
    showWidget(node, "array_separator");
    resizeNodeToFitWidgets(node);
    return;
  }

  if (!getWidget(node, "array_separator")) {
    return;
  }

  hideWidget(node, "array_separator");
  resizeNodeToFitWidgets(node);
}

export function ensureReadonlyPreviewWidget(node: JsonNode | null | undefined): void {
  if (!node?.widgets) {
    return;
  }
  const widget = getWidget(node, "preview_json");
  if (!widget) {
    return;
  }
  widget.serialize = true;
  widget.options = { ...(widget.options || {}), disabled: true, readonly: true, multiline: true };
  if (widget.inputEl) {
    widget.inputEl.readOnly = true;
    widget.inputEl.disabled = true;
  }
}

export function looksLikeRootNode(node: JsonNode | null | undefined): boolean {
  const nodeName = node?.comfyClass || node?.type || "";
  if (ROOT_NODE_TYPES.has(nodeName)) {
    return true;
  }
  return !!getWidget(node, "schema_json") && !!getWidget(node, "strict_mode") && !!getWidget(node, "pretty_print");
}
