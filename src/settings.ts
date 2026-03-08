import type { ExtensionSetting } from "./types";

export const DEFAULT_STRICT_MODE_SETTING_ID = "JsonNodes.defaultStrictMode";
export const DEFAULT_PRETTY_PRINT_SETTING_ID = "JsonNodes.defaultPrettyPrint";
export const DEFAULT_ARRAY_SEPARATOR_SETTING_ID = "JsonNodes.defaultArraySeparator";
export const DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID = "JsonNodes.defaultDuplicateKeyPolicy";

export function getSettingValue(id: string, fallback: unknown): unknown {
  return app.ui.settings?.getSettingValue?.(id) ?? fallback;
}

export const extensionSettings: ExtensionSetting[] = [
  {
    id: DEFAULT_STRICT_MODE_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Strict Mode"],
    name: "Default strict mode",
    tooltip:
      "Default strict mode for new JSON Root Object nodes. When enabled, keys not declared in the schema are rejected.",
    type: "boolean",
    defaultValue: false,
  },
  {
    id: DEFAULT_PRETTY_PRINT_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Pretty Print"],
    name: "Default pretty print",
    tooltip: "Default pretty print for all new JSON nodes.",
    type: "boolean",
    defaultValue: true,
  },
  {
    id: DEFAULT_ARRAY_SEPARATOR_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Array Separator"],
    name: "Default array separator",
    tooltip: "How to split non-JSON array values in JSON Field nodes: by newline or by comma.",
    type: "combo",
    options: ["newline", "comma"],
    defaultValue: "newline",
  },
  {
    id: DEFAULT_DUPLICATE_KEY_POLICY_SETTING_ID,
    category: ["JSON Nodes", "Defaults", "Duplicate Key Policy"],
    name: "Default duplicate key policy",
    tooltip:
      "What happens when multiple inputs share the same key: error (reject), overwrite (last wins), or keep_first.",
    type: "combo",
    options: ["error", "overwrite", "keep_first"],
    defaultValue: "error",
  },
];
