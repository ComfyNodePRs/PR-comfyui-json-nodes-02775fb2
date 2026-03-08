/** ComfyUI app and api globals injected via banner imports. */

interface ComfyGraph {
  links?: Record<number | string, unknown>;
  _nodes?: Map<number | string, unknown>;
  getNodeById?: (id: number | string) => import("./types").JsonNode | null | undefined;
  setDirtyCanvas?: (fg?: boolean, bg?: boolean) => void;
}

interface ComfyUI {
  graph?: ComfyGraph | null;
  canvas?: { setDirty?: (fg?: boolean, bg?: boolean) => void } | null;
  nodeOutputs?: Record<number | string, unknown>;
  ui: {
    settings?: {
      getSettingValue?: (id: string) => unknown;
    };
  };
  registerExtension: (ext: Record<string, unknown>) => void;
}

interface ComfyAPI {
  addEventListener: (event: string, handler: (event: import("./types").ExecutedEvent) => void) => void;
}

declare const app: ComfyUI;
declare const api: ComfyAPI;
