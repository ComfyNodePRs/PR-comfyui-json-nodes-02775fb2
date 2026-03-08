# Frontend Conventions

This file defines the working frontend lifecycle and widget rules for `comfyui-json-nodes`.

## Serialization Contract

ComfyUI restores widget values by position index, not by widget name.

- Frontend code must treat persistent widget order as immutable once ComfyUI has created the widgets.
- If widget order changes after a workflow is saved, the restored values will bind to the wrong widgets on reload.
- Persistent widget names and labels must come from the Python schema. Do not repair them in the frontend by guessing.

## Schema-Defined Order

Persistent widget order is declared in Python `define_schema()` and must already be correct when the node is created.

- `JSON Field`: `key -> type -> array_separator -> value`
- `JSON Root Object`: `preview_json -> duplicate_key_policy -> schema_json -> strict_mode -> pretty_print`

Rules:

- Do not reorder persistent widgets in the frontend.
- Do not recreate persistent widgets with `addWidget()`.
- If a new persistent widget is added, place it in the correct Python schema position first. The frontend should then only style it, set callbacks, or toggle visibility.

## Lifecycle Rules

Use `beforeRegisterNodeDef` for one-time prototype patching per node type.

- Root nodes patch prototype `onExecuted` and `onConfigure`.
- Field nodes patch prototype `onConfigure`.
- Non-root object nodes patch prototype `onConfigure` only so reloads mark the node as configured before fresh-node defaults can run.
- Do not create runtime widgets or reorder persistent widgets here.

Use `nodeCreated` for per-instance setup and fresh-node deferred work.

- Field nodes install the `type` widget callback here so `array_separator` visibility tracks later type changes.
- Root nodes install instance hooks here for `onConnectionsChange`, `onExecuted`, and `onRemoved`.
- Schedule defaults here, but only through deferred work that aborts once `onConfigure` has marked the node as configured.
- For fresh root nodes, defer readonly preview setup and Create Schema button creation here because the button is runtime-only and not serialized.
- For fresh field nodes, defer visibility sync here so the schema-created `array_separator` can be hidden when `type != array`.

Use `onConfigure` for workflow reload recovery.

- Mark the node as configured before deferred fresh-node work can write defaults.
- Root `onConfigure` reapplies readonly preview state, reinstalls the Create Schema button, and schedules root input label refresh after links are restored.
- Field `onConfigure` recomputes `array_separator` visibility from the restored `type` value.
- Object-node `onConfigure` does not mutate widgets beyond the configured marker.
- Do not reorder widgets here.
- Do not create persistent widgets here.

Use execution hooks only for execution output and runtime refreshes.

- Root preview refresh currently runs through prototype `onExecuted`, instance `onExecuted`, and the global `api.executed` listener for reliability across execution payload timing.
- Execution-time paths may refresh preview text, retry preview extraction, and refresh root input labels.
- Do not set defaults here.
- Do not repair serialization state here.

## Conditional Visibility

Visibility changes must preserve widget identity and slot position.

- Hide widgets by removing the existing widget object from `node.widgets` and storing the original index.
- Show widgets by reinserting that same object at its original index.
- Never recreate `array_separator` with `addWidget()`. It must always come from the Python schema.

`array_separator` is intentionally optional in the Python schema.

- Hiding the widget removes it from the prompt, so the schema must allow that missing input.
- The frontend still treats it as the same persistent widget object and preserves its original index when reinserting it.
- Backend execution normalizes the missing positional argument case so hidden-widget reloads still bind `value` correctly.

## Root Preview And Create Schema Button

`preview_json` is a persistent widget created by the Python schema.

- Keep it readonly in the frontend.
- Keep it serializable so preview text can survive refresh.
- Use the existing schema widget; do not recreate or move it.

Create Schema is a runtime-only button.

- It is not part of the Python schema.
- It is added with `addWidget()` because it is UI-only and non-serialized.
- It should always appear after `pretty_print`, which is safe because it is appended after the schema-defined persistent widgets.
- Add it from deferred `nodeCreated` for fresh root nodes.
- Add it from deferred `onConfigure` for reloaded root nodes.

## Defaults

Settings seed fresh nodes only. Workflow values always win on reload.

Pattern:

1. Register the setting in `src/settings.ts`.
2. Read it during deferred fresh-node setup.
3. Abort if `onConfigure` has already marked the node as configured.
4. Never overwrite restored widget values after configure.

## Adding Or Changing Widgets Safely

When adding a persistent widget:

1. Put it in the correct order in the Python schema.
2. Give it the final stable schema name there.
3. If it is conditionally hidden and removed from the prompt, mark it `optional=True` in Python.
4. Keep the same widget object and toggle visibility only; never recreate it with `addWidget()`.
5. Add tests for fresh creation and workflow reload.

When adding a runtime-only widget:

1. Create it with deferred `addWidget()`.
2. Mark it non-serialized.
3. Keep it out of any logic that mutates persistent widget order.

## Adding A New Node

When adding a new node type:

1. Start in Python: define schema order, stable input ids, defaults, and execute signature alignment first.
2. Decide whether the frontend should treat it as a field node, root node, or generic object node, then update the node-type sets in `src/widgets.ts`.
3. If the node needs fresh-node defaults, wire those through `applyBehaviorDefaults()` and settings in `src/settings.ts`.
4. If the node needs reload behavior or execution hooks, patch that in `beforeRegisterNodeDef`; if it needs per-instance connection or cleanup hooks, install them from `nodeCreated`.
5. If the node adds conditional widgets, preserve widget identity and original index rather than reordering or recreating widgets.
6. Add backend tests for schema/execute alignment and frontend tests for fresh creation, reload, and serialization survival.

## Refresh Survival Requirements

These must survive page refresh and workflow reload:

- Widget values
- Widget names and labels from schema
- Schema-defined widget order
- `array_separator` value and slot position
- Root input labels derived from connected field keys
- Preview text, when it was previously executed and saved
- Create Schema button presence after deferred setup
