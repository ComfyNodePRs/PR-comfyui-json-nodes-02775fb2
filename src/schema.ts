import type { JsonNode } from "./types";
import { getWidget, resizeNodeToFitWidgets } from "./widgets";

interface SchemaNode {
  type: string;
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
}

export function inferSchemaFromValue(value: unknown): SchemaNode {
  if (value === null) {
    return { type: "any" };
  }

  if (Array.isArray(value)) {
    if (!value.length) {
      return { type: "array", items: { type: "any" } };
    }

    const itemSchemas = value.map((item: unknown) => inferSchemaFromValue(item));
    const firstItemSchema = itemSchemas[0];
    if (!firstItemSchema) {
      return { type: "array", items: { type: "any" } };
    }
    const hasMixedItemTypes = itemSchemas.some((schema) => schema.type !== firstItemSchema.type);
    return {
      type: "array",
      items: hasMixedItemTypes ? { type: "any" } : firstItemSchema,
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
    const properties: Record<string, SchemaNode> = {};
    const required: string[] = [];
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      properties[key] = inferSchemaFromValue(child);
      required.push(key);
    }
    return { type: "object", properties, required };
  }

  return { type: "any" };
}

export function createSchemaFromPreviewText(text: unknown): SchemaNode {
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

export function installCreateSchemaButton(node: JsonNode | null | undefined): void {
  if (
    !node?.addWidget ||
    node.widgets?.some((widget) => widget.__jsonNodesRole === "create_schema" || widget.name === "create_schema")
  ) {
    return;
  }

  const button = node.addWidget("button", "📋 Create Schema", "create_schema", () => {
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
