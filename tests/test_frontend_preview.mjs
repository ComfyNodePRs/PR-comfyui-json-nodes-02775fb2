import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const srcPath = path.resolve(testDir, "../web/js/jsonNodes.js");
let code = fs.readFileSync(srcPath, "utf8");
code = code.replace(/^import .*?;\n/gm, "");

const listeners = {};
let registered = null;
let nextTimeoutId = 1;
let nextAnimationFrameId = 1;
const animationFrameQueue = [];
const settingValues = new Map([["JsonNodes.defaultPrettyPrint", false]]);

function flushAnimationFrames() {
  while (animationFrameQueue.length) {
    const callbacks = animationFrameQueue.splice(0, animationFrameQueue.length);
    for (const callback of callbacks) {
      callback();
    }
  }
}

const app = {
  ui: { settings: { getSettingValue: (id) => settingValues.get(id) } },
  graph: {
    _nodes: new Map(),
    links: {},
    getNodeById(id) {
      return this._nodes.get(id);
    },
    setDirtyCanvas() {},
  },
  registerExtension(ext) {
    registered = ext;
  },
};

const api = {
  addEventListener(name, cb) {
    listeners[name] ??= [];
    listeners[name].push(cb);
  },
};

const sandbox = {
  app,
  api,
  requestAnimationFrame: (fn) => {
    const id = nextAnimationFrameId++;
    animationFrameQueue.push(() => fn());
    return id;
  },
  setTimeout: (fn) => {
    const id = nextTimeoutId++;
    fn();
    return id;
  },
  clearTimeout: (id) => {
    return id;
  },
  console,
};

vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: "jsonNodes.js" });

assert(registered, "extension should register");

function createRootNode(id) {
  return {
    id,
    comfyClass: "JsonRootObjectNode",
    type: "JSON Root Object",
    pos: [40, 80],
    size: [320, 240],
    inputs: [],
    widgets: [
      {
        name: "preview_json",
        label: "preview_json",
        value: "{}",
        type: "text",
        options: { multiline: true },
        inputEl: { value: "{}", readOnly: false, disabled: false },
      },
      {
        name: "duplicate_key_policy",
        label: "duplicate_key_policy",
        value: "error",
        type: "combo",
        options: { values: ["error", "overwrite", "keep_first"] },
      },
      {
        name: "schema_json",
        label: "schema_json",
        value: "",
        type: "text",
        options: { multiline: true },
        inputEl: { value: "" },
      },
      { name: "strict_mode", label: "strict_mode", value: false, type: "toggle" },
      { name: "pretty_print", label: "pretty_print", value: true, type: "toggle" },
    ],
    addWidgetCalls: 0,
    computeSize() {
      return [320, 240];
    },
    setSize(size) {
      this.size = size;
    },
    arrange() {},
    addWidget(type, name, value, callback, options = {}) {
      this.addWidgetCalls += 1;
      const widget = {
        type,
        name,
        value,
        callback,
        options,
        computeSize: () => [280, 20],
      };
      this.widgets.push(widget);
      return widget;
    },
    setDirtyCanvas() {},
  };
}

const widgetHeights = {
  key: 20,
  type: 20,
  array_separator: 20,
  value: 40,
};

function createFieldNode(id, typeValue = "string", { includeArraySeparator = true, separatorAtEnd = false } = {}) {
  const widgets = [
    {
      name: "key",
      value: "items",
      type: "text",
      computeSize: () => [280, widgetHeights.key],
    },
    {
      name: "type",
      value: typeValue,
      type: "combo",
      computeSize: () => [280, widgetHeights.type],
    },
  ];

  const arraySeparatorWidget =
    includeArraySeparator &&
    {
      name: "array_separator",
      value: "newline",
      type: "combo",
      computeSize: () => [280, widgetHeights.array_separator],
    };

  if (arraySeparatorWidget && !separatorAtEnd) {
    widgets.push({
      ...arraySeparatorWidget,
    });
  }

  widgets.push({
    name: "value",
    value: "",
    type: "text",
    computeSize: () => [280, widgetHeights.value],
    inputEl: { style: { top: "" } },
  });

  if (arraySeparatorWidget && separatorAtEnd) {
    widgets.push({
      ...arraySeparatorWidget,
    });
  }

  return {
    id,
    comfyClass: "JsonFieldNode",
    type: "JSON Field",
    pos: [120, 60],
    size: [320, 0],
    widgets,
    addWidgetCalls: 0,
    computeSize() {
      const widgetHeight = this.widgets.reduce((sum, widget) => {
        return sum + (typeof widget.computeSize === "function" ? widget.computeSize()[1] : 20);
      }, 0);
      return [this.size[0], 40 + widgetHeight];
    },
    arrange() {
      let y = 40;
      for (const widget of this.widgets) {
        widget.last_y = y;
        if (widget.inputEl?.style) {
          widget.inputEl.style.top = `${y}px`;
        }
        const height = typeof widget.computeSize === "function" ? widget.computeSize()[1] : 20;
        y += height;
      }
    },
    setSize(size) {
      this.size = size;
      this.lastSize = size;
    },
    setDirtyCanvas() {
      this.dirtyCanvasCalls = (this.dirtyCanvasCalls ?? 0) + 1;
    },
    addWidget(type, name, value, callback, options = {}) {
      this.addWidgetCalls += 1;
      const height = name === "array_separator" ? widgetHeights.array_separator : 20;
      const widget = {
        type,
        name,
        value,
        callback,
        options,
        computeSize: () => [280, height],
        inputEl: { style: { top: "" } },
      };
      this.widgets.push(widget);
      return widget;
    },
  };
}

function widgetNames(node) {
  return node.widgets.map((widget) => widget.name);
}

function widgetRoles(node) {
  return node.widgets.map((widget) => widget.__jsonNodesRole || widget.name);
}

function findWidgetByRole(node, role) {
  return node.widgets.find((widget) => widget.__jsonNodesRole === role || widget.name === role);
}

function assertFieldWidgetLayout(node, expectedNames, message) {
  assert.equal(node.widgets.length, expectedNames.length, `${message}: widget count should match`);
  assert.deepEqual(widgetNames(node), expectedNames, `${message}: widget order should match`);
  assert.equal(
    node.widgets.findIndex((widget) => widget.name === "value"),
    expectedNames.indexOf("value"),
    `${message}: value widget index should match`,
  );
}

const rootNodeType = { prototype: {} };
await registered.beforeRegisterNodeDef(rootNodeType, { name: "JsonRootObjectNode" });
assert.equal(typeof rootNodeType.prototype.onExecuted, "function", "root onExecuted should be patched");
assert.equal(typeof rootNodeType.prototype.onConfigure, "function", "root onConfigure should be patched");

const fieldNodeType = { prototype: {} };
await registered.beforeRegisterNodeDef(fieldNodeType, { name: "JsonFieldNode" });
assert.equal(typeof fieldNodeType.prototype.onConfigure, "function", "field onConfigure should be patched");

const arrayNodeType = { prototype: {} };
await registered.beforeRegisterNodeDef(arrayNodeType, { name: "JsonArrayMergeNode" });
assert.equal(typeof arrayNodeType.prototype.onConfigure, "function", "array merge onConfigure should be patched");

const fieldSourceNode = {
  id: 77,
  widgets: [{ name: "key", value: "name" }],
  outputs: [{ value: '{"name":"Alice"}' }],
};
app.graph._nodes.set(77, fieldSourceNode);
app.graph.links[9001] = { origin_id: 77, origin_slot: 0 };

const rootNode = createRootNode(42);
rootNode.inputs = [{ name: "json_input_1", label: "json_input_1", link: 9001 }];
rootNode.onConnectionsChange = function () {
  this.inputs[0].label = this.inputs[0].name;
};
app.graph._nodes.set(42, rootNode);

await registered.nodeCreated(rootNode);
assert.equal(rootNode.addWidgetCalls, 0, "nodeCreated should not call addWidget for root nodes");
assert.equal(rootNode.widgets.some((widget) => widget.__jsonNodesRole === "create_schema"), false);

flushAnimationFrames();
assert.equal(
  rootNode.widgets.find((widget) => widget.name === "pretty_print").value,
  false,
  "new root node defaults should apply after nodeCreated if onConfigure never runs first",
);
assert.equal(rootNode.addWidgetCalls, 1, "fresh root nodes should add Create Schema after deferred nodeCreated work");

const rootWidgetRoles = widgetRoles(rootNode).slice(0, 6);
assert.deepEqual(
  rootWidgetRoles,
  ["preview_json", "duplicate_key_policy", "schema_json", "strict_mode", "pretty_print", "create_schema"],
  "root widget order should stay schema-defined with Create Schema appended",
);
const previewWidget = rootNode.widgets.find((widget) => widget.name === "preview_json");
assert(previewWidget, "root node should have a preview_json widget");
assert.equal(previewWidget.options.readonly, true, "preview_json should be readonly after deferred setup");
assert.equal(previewWidget.serialize, true, "preview_json should remain serializable");
const createSchemaWidget = rootNode.widgets.find((widget) => widget.__jsonNodesRole === "create_schema");
assert(createSchemaWidget, "deferred nodeCreated work should install the Create Schema button");
assert.equal(createSchemaWidget.serialize, false, "Create Schema button should not be serialized");

rootNode.onConnectionsChange();
assert.equal(rootNode.inputs[0].label, "name", "root input labels should refresh after autogrow rewrites raw names");

rootNodeType.prototype.onExecuted.call(rootNode, { JSON_TEXT: '{"a":1}' });
assert.equal(rootNode.widgets.find((widget) => widget.name === "preview_json").value, '{"a":1}');

await registered.setup();
await registered.setup();
assert.equal(listeners.executed.length, 1, "setup should only register one executed listener");
listeners.executed[0]({ detail: { display_node: 42, output: { JSON_TEXT: '{"b":2}' } } });
assert.equal(rootNode.widgets.find((widget) => widget.name === "preview_json").value, '{"b":2}');

rootNode.onExecuted({ unexpected: "payload without preview" });
assert.equal(typeof rootNode.onRemoved, "function", "nodeCreated should install a removal hook");
rootNode.onRemoved();

rootNode.widgets.find((widget) => widget.name === "preview_json").value =
  '{"scene":"medina","count":3,"ratio":1.5,"ok":true,"items":[{"name":"a","extra":null,"tags":["warm"]}],"meta":{"note":"hi","versions":[1]}}';
createSchemaWidget.callback();
assert.deepEqual(JSON.parse(rootNode.widgets.find((widget) => widget.name === "schema_json").value), {
  type: "object",
  properties: {
    scene: { type: "string" },
    count: { type: "int" },
    ratio: { type: "float" },
    ok: { type: "boolean" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          extra: { type: "any" },
          tags: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["name", "extra", "tags"],
      },
    },
    meta: {
      type: "object",
      properties: {
        note: { type: "string" },
        versions: {
          type: "array",
          items: { type: "int" },
        },
      },
      required: ["note", "versions"],
    },
  },
  required: ["scene", "count", "ratio", "ok", "items", "meta"],
});

rootNode.widgets.find((widget) => widget.name === "preview_json").value =
  '{"ints":[1,2,3],"mixed":["hello",42,true],"empty":[]}';
createSchemaWidget.callback();
assert.deepEqual(JSON.parse(rootNode.widgets.find((widget) => widget.name === "schema_json").value), {
  type: "object",
  properties: {
    ints: {
      type: "array",
      items: { type: "int" },
    },
    mixed: {
      type: "array",
      items: { type: "any" },
    },
    empty: {
      type: "array",
      items: { type: "any" },
    },
  },
  required: ["ints", "mixed", "empty"],
});

rootNode.widgets.find((widget) => widget.name === "preview_json").value = "   ";
createSchemaWidget.callback();
assert.deepEqual(
  JSON.parse(rootNode.widgets.find((widget) => widget.name === "schema_json").value),
  { type: "object" },
  "Create Schema should write an empty schema for blank preview text",
);

const quickJsonNode = {
  id: 55,
  type: "Quick JSON",
  widgets: [{ name: "pretty_print", value: true }],
};
await registered.nodeCreated(quickJsonNode);
flushAnimationFrames();
assert.equal(quickJsonNode.widgets[0].value, false, "Quick JSON pretty_print should use settings default");

const arrayMergeNode = {
  id: 56,
  comfyClass: "JsonArrayMergeNode",
  type: "JSON Array Merge",
  widgets: [{ name: "pretty_print", value: true }],
};
await registered.nodeCreated(arrayMergeNode);
flushAnimationFrames();
assert.equal(arrayMergeNode.widgets[0].value, false, "JSON Array Merge pretty_print should use settings default");

const reloadedArrayMergeNode = {
  id: 57,
  comfyClass: "JsonArrayMergeNode",
  type: "JSON Array Merge",
  widgets: [{ name: "pretty_print", value: true }],
};
await registered.nodeCreated(reloadedArrayMergeNode);
arrayNodeType.prototype.onConfigure.call(reloadedArrayMergeNode, {});
flushAnimationFrames();
assert.equal(reloadedArrayMergeNode.widgets[0].value, true, "JSON Array Merge reload should preserve pretty_print");

const fieldNode = createFieldNode(99);
app.graph._nodes.set(99, fieldNode);
fieldNode.size = [320, fieldNode.computeSize()[1]];

await registered.nodeCreated(fieldNode);
assert.equal(fieldNode.addWidgetCalls, 0, "nodeCreated should not call addWidget for field nodes");
flushAnimationFrames();

assertFieldWidgetLayout(fieldNode, ["key", "type", "value"], "fresh field nodes should hide separator for string type");
assert.equal(
  fieldNode.widgets.find((widget) => widget.name === "array_separator"),
  undefined,
  "array_separator should be removed after deferred nodeCreated work when type=string",
);

const typeWidget = fieldNode.widgets.find((widget) => widget.name === "type");
typeWidget.value = "array";
typeWidget.callback?.("array");
assertFieldWidgetLayout(fieldNode, ["key", "type", "array_separator", "value"], "array type");

typeWidget.value = "string";
typeWidget.callback?.("string");
assertFieldWidgetLayout(fieldNode, ["key", "type", "value"], "toggled back to string type");

const configuredFieldNode = createFieldNode(100);
app.graph._nodes.set(100, configuredFieldNode);
configuredFieldNode.size = [320, configuredFieldNode.computeSize()[1]];

await registered.nodeCreated(configuredFieldNode);
const configuredTypeWidget = configuredFieldNode.widgets.find((widget) => widget.name === "type");
configuredTypeWidget.value = "array";
fieldNodeType.prototype.onConfigure.call(configuredFieldNode, {
  widgets_values: ["items", "array", "newline", ""],
});
flushAnimationFrames();

assertFieldWidgetLayout(configuredFieldNode, ["key", "type", "array_separator", "value"], "onConfigure array state");

assert.equal(fieldNode.addWidgetCalls, 0, "field visibility toggles should never recreate array_separator");

const reloadedFieldNode = createFieldNode(202, "array", { includeArraySeparator: true });
reloadedFieldNode.graph = app.graph;
reloadedFieldNode.widgets.find((widget) => widget.name === "array_separator").value = "comma";
app.graph._nodes.set(202, reloadedFieldNode);

await registered.nodeCreated(reloadedFieldNode);
fieldNodeType.prototype.onConfigure.call(reloadedFieldNode, {
  widgets_values: ["items", "array", "comma", ""],
});
flushAnimationFrames();

assert.equal(
  reloadedFieldNode.widgets.find((widget) => widget.name === "array_separator").value,
  "comma",
  "workflow reload should preserve array_separator through nodeCreated and onConfigure",
);
assert.equal(reloadedFieldNode.addWidgetCalls, 0, "workflow reload should never recreate array_separator");

const reloadedRootNode = createRootNode(200);
reloadedRootNode.graph = app.graph;
findWidgetByRole(reloadedRootNode, "preview_json").value = '{"name":"Alice","age":33}';
findWidgetByRole(reloadedRootNode, "strict_mode").value = true;
findWidgetByRole(reloadedRootNode, "pretty_print").value = false;
findWidgetByRole(reloadedRootNode, "duplicate_key_policy").value = "keep_first";
app.graph._nodes.set(200, reloadedRootNode);

await registered.nodeCreated(reloadedRootNode);
assert.equal(reloadedRootNode.addWidgetCalls, 0, "reload nodeCreated should not call addWidget");
assert.deepEqual(
  widgetNames(reloadedRootNode),
  ["preview_json", "duplicate_key_policy", "schema_json", "strict_mode", "pretty_print"],
  "reload should start with schema-defined widget order",
);

rootNodeType.prototype.onConfigure.call(reloadedRootNode, {});
flushAnimationFrames();

assert.equal(
  findWidgetByRole(reloadedRootNode, "preview_json").value,
  '{"name":"Alice","age":33}',
  "workflow reload should preserve preview_json through nodeCreated and onConfigure",
);
assert.equal(
  findWidgetByRole(reloadedRootNode, "strict_mode").value,
  true,
  "workflow reload should preserve strict_mode",
);
assert.equal(
  findWidgetByRole(reloadedRootNode, "pretty_print").value,
  false,
  "workflow reload should preserve pretty_print",
);
assert.equal(
  findWidgetByRole(reloadedRootNode, "duplicate_key_policy").value,
  "keep_first",
  "workflow reload should preserve duplicate_key_policy",
);
assert.deepEqual(
  widgetRoles(reloadedRootNode).slice(0, 6),
  ["preview_json", "duplicate_key_policy", "schema_json", "strict_mode", "pretty_print", "create_schema"],
  "root widget order should stay schema-defined after reload with Create Schema appended",
);
assert.equal(reloadedRootNode.addWidgetCalls, 1, "reload should create Create Schema only after deferred onConfigure");

const reloadedRootWithLinks = createRootNode(203);
reloadedRootWithLinks.graph = app.graph;
reloadedRootWithLinks.inputs = [{ name: "json_input_0", label: null, link: 999 }];
app.graph._nodes.set(203, reloadedRootWithLinks);

const linkedField = {
  id: 88,
  widgets: [{ name: "key", value: "email" }],
  outputs: [{}],
};
app.graph._nodes.set(88, linkedField);
app.graph.links[999] = { origin_id: 88, origin_slot: 0 };

await registered.nodeCreated(reloadedRootWithLinks);
rootNodeType.prototype.onConfigure.call(reloadedRootWithLinks, {});
flushAnimationFrames();

assert.equal(
  reloadedRootWithLinks.inputs[0].label,
  "email",
  "input labels should refresh after deferred onConfigure once links are restored",
);

console.log("OK frontend preview update test passed");
