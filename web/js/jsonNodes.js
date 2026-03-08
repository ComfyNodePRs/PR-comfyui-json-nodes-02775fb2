import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";
// src/widgets.ts
var EXT_ID = "comfyui-json-nodes";
var ROOT_NODE_TYPES = new Set(["JsonRootObjectNode", "JSON Root Object"]);
var QUICK_JSON_NODE_TYPES = new Set(["JsonObjectFromFieldsNode", "Quick JSON"]);
var FIELD_NODE_TYPES = new Set(["JsonFieldNode", "JSON Field"]);
var OBJECT_NODE_TYPES = new Set([
  "JsonArrayMergeNode",
  "JSON Array Merge",
  "JsonObjectMergeNode",
  "JSON Object Merge",
  ...QUICK_JSON_NODE_TYPES
]);
var ROOT_PROTOTYPE_PATCHED = Symbol("jsonNodesRootPrototypePatched");
var FIELD_PROTOTYPE_PATCHED = Symbol("jsonNodesFieldPrototypePatched");
var OBJECT_PROTOTYPE_PATCHED = Symbol("jsonNodesObjectPrototypePatched");
var HIDDEN_WIDGETS = Symbol("jsonNodesHiddenWidgets");
function getWidget(node, name) {
  return node?.widgets?.find((widget) => widget.name === name) ?? null;
}
function getHiddenWidgetStore(node) {
  if (!node) {
    return null;
  }
  if (!node[HIDDEN_WIDGETS]) {
    node[HIDDEN_WIDGETS] = new Map;
  }
  return node[HIDDEN_WIDGETS];
}
function getHiddenWidgetEntry(node, widgetName) {
  return getHiddenWidgetStore(node)?.get(widgetName) ?? null;
}
function getStoredWidget(node, name) {
  return getWidget(node, name) ?? getHiddenWidgetEntry(node, name)?.widget ?? null;
}
function setWidgetValue(node, name, value) {
  const widget = getStoredWidget(node, name);
  if (widget && value !== undefined && value !== null) {
    widget.value = value;
    if (widget.inputEl && typeof value === "string") {
      widget.inputEl.value = value;
    }
  }
}
function resizeNodeToFitWidgets(node, minimumHeight = null) {
  if (!Array.isArray(node?.pos) || !Array.isArray(node?.size) || typeof node?.computeSize !== "function") {
    return;
  }
  const nextSize = node.computeSize();
  if (!Array.isArray(nextSize)) {
    return;
  }
  if (Number.isFinite(minimumHeight)) {
    nextSize[1] = Math.max(nextSize[1], minimumHeight);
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
function hideWidget(node, widgetName) {
  if (!node?.widgets || !widgetName || getHiddenWidgetEntry(node, widgetName)) {
    return;
  }
  const widgetIndex = node.widgets.findIndex((widget2) => widget2?.name === widgetName);
  if (widgetIndex < 0) {
    return;
  }
  const widget = node.widgets.splice(widgetIndex, 1)[0];
  if (!widget)
    return;
  getHiddenWidgetStore(node)?.set(widgetName, { widget, index: widgetIndex });
  widget.hidden = true;
  resizeNodeToFitWidgets(node);
}
function showWidget(node, widgetName) {
  if (!node?.widgets || !widgetName) {
    return;
  }
  const hiddenWidgets = getHiddenWidgetStore(node);
  if (!hiddenWidgets)
    return;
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
function updateArraySeparatorVisibility(node) {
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
function ensureReadonlyPreviewWidget(node) {
  if (!node?.widgets) {
    return;
  }
  const widget = getWidget(node, "preview_json");
  if (!widget) {
    return;
  }
  widget.serialize = true;
  widget.options = { ...widget.options || {}, disabled: true, readonly: true, multiline: true };
  if (widget.inputEl) {
    widget.inputEl.readOnly = true;
    widget.inputEl.disabled = true;
  }
}
function looksLikeRootNode(node) {
  const nodeName = node?.comfyClass || node?.type || "";
  if (ROOT_NODE_TYPES.has(nodeName)) {
    return true;
  }
  return !!getWidget(node, "schema_json") && !!getWidget(node, "strict_mode") && !!getWidget(node, "pretty_print");
}

// src/preview.ts
var RETRY_DELAYS_MS = [0, 25, 100, 250];
var retryTimers = new WeakMap;
function dbg(...args) {
  try {
    if (globalThis.__jsonNodeDebug) {
      console.log("[comfyui-json-nodes]", ...args);
    }
  } catch (_) {}
}
function clearPreviewRetries(node) {
  if (!node) {
    return;
  }
  const timerIds = retryTimers.get(node);
  if (!timerIds) {
    return;
  }
  for (const timerId of timerIds) {
    clearTimeout(timerId);
  }
  retryTimers.delete(node);
}
function setPreviewText(node, text) {
  const widget = getWidget(node, "preview_json");
  if (!widget) {
    dbg("setPreviewText: preview widget missing", {
      nodeId: node?.id,
      nodeType: node?.type,
      comfyClass: node?.comfyClass
    });
    return;
  }
  const next = typeof text === "string" ? text : JSON.stringify(text ?? {}, null, 2);
  if (widget.value === next && widget.inputEl?.value === next) {
    return;
  }
  widget.value = next;
  if (widget.inputEl) {
    widget.inputEl.value = next;
  }
  if (typeof widget.callback === "function") {
    try {
      widget.callback(next);
    } catch (error) {
      console.warn(`[${EXT_ID}] preview_json widget callback failed`, error);
    }
  }
  app.graph?.setDirtyCanvas?.(true, true);
  dbg("setPreviewText: updated", { nodeId: node?.id, previewLen: String(next).length });
}
function isLikelyJsonText(value) {
  if (typeof value !== "string") {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}
function extractPreviewFromOutput(output, depth = 0) {
  if (depth > 4 || output == null) {
    return;
  }
  if (typeof output === "string") {
    return output;
  }
  if (Array.isArray(output)) {
    for (const item of output) {
      const found = extractPreviewFromOutput(item, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
    return;
  }
  if (typeof output === "object") {
    const priorityKeys = [
      "JSON_TEXT",
      "json_text",
      "PREVIEW_TEXT",
      "preview_text",
      "text",
      "STRING",
      "output",
      "result",
      "ui",
      "0",
      0
    ];
    for (const key of priorityKeys) {
      if (output[key] !== undefined) {
        const found = extractPreviewFromOutput(output[key], depth + 1);
        if (found !== undefined) {
          return found;
        }
      }
    }
    for (const value of Object.values(output)) {
      if (typeof value === "string" && isLikelyJsonText(value)) {
        return value;
      }
      const found = extractPreviewFromOutput(value, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return;
}
function extractPreviewForNode(node, output) {
  const direct = extractPreviewFromOutput(output);
  if (direct !== undefined) {
    return direct;
  }
  const cached = app.nodeOutputs?.[node?.id];
  const fromCache = extractPreviewFromOutput(cached);
  if (fromCache !== undefined) {
    return fromCache;
  }
  const firstOutput = node?.outputs?.[0];
  if (firstOutput) {
    const directOut = extractPreviewFromOutput(firstOutput.value);
    if (directOut !== undefined) {
      return directOut;
    }
    const dataOut = extractPreviewFromOutput(firstOutput._data);
    if (dataOut !== undefined) {
      return dataOut;
    }
  }
  return;
}
function tryUpdatePreview(node, output) {
  const preview = extractPreviewForNode(node, output);
  if (preview !== undefined) {
    dbg("tryUpdatePreview: found preview", { nodeId: node?.id, type: typeof preview });
    ensureReadonlyPreviewWidget(node);
    setPreviewText(node, preview);
    return true;
  }
  dbg("tryUpdatePreview: no preview found", {
    nodeId: node?.id,
    hasOutput: output !== undefined,
    outputType: typeof output,
    outputKeys: output && typeof output === "object" ? Object.keys(output).slice(0, 10) : null,
    hasNodeCache: !!app.nodeOutputs?.[node?.id],
    slot0HasValue: node?.outputs?.[0]?.value !== undefined,
    slot0HasData: node?.outputs?.[0]?._data !== undefined
  });
  return false;
}
function scheduleRetryPreview(node, output) {
  if (!node) {
    return;
  }
  clearPreviewRetries(node);
  const timerIds = [];
  for (const ms of RETRY_DELAYS_MS) {
    const timerId = setTimeout(() => {
      try {
        tryUpdatePreview(node, output);
      } catch (error) {
        console.warn(`[${EXT_ID}] Failed to retry preview update`, error);
      }
    }, ms);
    timerIds.push(timerId);
  }
  retryTimers.set(node, timerIds);
}

// src/labels.ts
var labelRefreshTimers = new WeakMap;
function extractTopLevelKeyFromJsonText(text) {
  if (typeof text !== "string") {
    return null;
  }
  try {
    const obj = JSON.parse(text);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      const keys = Object.keys(obj);
      return keys.length ? keys[0] ?? null : null;
    }
  } catch (_) {}
  return null;
}
function inferKeyFromOriginNode(originNode, originSlotIndex = 0) {
  if (!originNode) {
    return null;
  }
  const keyWidget = getWidget(originNode, "key");
  if (keyWidget && typeof keyWidget.value === "string" && keyWidget.value.trim()) {
    const [first] = keyWidget.value.trim().split(".");
    return first || null;
  }
  const output = originNode.outputs?.[originSlotIndex];
  const fromValue = extractTopLevelKeyFromJsonText(output?.value);
  if (fromValue) {
    return fromValue;
  }
  const fromData = extractTopLevelKeyFromJsonText(output?._data);
  if (fromData) {
    return fromData;
  }
  return null;
}
function refreshRootInputLabels(node) {
  if (!node?.inputs) {
    return;
  }
  for (const input of node.inputs) {
    if (!input) {
      continue;
    }
    const linkId = input.link;
    const link = linkId ? app.graph?.links?.[linkId] : undefined;
    if (!link) {
      input.label = "field";
      continue;
    }
    const originId = link.origin_id;
    if (originId === undefined) {
      input.label = null;
      continue;
    }
    const originNode = app.graph?.getNodeById?.(originId);
    input.label = inferKeyFromOriginNode(originNode, link.origin_slot) || null;
  }
  app.graph?.setDirtyCanvas?.(true, true);
}
function clearRootLabelRefreshes(node) {
  if (!node) {
    return;
  }
  const timerIds = labelRefreshTimers.get(node);
  if (!timerIds) {
    return;
  }
  for (const timerId of timerIds) {
    clearTimeout(timerId);
  }
  labelRefreshTimers.delete(node);
}
function scheduleRootInputLabelRefresh(node) {
  if (!node) {
    return;
  }
  clearRootLabelRefreshes(node);
  const timerIds = [];
  for (const ms of [50, 150, 500, 1000]) {
    const timerId = setTimeout(() => {
      try {
        refreshRootInputLabels(node);
      } catch (error) {
        console.warn(`[${EXT_ID}] Failed to refresh root input labels`, error);
      }
    }, ms);
    timerIds.push(timerId);
  }
  labelRefreshTimers.set(node, timerIds);
}
function installRootNodeHooks(node) {
  if (!node || node.__jsonNodesHooksInstalled) {
    return;
  }
  node.__jsonNodesHooksInstalled = true;
  const prevConnectionsChange = node.onConnectionsChange;
  node.onConnectionsChange = function(...args) {
    if (typeof prevConnectionsChange === "function") {
      prevConnectionsChange.apply(this, args);
    }
    scheduleRootInputLabelRefresh(this);
  };
  const prevExecuted = node.onExecuted;
  node.onExecuted = function(...args) {
    const [output] = args;
    try {
      ensureReadonlyPreviewWidget(this);
      if (!tryUpdatePreview(this, output)) {
        scheduleRetryPreview(this, output);
      }
    } catch (error) {
      console.warn(`[${EXT_ID}] Failed to refresh root node preview after execution`, error);
    }
    if (typeof prevExecuted === "function") {
      prevExecuted.apply(this, args);
    }
    scheduleRootInputLabelRefresh(this);
  };
  const prevRemoved = node.onRemoved;
  node.onRemoved = function(...args) {
    clearPreviewRetries(this);
    clearRootLabelRefreshes(this);
    if (typeof prevRemoved === "function") {
      prevRemoved.apply(this, args);
    }
  };
}

// src/schema.ts
function inferSchemaFromValue(value) {
  if (value === null) {
    return { type: "any" };
  }
  if (Array.isArray(value)) {
    if (!value.length) {
      return { type: "array", items: { type: "any" } };
    }
    const itemSchemas = value.map((item) => inferSchemaFromValue(item));
    const firstItemSchema = itemSchemas[0];
    if (!firstItemSchema) {
      return { type: "array", items: { type: "any" } };
    }
    const hasMixedItemTypes = itemSchemas.some((schema) => schema.type !== firstItemSchema.type);
    return {
      type: "array",
      items: hasMixedItemTypes ? { type: "any" } : firstItemSchema
    };
  }
  if (typeof value === "string") {
    return { type: "string" };
  }
  if (typeof value === "number") {
    return { type: Number.isInteger(value) ? "int" : "float" };
  }
  if (typeof value === "boolean") {
    return { type: "boolean" };
  }
  if (value && typeof value === "object") {
    const properties = {};
    const required = [];
    for (const [key, child] of Object.entries(value)) {
      properties[key] = inferSchemaFromValue(child);
      required.push(key);
    }
    return { type: "object", properties, required };
  }
  return { type: "any" };
}
function createSchemaFromPreviewText(text) {
  const normalized = typeof text === "string" ? text.trim() : "";
  if (!normalized) {
    return { type: "object" };
  }
  const parsed = JSON.parse(normalized);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Preview JSON must be a JSON object.");
  }
  return inferSchemaFromValue(parsed);
}
function installCreateSchemaButton(node) {
  if (!node?.addWidget || node.widgets?.some((widget) => widget.__jsonNodesRole === "create_schema" || widget.name === "create_schema")) {
    return;
  }
  const button = node.addWidget("button", "\uD83D\uDCCB Create Schema", "create_schema", () => {
    const previewWidget = getWidget(node, "preview_json");
    const schemaWidget = getWidget(node, "schema_json");
    if (!previewWidget || !schemaWidget) {
      return;
    }
    try {
      const schemaText = JSON.stringify(createSchemaFromPreviewText(previewWidget.value || "{}"), null, 2);
      schemaWidget.value = schemaText;
      if (schemaWidget.inputEl) {
        schemaWidget.inputEl.value = schemaText;
      }
      if (typeof schemaWidget.callback === "function") {
        schemaWidget.callback(schemaText);
      }
      node.setDirtyCanvas?.(true, true);
      app.graph?.setDirtyCanvas?.(true, true);
    } catch (error) {
      console.warn("[comfyui-json-nodes] Failed to create schema from preview_json", error);
    }
  });
  if (button) {
    button.serialize = false;
    button.__jsonNodesRole = "create_schema";
    resizeNodeToFitWidgets(node, Array.isArray(node?.size) ? node.size[1] : null);
  }
}

// src/settings.ts
var DEFAULT_STRICT_MODE_SETTING_ID = "JsonNodes.defaultStrictMode";
var DEFAULT_PRETTY_PRINT_SETTING_ID = "JsonNodes.defaultPrettyPrint";
var DEFAULT_ARRAY_SEPARATOR_SETTING_ID = "JsonNodes.defaultArraySeparator";
var DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID = "JsonNodes.defaultDuplicateKeyPolicy";
function getSettingValue(id, fallback) {
  return app.ui.settings?.getSettingValue?.(id) ?? fallback;
}
var extensionSettings = [
  {
    id: DEFAULT_STRICT_MODE_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Strict Mode"],
    name: "Default strict mode",
    tooltip: "Default strict mode for new JSON Root Object nodes. When enabled, keys not declared in the schema are rejected.",
    type: "boolean",
    defaultValue: false
  },
  {
    id: DEFAULT_PRETTY_PRINT_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Pretty Print"],
    name: "Default pretty print",
    tooltip: "Default pretty print for all new JSON nodes.",
    type: "boolean",
    defaultValue: true
  },
  {
    id: DEFAULT_ARRAY_SEPARATOR_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Array Separator"],
    name: "Default array separator",
    tooltip: "How to split non-JSON array values in JSON Field nodes: by newline or by comma.",
    type: "combo",
    options: ["newline", "comma"],
    defaultValue: "newline"
  },
  {
    id: DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Duplicate Key Policy"],
    name: "Default duplicate key policy",
    tooltip: "What happens when multiple inputs share the same key: error (reject), overwrite (last wins), or keep_first.",
    type: "combo",
    options: ["error", "overwrite", "keep_first"],
    defaultValue: "error"
  }
];

// src/index.ts
var executedListenerRegistered = false;
var NODE_CONFIGURED = Symbol("jsonNodesConfigured");
var NODE_DEFAULTS_PENDING = Symbol("jsonNodesDefaultsPending");
var ROOT_RUNTIME_UI_PENDING = Symbol("jsonNodesRootRuntimeUiPending");
var FIELD_VISIBILITY_PENDING = Symbol("jsonNodesFieldVisibilityPending");
var FIELD_TYPE_WIDGET_PATCHED = Symbol("jsonNodesFieldTypeWidgetPatched");
function warnLifecycleError(message, error) {
  console.warn(`[${EXT_ID}] ${message}`, error);
}
function deferNodeMutation(message, callback) {
  const run = () => {
    try {
      callback();
    } catch (error) {
      warnLifecycleError(message, error);
    }
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(run);
    return;
  }
  setTimeout(run, 0);
}
function scheduleFreshNodeMutation(node, pendingFlag, message, callback) {
  if (!node || node[pendingFlag]) {
    return;
  }
  node[pendingFlag] = true;
  deferNodeMutation(message, () => {
    node[pendingFlag] = false;
    if (node[NODE_CONFIGURED]) {
      return;
    }
    callback();
  });
}
function applyBehaviorDefaults(node) {
  const nodeName = node?.comfyClass || node?.type || "";
  if (FIELD_NODE_TYPES.has(nodeName)) {
    setWidgetValue(node, "array_separator", getSettingValue(DEFAULT_ARRAY_SEPARATOR_SETTING_ID, "newline"));
  }
  if (OBJECT_NODE_TYPES.has(nodeName)) {
    setWidgetValue(node, "pretty_print", getSettingValue(DEFAULT_PRETTY_PRINT_SETTING_ID, true));
    setWidgetValue(node, "duplicate_key_policy", getSettingValue(DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID, "error"));
  }
  if (looksLikeRootNode(node)) {
    setWidgetValue(node, "strict_mode", getSettingValue(DEFAULT_STRICT_MODE_SETTING_ID, false));
    setWidgetValue(node, "pretty_print", getSettingValue(DEFAULT_PRETTY_PRINT_SETTING_ID, true));
    setWidgetValue(node, "duplicate_key_policy", getSettingValue(DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID, "error"));
  }
}
function shouldApplyBehaviorDefaults(node) {
  const nodeName = node?.comfyClass || node?.type || "";
  return FIELD_NODE_TYPES.has(nodeName) || OBJECT_NODE_TYPES.has(nodeName) || looksLikeRootNode(node);
}
function scheduleBehaviorDefaults(node) {
  if (!shouldApplyBehaviorDefaults(node)) {
    return;
  }
  scheduleFreshNodeMutation(node, NODE_DEFAULTS_PENDING, "Failed to apply defaults for new node", () => {
    applyBehaviorDefaults(node);
  });
}
function scheduleFreshRootRuntimeUi(node) {
  if (!looksLikeRootNode(node)) {
    return;
  }
  scheduleFreshNodeMutation(node, ROOT_RUNTIME_UI_PENDING, "Failed to prepare new root node UI", () => {
    ensureReadonlyPreviewWidget(node);
    installCreateSchemaButton(node);
  });
}
function scheduleFreshFieldVisibility(node) {
  const nodeName = node?.comfyClass || node?.type || "";
  if (!FIELD_NODE_TYPES.has(nodeName)) {
    return;
  }
  scheduleFreshNodeMutation(node, FIELD_VISIBILITY_PENDING, "Failed to sync field node visibility", () => {
    updateArraySeparatorVisibility(node);
  });
}
function installFieldTypeWidgetCallback(node) {
  const typeWidget = getWidget(node, "type");
  if (!typeWidget || typeWidget[FIELD_TYPE_WIDGET_PATCHED]) {
    return;
  }
  typeWidget[FIELD_TYPE_WIDGET_PATCHED] = true;
  const originalCallback = typeWidget.callback;
  typeWidget.callback = function(...args) {
    if (typeof originalCallback === "function") {
      originalCallback.apply(typeWidget, args);
    }
    try {
      updateArraySeparatorVisibility(node);
    } catch (error) {
      warnLifecycleError("Failed to update array separator visibility after type change", error);
    }
  };
}
app.registerExtension({
  name: EXT_ID,
  async beforeRegisterNodeDef(nodeType, nodeData) {
    const nodeName = nodeData?.name || nodeData?.display_name || "";
    if (ROOT_NODE_TYPES.has(nodeName) && !nodeType.prototype[ROOT_PROTOTYPE_PATCHED]) {
      nodeType.prototype[ROOT_PROTOTYPE_PATCHED] = true;
      const prevOnExecuted = nodeType.prototype.onExecuted;
      nodeType.prototype.onExecuted = function(...args) {
        const [output] = args;
        try {
          dbg("prototype.onExecuted", {
            nodeId: this?.id,
            nodeType: this?.type,
            comfyClass: this?.comfyClass,
            outputKeys: output && typeof output === "object" ? Object.keys(output).slice(0, 10) : null
          });
          ensureReadonlyPreviewWidget(this);
          if (!tryUpdatePreview(this, output)) {
            scheduleRetryPreview(this, output);
          }
          scheduleRootInputLabelRefresh(this);
        } catch (error) {
          warnLifecycleError("Failed to update root node after execution", error);
        }
        if (typeof prevOnExecuted === "function") {
          prevOnExecuted.apply(this, args);
        }
      };
      const prevOnConfigure = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function(...args) {
        if (typeof prevOnConfigure === "function") {
          prevOnConfigure.apply(this, args);
        }
        this[NODE_CONFIGURED] = true;
        deferNodeMutation("Failed to restore root node widgets after configure", () => {
          ensureReadonlyPreviewWidget(this);
          installCreateSchemaButton(this);
          scheduleRootInputLabelRefresh(this);
        });
      };
    }
    if (OBJECT_NODE_TYPES.has(nodeName) && !ROOT_NODE_TYPES.has(nodeName) && !FIELD_NODE_TYPES.has(nodeName) && !nodeType.prototype[OBJECT_PROTOTYPE_PATCHED]) {
      nodeType.prototype[OBJECT_PROTOTYPE_PATCHED] = true;
      const prevOnConfigure = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function(...args) {
        if (typeof prevOnConfigure === "function") {
          prevOnConfigure.apply(this, args);
        }
        this[NODE_CONFIGURED] = true;
      };
    }
    if (FIELD_NODE_TYPES.has(nodeName) && !nodeType.prototype[FIELD_PROTOTYPE_PATCHED]) {
      nodeType.prototype[FIELD_PROTOTYPE_PATCHED] = true;
      const prevOnConfigure = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function(...args) {
        if (typeof prevOnConfigure === "function") {
          prevOnConfigure.apply(this, args);
        }
        this[NODE_CONFIGURED] = true;
        deferNodeMutation("Failed to restore field node widget visibility after configure", () => {
          updateArraySeparatorVisibility(this);
        });
      };
    }
  },
  settings: extensionSettings,
  async setup() {
    if (executedListenerRegistered) {
      return;
    }
    executedListenerRegistered = true;
    api.addEventListener("executed", (event) => {
      const nodeIdRaw = event?.detail?.display_node ?? event?.detail?.node;
      const output = event?.detail?.output;
      dbg("api.executed", {
        nodeIdRaw,
        detailKeys: event?.detail ? Object.keys(event.detail) : null,
        outputKeys: output && typeof output === "object" ? Object.keys(output).slice(0, 10) : null
      });
      if (nodeIdRaw === undefined || nodeIdRaw === null) {
        return;
      }
      const nodeId = Number(nodeIdRaw);
      const node = app.graph?.getNodeById?.(Number.isFinite(nodeId) ? nodeId : nodeIdRaw);
      if (!node || !looksLikeRootNode(node)) {
        return;
      }
      scheduleRootInputLabelRefresh(node);
      if (!tryUpdatePreview(node, output)) {
        scheduleRetryPreview(node, output);
      }
    });
  },
  async nodeCreated(node) {
    const nodeName = node?.comfyClass || node?.type || "";
    if (FIELD_NODE_TYPES.has(nodeName)) {
      installFieldTypeWidgetCallback(node);
    }
    if (looksLikeRootNode(node)) {
      installRootNodeHooks(node);
    }
    scheduleBehaviorDefaults(node);
    scheduleFreshFieldVisibility(node);
    scheduleFreshRootRuntimeUi(node);
  }
});
