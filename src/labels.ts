import { clearPreviewRetries, scheduleRetryPreview, tryUpdatePreview } from "./preview";
import type { GraphLink, JsonNode } from "./types";
import { ensureReadonlyPreviewWidget, EXT_ID, getWidget } from "./widgets";

const labelRefreshTimers = new WeakMap<JsonNode, number[]>();

function extractTopLevelKeyFromJsonText(text: unknown): string | null {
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

function inferKeyFromOriginNode(originNode: JsonNode | null | undefined, originSlotIndex = 0): string | null {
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

export function refreshRootInputLabels(node: JsonNode | null | undefined): void {
  if (!node?.inputs) {
    return;
  }

  for (const input of node.inputs) {
    if (!input) {
      continue;
    }

    const linkId = input.link;
    const link = linkId ? (app.graph?.links?.[linkId] as GraphLink | undefined) : undefined;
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

export function clearRootLabelRefreshes(node: JsonNode | null | undefined): void {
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

export function scheduleRootInputLabelRefresh(node: JsonNode | null | undefined): void {
  if (!node) {
    return;
  }
  clearRootLabelRefreshes(node);
  const timerIds: number[] = [];
  for (const ms of [50, 150, 500, 1000]) {
    const timerId = setTimeout(() => {
      try {
        refreshRootInputLabels(node);
      } catch (error) {
        console.warn(`[${EXT_ID}] Failed to refresh root input labels`, error);
      }
    }, ms) as unknown as number;
    timerIds.push(timerId);
  }
  labelRefreshTimers.set(node, timerIds);
}

export function installRootNodeHooks(node: JsonNode | null | undefined): void {
  if (!node || node.__jsonNodesHooksInstalled) {
    return;
  }
  node.__jsonNodesHooksInstalled = true;

  const prevConnectionsChange = node.onConnectionsChange;
  node.onConnectionsChange = function (this: JsonNode, ...args: unknown[]) {
    if (typeof prevConnectionsChange === "function") {
      prevConnectionsChange.apply(this, args);
    }
    scheduleRootInputLabelRefresh(this);
  };

  const prevExecuted = node.onExecuted;
  node.onExecuted = function (this: JsonNode, ...args: unknown[]) {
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
  node.onRemoved = function (this: JsonNode, ...args: unknown[]) {
    clearPreviewRetries(this);
    clearRootLabelRefreshes(this);
    if (typeof prevRemoved === "function") {
      prevRemoved.apply(this, args);
    }
  };
}
