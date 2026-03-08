import type { JsonNode } from "./types";
import { ensureReadonlyPreviewWidget, EXT_ID, getWidget } from "./widgets";

const RETRY_DELAYS_MS = [0, 25, 100, 250];
const retryTimers = new WeakMap<JsonNode, number[]>();

export function dbg(...args: unknown[]): void {
  try {
    if ((globalThis as Record<string, unknown>).__jsonNodeDebug) {
      console.log("[comfyui-json-nodes]", ...args);
    }
  } catch (_) {}
}

export function clearPreviewRetries(node: JsonNode | null | undefined): void {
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

export function setPreviewText(node: JsonNode | null | undefined, text: unknown): void {
  const widget = getWidget(node, "preview_json");
  if (!widget) {
    dbg("setPreviewText: preview widget missing", {
      nodeId: node?.id,
      nodeType: node?.type,
      comfyClass: node?.comfyClass,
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

function isLikelyJsonText(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

export function extractPreviewFromOutput(output: unknown, depth = 0): string | undefined {
  if (depth > 4 || output == null) {
    return undefined;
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
    return undefined;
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
      0,
    ];

    for (const key of priorityKeys) {
      if ((output as Record<PropertyKey, unknown>)[key] !== undefined) {
        const found = extractPreviewFromOutput((output as Record<PropertyKey, unknown>)[key], depth + 1);
        if (found !== undefined) {
          return found;
        }
      }
    }

    for (const value of Object.values(output as Record<string, unknown>)) {
      if (typeof value === "string" && isLikelyJsonText(value)) {
        return value;
      }
      const found = extractPreviewFromOutput(value, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function extractPreviewForNode(node: JsonNode | null | undefined, output: unknown): string | undefined {
  const direct = extractPreviewFromOutput(output);
  if (direct !== undefined) {
    return direct;
  }

  const cached = app.nodeOutputs?.[node?.id as string | number];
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

  return undefined;
}

export function tryUpdatePreview(node: JsonNode | null | undefined, output: unknown): boolean {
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
    outputKeys: output && typeof output === "object" ? Object.keys(output as Record<string, unknown>).slice(0, 10) : null,
    hasNodeCache: !!app.nodeOutputs?.[node?.id as string | number],
    slot0HasValue: node?.outputs?.[0]?.value !== undefined,
    slot0HasData: node?.outputs?.[0]?._data !== undefined,
  });
  return false;
}

export function scheduleRetryPreview(node: JsonNode | null | undefined, output: unknown): void {
  if (!node) {
    return;
  }
  clearPreviewRetries(node);
  const timerIds: number[] = [];
  for (const ms of RETRY_DELAYS_MS) {
    const timerId = setTimeout(() => {
      try {
        tryUpdatePreview(node, output);
      } catch (error) {
        console.warn(`[${EXT_ID}] Failed to retry preview update`, error);
      }
    }, ms) as unknown as number;
    timerIds.push(timerId);
  }
  retryTimers.set(node, timerIds);
}
