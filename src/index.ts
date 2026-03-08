import { installRootNodeHooks, scheduleRootInputLabelRefresh } from "./labels";
import { dbg, scheduleRetryPreview, tryUpdatePreview } from "./preview";
import { installCreateSchemaButton } from "./schema";
import {
  DEFAULT_ARRAY_SEPARATOR_SETTING_ID,
  DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID,
  DEFAULT_PRETTY_PRINT_SETTING_ID,
  DEFAULT_STRICT_MODE_SETTING_ID,
  extensionSettings,
  getSettingValue,
} from "./settings";
import type { ExecutedEvent, JsonNode, WidgetValue } from "./types";
import {
  EXT_ID,
  FIELD_NODE_TYPES,
  FIELD_PROTOTYPE_PATCHED,
  OBJECT_PROTOTYPE_PATCHED,
  OBJECT_NODE_TYPES,
  ROOT_NODE_TYPES,
  ROOT_PROTOTYPE_PATCHED,
  ensureReadonlyPreviewWidget,
  getWidget,
  looksLikeRootNode,
  setWidgetValue,
  updateArraySeparatorVisibility,
} from "./widgets";

/** ComfyUI node prototype shape (untyped external API). */
interface NodePrototype {
  [ROOT_PROTOTYPE_PATCHED]?: boolean;
  [FIELD_PROTOTYPE_PATCHED]?: boolean;
  [OBJECT_PROTOTYPE_PATCHED]?: boolean;
  onExecuted?: (this: JsonNode, ...args: unknown[]) => void;
  onConfigure?: (this: JsonNode, ...args: unknown[]) => void;
  [key: PropertyKey]: unknown;
}

interface NodeType {
  prototype: NodePrototype;
}

interface NodeData {
  name?: string;
  display_name?: string;
}

let executedListenerRegistered = false;
const NODE_CONFIGURED = Symbol("jsonNodesConfigured");
const NODE_DEFAULTS_PENDING = Symbol("jsonNodesDefaultsPending");
const ROOT_RUNTIME_UI_PENDING = Symbol("jsonNodesRootRuntimeUiPending");
const FIELD_VISIBILITY_PENDING = Symbol("jsonNodesFieldVisibilityPending");
const FIELD_TYPE_WIDGET_PATCHED = Symbol("jsonNodesFieldTypeWidgetPatched");

function warnLifecycleError(message: string, error: unknown): void {
  console.warn(`[${EXT_ID}] ${message}`, error);
}

function deferNodeMutation(message: string, callback: () => void): void {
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

function scheduleFreshNodeMutation(
  node: JsonNode | null | undefined,
  pendingFlag: symbol,
  message: string,
  callback: () => void,
): void {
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

function applyBehaviorDefaults(node: JsonNode | null | undefined): void {
  const nodeName = node?.comfyClass || node?.type || "";

  if (FIELD_NODE_TYPES.has(nodeName)) {
    setWidgetValue(node, "array_separator", getSettingValue(DEFAULT_ARRAY_SEPARATOR_SETTING_ID, "newline") as WidgetValue);
  }

  if (OBJECT_NODE_TYPES.has(nodeName)) {
    setWidgetValue(node, "pretty_print", getSettingValue(DEFAULT_PRETTY_PRINT_SETTING_ID, true) as WidgetValue);
    setWidgetValue(node, "duplicate_key_policy", getSettingValue(DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID, "error") as WidgetValue);
  }

  if (looksLikeRootNode(node)) {
    setWidgetValue(node, "strict_mode", getSettingValue(DEFAULT_STRICT_MODE_SETTING_ID, false) as WidgetValue);
    setWidgetValue(node, "pretty_print", getSettingValue(DEFAULT_PRETTY_PRINT_SETTING_ID, true) as WidgetValue);
    setWidgetValue(node, "duplicate_key_policy", getSettingValue(DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID, "error") as WidgetValue);
  }
}

function shouldApplyBehaviorDefaults(node: JsonNode | null | undefined): boolean {
  const nodeName = node?.comfyClass || node?.type || "";
  return FIELD_NODE_TYPES.has(nodeName) || OBJECT_NODE_TYPES.has(nodeName) || looksLikeRootNode(node);
}

function scheduleBehaviorDefaults(node: JsonNode | null | undefined): void {
  if (!shouldApplyBehaviorDefaults(node)) {
    return;
  }

  scheduleFreshNodeMutation(node, NODE_DEFAULTS_PENDING, "Failed to apply defaults for new node", () => {
    applyBehaviorDefaults(node);
  });
}

function scheduleFreshRootRuntimeUi(node: JsonNode | null | undefined): void {
  if (!looksLikeRootNode(node)) {
    return;
  }

  scheduleFreshNodeMutation(node, ROOT_RUNTIME_UI_PENDING, "Failed to prepare new root node UI", () => {
    ensureReadonlyPreviewWidget(node);
    installCreateSchemaButton(node);
  });
}

function scheduleFreshFieldVisibility(node: JsonNode | null | undefined): void {
  const nodeName = node?.comfyClass || node?.type || "";
  if (!FIELD_NODE_TYPES.has(nodeName)) {
    return;
  }

  scheduleFreshNodeMutation(node, FIELD_VISIBILITY_PENDING, "Failed to sync field node visibility", () => {
    updateArraySeparatorVisibility(node);
  });
}

function installFieldTypeWidgetCallback(node: JsonNode | null | undefined): void {
  const typeWidget = getWidget(node, "type");
  if (!typeWidget || typeWidget[FIELD_TYPE_WIDGET_PATCHED]) {
    return;
  }

  typeWidget[FIELD_TYPE_WIDGET_PATCHED] = true;
  const originalCallback = typeWidget.callback;
  typeWidget.callback = function (...args: unknown[]) {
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

  async beforeRegisterNodeDef(nodeType: NodeType, nodeData: NodeData) {
    const nodeName = nodeData?.name || nodeData?.display_name || "";
    if (ROOT_NODE_TYPES.has(nodeName) && !nodeType.prototype[ROOT_PROTOTYPE_PATCHED]) {
      nodeType.prototype[ROOT_PROTOTYPE_PATCHED] = true;

      const prevOnExecuted = nodeType.prototype.onExecuted;
      nodeType.prototype.onExecuted = function (this: JsonNode, ...args: unknown[]) {
        const [output] = args;
        try {
          dbg("prototype.onExecuted", {
            nodeId: this?.id,
            nodeType: this?.type,
            comfyClass: this?.comfyClass,
            outputKeys: output && typeof output === "object" ? Object.keys(output).slice(0, 10) : null,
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
      nodeType.prototype.onConfigure = function (this: JsonNode, ...args: unknown[]) {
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

    if (
      OBJECT_NODE_TYPES.has(nodeName) &&
      !ROOT_NODE_TYPES.has(nodeName) &&
      !FIELD_NODE_TYPES.has(nodeName) &&
      !nodeType.prototype[OBJECT_PROTOTYPE_PATCHED]
    ) {
      nodeType.prototype[OBJECT_PROTOTYPE_PATCHED] = true;

      const prevOnConfigure = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function (this: JsonNode, ...args: unknown[]) {
        if (typeof prevOnConfigure === "function") {
          prevOnConfigure.apply(this, args);
        }

        this[NODE_CONFIGURED] = true;
      };
    }

    if (FIELD_NODE_TYPES.has(nodeName) && !nodeType.prototype[FIELD_PROTOTYPE_PATCHED]) {
      nodeType.prototype[FIELD_PROTOTYPE_PATCHED] = true;

      const prevOnConfigure = nodeType.prototype.onConfigure;
      nodeType.prototype.onConfigure = function (this: JsonNode, ...args: unknown[]) {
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

    api.addEventListener("executed", (event: ExecutedEvent) => {
      const nodeIdRaw = event?.detail?.display_node ?? event?.detail?.node;
      const output = event?.detail?.output;
      dbg("api.executed", {
        nodeIdRaw,
        detailKeys: event?.detail ? Object.keys(event.detail) : null,
        outputKeys: output && typeof output === "object" ? Object.keys(output as object).slice(0, 10) : null,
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

  async nodeCreated(node: JsonNode) {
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
  },
});
