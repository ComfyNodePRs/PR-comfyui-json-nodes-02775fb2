/** Widget value can be string, number, boolean, or null — avoid raw `any`. */
export type WidgetValue = string | number | boolean | null;

export type JsonWidget = {
  name?: string;
  label?: string | null;
  value?: WidgetValue;
  type?: string;
  hidden?: boolean;
  options?: Record<string, unknown>;
  inputEl?: {
    value?: string;
    readOnly?: boolean;
    disabled?: boolean;
    style?: Record<string, string>;
  };
  serialize?: boolean;
  callback?: ((...args: unknown[]) => void) | null;
  computeSize?: () => [number, number];
  __jsonNodesRole?: string;
  [key: PropertyKey]: unknown;
};

export type JsonInput = {
  name?: string;
  label?: string | null;
  link?: number | null;
  [key: PropertyKey]: unknown;
};

export type JsonOutput = {
  value?: unknown;
  _data?: unknown;
  [key: PropertyKey]: unknown;
};

export type JsonNode = {
  id?: number | string;
  comfyClass?: string;
  type?: string;
  graph?: unknown;
  pos?: [number, number];
  widgets?: JsonWidget[];
  inputs?: JsonInput[];
  outputs?: JsonOutput[];
  size?: [number, number];
  addWidget?: (
    type: string,
    name: string,
    value: WidgetValue,
    callback?: ((...args: unknown[]) => void) | null,
    options?: Record<string, unknown>,
  ) => JsonWidget | null;
  computeSize?: () => [number, number];
  setSize?: (size: [number, number]) => void;
  arrange?: () => void;
  setDirtyCanvas?: (fg?: boolean, bg?: boolean) => void;
  onConfigure?: (...args: unknown[]) => void;
  onConnectionsChange?: (...args: unknown[]) => void;
  onExecuted?: (...args: unknown[]) => void;
  onRemoved?: (...args: unknown[]) => void;
  [key: PropertyKey]: unknown;
};

export type GraphLink = {
  origin_id?: number | string;
  origin_slot?: number;
};

export type ExecutedEvent = {
  detail?: {
    display_node?: number | string;
    node?: number | string;
    output?: unknown;
    [key: string]: unknown;
  };
};

export type ExtensionSetting = {
  id: string;
  category: string[];
  name: string;
  tooltip: string;
  type: string;
  options?: string[];
  defaultValue: boolean | string;
};
