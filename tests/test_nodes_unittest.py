import importlib
import importlib.util
import inspect
import json
import sys
import unittest
from pathlib import Path

from tests.fake_comfy_api import FakeNodeOutput, install_fake_comfy_api

install_fake_comfy_api()

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PACKAGE_NAME = "json_nodes_package_unittest"


def _load_package():
    """Load the project as a proper Python package so relative imports work."""
    # Register the top-level package first (without exec)
    package_spec = importlib.util.spec_from_file_location(
        PACKAGE_NAME,
        PROJECT_ROOT / "__init__.py",
        submodule_search_locations=[str(PROJECT_ROOT)],
    )
    package = importlib.util.module_from_spec(package_spec)
    package.__package__ = PACKAGE_NAME
    package.__path__ = [str(PROJECT_ROOT)]
    sys.modules[PACKAGE_NAME] = package

    # Register and load subpackages
    for subpkg in ["utils", "nodes"]:
        subpkg_name = f"{PACKAGE_NAME}.{subpkg}"
        subpkg_dir = PROJECT_ROOT / subpkg
        spec = importlib.util.spec_from_file_location(
            subpkg_name,
            subpkg_dir / "__init__.py",
            submodule_search_locations=[str(subpkg_dir)],
        )
        mod = importlib.util.module_from_spec(spec)
        mod.__package__ = subpkg_name
        mod.__path__ = [str(subpkg_dir)]
        sys.modules[subpkg_name] = mod
        setattr(package, subpkg, mod)

    # Now exec everything in order: utils first (no deps on nodes), then nodes, then top-level
    for subpkg in ["utils", "nodes"]:
        subpkg_name = f"{PACKAGE_NAME}.{subpkg}"
        sys.modules[subpkg_name].__spec__.loader.exec_module(sys.modules[subpkg_name])

    package_spec.loader.exec_module(package)
    return package


package = _load_package()
nodes_mod = sys.modules[f"{PACKAGE_NAME}.nodes"]
errors_mod = importlib.import_module(f"{PACKAGE_NAME}.utils.errors")
parsing_mod = importlib.import_module(f"{PACKAGE_NAME}.utils.parsing")
validation_mod = importlib.import_module(f"{PACKAGE_NAME}.utils.validation")


class TestJsonNodes(unittest.TestCase):
    def test_web_directory_and_entrypoint_contract(self):
        self.assertEqual(package.WEB_DIRECTORY, "./web/js")
        extension = self.loop.run_until_complete(package.comfy_entrypoint())
        self.assertEqual(type(extension).__name__, "JsonExtension")
        node_list = self.loop.run_until_complete(extension.get_node_list())
        self.assertEqual(
            [node_cls.__name__ for node_cls in node_list],
            ["JsonField", "QuickJsonNode", "JsonArrayMerge", "JsonObjectMerge", "JsonRootObject"],
        )

    def setUp(self):
        import asyncio

        self.loop = asyncio.new_event_loop()
        self.addCleanup(self.loop.close)

    def test_schema_contracts_match_execute_signatures(self):
        node_classes = [
            nodes_mod.JsonField,
            nodes_mod.QuickJsonNode,
            nodes_mod.JsonArrayMerge,
            nodes_mod.JsonObjectMerge,
            nodes_mod.JsonRootObject,
        ]
        node_ids = set()

        for node_cls in node_classes:
            schema = node_cls.define_schema()
            self.assertNotIn(schema.node_id, node_ids)
            node_ids.add(schema.node_id)
            self.assertEqual(schema.category, "utils/json")

            params = inspect.signature(node_cls.execute.__func__).parameters
            param_list = list(params)[1:]  # skip 'cls'
            input_ids = [input_def.id for input_def in schema.inputs]
            self.assertEqual(param_list, input_ids)

        self.assertTrue(nodes_mod.JsonRootObject.define_schema().is_output_node)

    def test_root_and_field_schema_input_order_is_serialization_safe(self):
        self.assertEqual(
            [input_def.id for input_def in nodes_mod.JsonField.define_schema().inputs],
            ["key", "type", "array_separator", "value"],
        )
        root_schema = nodes_mod.JsonRootObject.define_schema()
        self.assertEqual(
            [input_def.id for input_def in root_schema.inputs[1:]],
            ["preview_json", "duplicate_key_policy", "schema_json", "strict_mode", "pretty_print"],
        )
        self.assertEqual(root_schema.inputs[0].template.input.id, "json_input")
        self.assertEqual(root_schema.inputs[0].template.prefix, "json_input_")

    def test_array_and_merge_autogrow_schema_templates_are_stable(self):
        array_schema = nodes_mod.JsonArrayMerge.define_schema()
        self.assertEqual([input_def.id for input_def in array_schema.inputs], ["items", "pretty_print"])
        self.assertEqual(array_schema.inputs[0].template.input.id, "item")
        self.assertEqual(array_schema.inputs[0].template.prefix, "item_")
        self.assertEqual(array_schema.inputs[0].template.min, 1)
        self.assertEqual(array_schema.inputs[0].template.max, 64)
        self.assertEqual(array_schema.outputs[0].display_name, "JSON_ARRAY")

        merge_schema = nodes_mod.JsonObjectMerge.define_schema()
        self.assertEqual(merge_schema.inputs[0].template.input.id, "json_object")
        self.assertEqual(merge_schema.inputs[0].template.prefix, "json_object_")
        self.assertEqual(merge_schema.inputs[0].template.min, 2)
        self.assertEqual(merge_schema.inputs[0].template.max, 64)

    def test_hidden_widgets_are_optional_to_allow_hiding(self):
        """Conditionally hidden widgets must be optional so ComfyUI doesn't error when they're hidden."""
        hidden_widgets = {
            nodes_mod.JsonField: ["array_separator"],
        }
        for node_cls, widget_names in hidden_widgets.items():
            schema = node_cls.define_schema()
            for input_def in schema.inputs:
                if input_def.id in widget_names:
                    self.assertTrue(
                        input_def.optional,
                        f"{schema.node_id}.{input_def.id} must be optional — hideWidget removes it from the prompt",
                    )

    def test_json_field_nested_key_path_builds_object(self):
        (field_json,) = nodes_mod.JsonField.execute("SomeKey.NestedValue", "string", "newline", "MyValue")
        self.assertEqual(field_json, '{"SomeKey": {"NestedValue": "MyValue"}}')

    def test_json_field_allows_hyphenated_path_segments(self):
        (field_json,) = nodes_mod.JsonField.execute("camera.lens-mm", "int", "newline", "85")
        self.assertEqual(field_json, '{"camera": {"lens-mm": 85}}')

    def test_json_field_sparse_array_path_builds_null_placeholders(self):
        (field_json,) = nodes_mod.JsonField.execute("subjects[2].description", "string", "newline", "late entry")
        self.assertEqual(
            field_json,
            '{"subjects": [null, null, {"description": "late entry"}]}',
        )

    def test_json_field_array_multiline_parsing(self):
        (field_json,) = nodes_mod.JsonField.execute("items", "array", "newline", "alpha\nbeta\ngamma")
        self.assertEqual(field_json, '{"items": ["alpha", "beta", "gamma"]}')

    def test_json_field_array_comma_separator(self):
        (field_json,) = nodes_mod.JsonField.execute("items", "array", "comma", "alpha,beta,gamma")
        self.assertEqual(field_json, '{"items": ["alpha", "beta", "gamma"]}')

    def test_json_field_array_newline_ignores_commas(self):
        (field_json,) = nodes_mod.JsonField.execute("items", "array", "newline", "alpha,beta\ngamma")
        self.assertEqual(field_json, '{"items": ["alpha,beta", "gamma"]}')

    def test_json_field_array_json_preserves_nulls(self):
        (field_json,) = nodes_mod.JsonField.execute("items", "array", "newline", '[1, null, {"ok": true}]')
        self.assertEqual(field_json, '{"items": [1, null, {"ok": true}]}')

    def test_parse_array_coerces_delimiter_split_values(self):
        cases = [
            ("1\n2\n3", "newline", [1, 2, 3]),
            ("1.5\n2.7", "newline", [1.5, 2.7]),
            ("hello\n42\nworld", "newline", ["hello", 42, "world"]),
            ("true\nfalse", "newline", [True, False]),
            ("null\n1", "newline", [None, 1]),
            ("1,2,3", "comma", [1, 2, 3]),
        ]

        for raw_value, separator, expected in cases:
            with self.subTest(raw_value=raw_value, separator=separator):
                self.assertEqual(parsing_mod.parse_array(raw_value, separator=separator), expected)

    def test_parse_array_preserves_json_array_types(self):
        self.assertEqual(parsing_mod.parse_array('[1, "two", true]'), [1, "two", True])

    def test_json_field_empty_object_is_valid(self):
        (field_json,) = nodes_mod.JsonField.execute("config", "object", "newline", "{}")
        self.assertEqual(field_json, '{"config": {}}')

    def test_json_field_invalid_object_json_raises(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonField.execute("config", "object", "newline", '{"broken":')
        self.assertIn("Object value must be valid JSON object", str(cm.exception))

    def test_json_field_rejects_fractional_ints(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonField.execute("count", "int", "newline", "1.5")
        self.assertIn("whole number", str(cm.exception))

    def test_json_field_rejects_non_finite_floats(self):
        for raw in ("nan", "inf", "-inf", "Infinity"):
            with self.subTest(raw=raw):
                with self.assertRaises(ValueError) as cm:
                    nodes_mod.JsonField.execute("score", "float", "newline", raw)
                self.assertIn("finite", str(cm.exception))

    def test_json_field_invalid_key_raises(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonField.execute("bad key name", "string", "newline", "x")
        self.assertIn("JSON Field key/value error", str(cm.exception))

    def test_quick_json_empty_entries_return_empty_object(self):
        (json_text,) = nodes_mod.QuickJsonNode.execute(
            pretty_print=False,
            entry_0="",
            entry_1="   ",
        )
        self.assertEqual(json_text, "{}")

    def test_quick_json_parses_inline_entries_and_overwrites_in_numeric_order(self):
        (json_text,) = nodes_mod.QuickJsonNode.execute(
            pretty_print=False,
            entry_0="scene: medina",
            entry_1="mood: dusk",
            entry_2="scene = kasbah",
        )
        self.assertEqual(json.loads(json_text), {"scene": "kasbah", "mood": "dusk"})

    def test_quick_json_supports_positional_execute_binding(self):
        (json_text,) = nodes_mod.QuickJsonNode.execute(
            "scene: medina",
            "mood: dusk",
            "scene = kasbah",
            "",
            "",
            "",
            "",
            "",
            False,
        )
        self.assertEqual(json.loads(json_text), {"scene": "kasbah", "mood": "dusk"})

    def test_quick_json_raises_for_missing_separator(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.QuickJsonNode.execute(pretty_print=True, entry_0="scene medina")
        self.assertIn("key=value", str(cm.exception))

    def test_quick_json_raises_for_empty_key(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.QuickJsonNode.execute(pretty_print=True, entry_0=" = medina")
        self.assertIn("key is required", str(cm.exception))

    def test_quick_json_entry_parser_preserves_value_separators_and_trims_whitespace(self):
        cases = [
            (" prompt = a=b:c ", ("prompt", "a=b:c")),
            (" scene :  medina:golden=hour  ", ("scene", "medina:golden=hour")),
        ]

        for raw_entry, expected in cases:
            with self.subTest(raw_entry=raw_entry):
                self.assertEqual(parsing_mod.parse_quick_json_entry(raw_entry), expected)

    def test_json_array_merge_returns_empty_array_for_missing_inputs(self):
        (json_text,) = nodes_mod.JsonArrayMerge.execute({}, False)
        self.assertEqual(json_text, "[]")

    def test_json_array_merge_blank_connected_input_falls_back_to_empty_string(self):
        (json_text,) = nodes_mod.JsonArrayMerge.execute({"item_1": "   "}, False)
        self.assertEqual(json.loads(json_text), [""])

    def test_json_array_merge_parses_json_values_and_keeps_numeric_order(self):
        (json_text,) = nodes_mod.JsonArrayMerge.execute(
            {
                "item_10": "false",
                "item_2": '{"camera": {"lens": 85}}',
                "item_1": "medina",
                "item_4": "42",
                "item_3": '["warm", 3]',
            },
            False,
        )
        self.assertEqual(json.loads(json_text), ["medina", {"camera": {"lens": 85}}, ["warm", 3], 42, False])

    def test_json_array_merge_pretty_print_true_uses_indented_output(self):
        (json_text,) = nodes_mod.JsonArrayMerge.execute({"item_1": '{"name":"Alice"}', "item_2": "medina"}, True)
        self.assertEqual(json_text, json.dumps([{"name": "Alice"}, "medina"], ensure_ascii=False, indent=2))

    def test_json_object_merge_overwrites_duplicate_keys(self):
        (json_text,) = nodes_mod.JsonObjectMerge.execute(
            {
                "json_object_1": '{"a": 1, "nested": {"x": 1}}',
                "json_object_2": '{"a": 2, "nested": {"y": 2}}',
            },
            "overwrite",
            False,
        )
        self.assertEqual(json.loads(json_text), {"a": 2, "nested": {"x": 1, "y": 2}})

    def test_json_object_merge_error_policy_rejects_duplicate_keys(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonObjectMerge.execute({"json_object_1": '{"a": 1}', "json_object_2": '{"a": 2}'}, "error", False)
        self.assertIn("Duplicate key 'a' in object 1 and object 2.", str(cm.exception))

    def test_r05_duplicate_key_errors_use_human_readable_source_labels(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonObjectMerge.execute(
                {"json_object_1": '{"name": "Alice"}', "json_object_2": '{"name": "Bob"}'},
                "error",
                False,
            )

        message = str(cm.exception)
        self.assertIn("Duplicate key 'name' in object 1 and object 2.", message)
        self.assertNotIn("$json_", message)

    def test_json_object_merge_keep_first_policy(self):
        (json_text,) = nodes_mod.JsonObjectMerge.execute(
            {"json_object_1": '{"a": 1}', "json_object_2": '{"a": 2}'},
            "keep_first",
            False,
        )
        self.assertEqual(json.loads(json_text), {"a": 1})

    def test_json_object_merge_still_accepts_legacy_object_input_names(self):
        (json_text,) = nodes_mod.JsonObjectMerge.execute({"object_1": '{"a": 1}'}, "keep_first", False)
        self.assertEqual(json.loads(json_text), {"a": 1})

    def test_f01_merge_autogrow_merges_multiple_objects_in_numeric_order(self):
        (json_text,) = nodes_mod.JsonObjectMerge.execute(
            {
                "json_object_5": '{"e": 5}',
                "json_object_2": '{"b": 2}',
                "json_object_1": '{"a": 1}',
                "json_object_4": '{"d": 4}',
                "json_object_3": '{"c": 3}',
            },
            "error",
            False,
        )
        self.assertEqual(json.loads(json_text), {"a": 1, "b": 2, "c": 3, "d": 4, "e": 5})

    def test_f01_merge_duplicate_key_errors_reference_autogrow_labels(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonObjectMerge.execute(
                {"json_object_1": '{"name": "Alice"}', "json_object_3": '{"name": "Bob"}'},
                "error",
                False,
            )

        self.assertIn("Duplicate key 'name' in object 1 and object 3.", str(cm.exception))

    def test_root_duplicate_key_error_policy(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute(
                objects={"json_input_1": '{"name":"Alice"}', "json_input_2": '{"name":"Bob"}'},
                preview_json="{}",
                duplicate_key_policy="error",
            )
        self.assertIn("Duplicate key 'name' in field 1 and field 2.", str(cm.exception))

    def test_root_duplicate_key_overwrite_policy(self):
        output = nodes_mod.JsonRootObject.execute(
            objects={"json_input_1": '{"name":"Alice"}', "json_input_2": '{"name":"Bob"}'},
            preview_json="{}",
            duplicate_key_policy="overwrite",
        )
        (json_text,) = output
        self.assertEqual(json.loads(json_text), {"name": "Bob"})

    def test_root_still_accepts_legacy_field_input_names(self):
        output = nodes_mod.JsonRootObject.execute(
            objects={"field_1": '{"name":"Alice"}'},
            preview_json="{}",
            duplicate_key_policy="overwrite",
        )
        (json_text,) = output
        self.assertEqual(json.loads(json_text), {"name": "Alice"})

    def test_json_object_merge_raises_for_invalid_input(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonObjectMerge.execute(
                {
                    "json_object_1": '{"ok": 1}',
                    "json_object_2": '{"broken":',
                },
                "error",
                True,
            )
        self.assertIn("Invalid JSON", str(cm.exception))

    def test_root_strict_false_allows_extra_keys(self):
        schema = '{"type":"object","required":["scene"],"properties":{"scene":{"type":"string"}}}'
        (json_text,) = nodes_mod.JsonRootObject.execute(
            {"json_input_1": '{"scene":"medina","name":"allowed"}'},
            "{}",
            "overwrite",
            schema,
            False,
            True,
        )
        self.assertIn('"scene": "medina"', json_text)
        self.assertIn('"name": "allowed"', json_text)

    def test_root_merges_autogrow_inputs_in_numeric_order(self):
        (json_text,) = nodes_mod.JsonRootObject.execute(
            {
                "json_input_10": '{"a": 10}',
                "json_input_2": '{"a": 2}',
                "json_input_1": '{"a": 1}',
            },
            "{}",
            "",
            False,
            False,
        )
        self.assertEqual(json.loads(json_text), {"a": 10})

    def test_root_strict_true_rejects_extra_keys(self):
        schema = '{"type":"object","required":["scene"],"properties":{"scene":{"type":"string"}}}'
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute(
                {"json_input_1": '{"scene":"medina","name":"not_allowed"}'},
                "{}",
                "overwrite",
                schema,
                True,
                True,
            )
        self.assertIn("Field `name` does not match the schema.", str(cm.exception))

    def test_r04_strict_mode_unexpected_key_uses_schema_wording(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute(
                {"json_input_1": '{"scene":"medina","favourite_numbers":[3,5,8]}'},
                "{}",
                "overwrite",
                '{"type":"object","properties":{"scene":{"type":"string"}}}',
                True,
                True,
            )

        message = str(cm.exception)
        self.assertIn("Field `favourite_numbers` does not match the schema.", message)
        self.assertNotIn("not allowed in strict mode", message)

    def test_root_non_strict_still_enforces_type_mismatch(self):
        schema = '{"type":"object","properties":{"scene":{"type":"int"}}}'
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute(
                {"json_input_1": '{"scene":"string_instead_of_int"}'},
                "{}",
                "overwrite",
                schema,
                False,
                True,
            )
        self.assertIn("Type mismatch", str(cm.exception))

    def test_root_rejects_invalid_schema_json(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute({"json_input_1": '{"scene":"medina"}'}, "{}", "overwrite", '{"type":', False, True)
        self.assertIn("Schema error at `$schema`", str(cm.exception))

    def test_root_rejects_invalid_schema_shape(self):
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute(
                {"json_input_1": '{"scene":"medina"}'},
                "{}",
                "overwrite",
                '{"type":"object","required":"scene"}',
                False,
                True,
            )
        self.assertIn("required", str(cm.exception))

    def test_validate_schema_enum_accepts_string_int_and_float_values(self):
        cases = [
            ("portrait", {"type": "string", "enum": ["portrait", "landscape"]}),
            (50, {"type": "int", "enum": [35, 50, 85]}),
            (1.5, {"type": "float", "enum": [1.25, 1.5, 2.0]}),
        ]

        for value, schema in cases:
            with self.subTest(value=value, schema=schema):
                errors = []
                validation_mod.validate_schema(value, schema, "$.value", False, errors)
                self.assertEqual(errors, [])

    def test_validate_schema_enum_rejects_invalid_value_with_allowed_values_in_message(self):
        errors = []
        validation_mod.validate_schema(
            "panorama",
            {"type": "string", "enum": ["portrait", "landscape", "square"]},
            "$.format",
            False,
            errors,
        )

        self.assertEqual([error["code"] for error in errors], ["enum_mismatch"])
        self.assertIn("'panorama'", errors[0]["message"])
        self.assertIn("'portrait'", errors[0]["message"])
        self.assertIn("'square'", errors[0]["message"])
        self.assertIn("Enum mismatch at `format`", errors_mod.errors_text(errors))

    def test_validate_schema_type_mismatch_includes_actual_value(self):
        errors = []
        validation_mod.validate_schema(42, {"type": "string"}, "$.answer", False, errors)

        self.assertEqual([error["code"] for error in errors], ["type_mismatch"])
        self.assertIn("value: 42", errors[0]["message"])

    def test_validate_schema_pattern_accepts_matching_string(self):
        errors = []
        validation_mod.validate_schema(
            "AB-1234",
            {"type": "string", "pattern": r"^[A-Z]{2}-\d{4}$"},
            "$.code",
            False,
            errors,
        )
        self.assertEqual(errors, [])

    def test_validate_schema_pattern_rejects_non_matching_string(self):
        errors = []
        validation_mod.validate_schema(
            "ab-1234",
            {"type": "string", "pattern": r"^[A-Z]{2}-\d{4}$"},
            "$.code",
            False,
            errors,
        )

        self.assertEqual([error["code"] for error in errors], ["pattern_mismatch"])
        self.assertIn("'ab-1234'", errors[0]["message"])
        self.assertIn(r"^[A-Z]{2}-\d{4}$", errors[0]["message"])
        self.assertIn("Pattern mismatch at `code`", errors_mod.errors_text(errors))

    def test_validate_schema_messages_truncate_long_values(self):
        errors = []
        long_value = "x" * 80
        validation_mod.validate_schema(long_value, {"type": "int"}, "$.value", False, errors)

        self.assertEqual([error["code"] for error in errors], ["type_mismatch"])
        self.assertIn("...", errors[0]["message"])
        self.assertNotIn(long_value, errors[0]["message"])

    def test_validate_schema_pattern_is_ignored_for_non_string_types(self):
        errors = []
        validation_mod.validate_schema(1234, {"type": "int", "pattern": r"^12"}, "$.count", False, errors)
        self.assertEqual(errors, [])

    def test_validate_schema_recursively_checks_nested_required_keys(self):
        schema = {
            "type": "object",
            "required": ["camera"],
            "properties": {
                "camera": {
                    "type": "object",
                    "required": ["lens"],
                    "properties": {
                        "lens": {"type": "int"},
                    },
                }
            },
        }
        errors = []
        validation_mod.validate_schema({"camera": {}}, schema, "$", False, errors)

        self.assertEqual(
            errors,
            [{"path": "$.camera.lens", "message": "Required key is missing", "code": "required_missing"}],
        )

    def test_validate_schema_recursively_checks_nested_types(self):
        schema = {
            "type": "object",
            "properties": {
                "camera": {
                    "type": "object",
                    "properties": {
                        "lens": {"type": "int"},
                    },
                }
            },
        }
        errors = []
        validation_mod.validate_schema({"camera": {"lens": "wide"}}, schema, "$", False, errors)

        self.assertEqual([error["path"] for error in errors], ["$.camera.lens"])
        self.assertEqual([error["code"] for error in errors], ["type_mismatch"])

    def test_validate_schema_recursively_checks_array_items(self):
        schema = {
            "type": "object",
            "properties": {
                "tags": {
                    "type": "array",
                    "items": {"type": "string", "pattern": r"^[a-z_]+$"},
                }
            },
        }
        errors = []
        validation_mod.validate_schema({"tags": ["sunset", "bad-tag", "blue_hour"]}, schema, "$", False, errors)

        self.assertEqual([error["path"] for error in errors], ["$.tags[1]"])
        self.assertEqual([error["code"] for error in errors], ["pattern_mismatch"])

    def test_validate_schema_supports_enum_and_pattern_at_nested_depths(self):
        schema = {
            "type": "object",
            "required": ["scene", "camera"],
            "properties": {
                "scene": {"type": "string", "pattern": r"^[a-z]"},
                "camera": {
                    "type": "object",
                    "required": ["lens"],
                    "properties": {
                        "lens": {"type": "int", "enum": [35, 50, 85, 135]},
                    },
                },
                "tags": {
                    "type": "array",
                    "items": {"type": "string", "pattern": r"^[a-z_]+$"},
                },
            },
        }
        errors = []
        validation_mod.validate_schema(
            {
                "scene": "Medina",
                "camera": {"lens": 24},
                "tags": ["golden_hour", "bad-tag"],
            },
            schema,
            "$",
            False,
            errors,
        )

        self.assertEqual(
            {(error["path"], error["code"]) for error in errors},
            {
                ("$.scene", "pattern_mismatch"),
                ("$.camera.lens", "enum_mismatch"),
                ("$.tags[1]", "pattern_mismatch"),
            },
        )

    def test_root_validates_array_items(self):
        schema = """
        {
          "type": "object",
          "properties": {
            "subjects": {
              "type": "array",
              "items": {
                "type": "object",
                "required": ["description"],
                "properties": {
                  "description": {"type": "string"}
                }
              }
            }
          }
        }
        """
        with self.assertRaises(ValueError) as cm:
            nodes_mod.JsonRootObject.execute(
                {"json_input_1": '{"subjects":[{"description":"ok"},{"pose":"missing description"}]}'},
                "{}",
                "overwrite",
                schema,
                False,
                True,
            )
        self.assertIn("subjects[1].description", str(cm.exception))

    def test_field_to_root_pipeline_merges_nested_fields_and_validates_schema(self):
        (scene_field,) = nodes_mod.JsonField.execute("scene", "string", "newline", "medina")
        (lens_field,) = nodes_mod.JsonField.execute("camera.lens", "int", "newline", "85")
        (tags_field,) = nodes_mod.JsonField.execute("tags", "array", "newline", "golden_hour\nblue_hour")

        schema = json.dumps(
            {
                "type": "object",
                "required": ["scene", "camera", "tags"],
                "properties": {
                    "scene": {"type": "string", "pattern": r"^[a-z]+$"},
                    "camera": {
                        "type": "object",
                        "required": ["lens"],
                        "properties": {
                            "lens": {"type": "int", "enum": [35, 50, 85]},
                        },
                    },
                    "tags": {
                        "type": "array",
                        "items": {"type": "string", "pattern": r"^[a-z_]+$"},
                    },
                },
            }
        )

        output = nodes_mod.JsonRootObject.execute(
            {"json_input_2": lens_field, "json_input_1": scene_field, "json_input_3": tags_field},
            "{}",
            "overwrite",
            schema,
            True,
            False,
        )

        self.assertEqual(
            json.loads(output[0]),
            {
                "scene": "medina",
                "camera": {"lens": 85},
                "tags": ["golden_hour", "blue_hour"],
            },
        )

    def test_field_to_array_to_root_pipeline_builds_array_of_objects_in_numeric_order(self):
        (first_subject,) = nodes_mod.JsonField.execute("name", "string", "newline", "Alice")
        (second_subject,) = nodes_mod.JsonField.execute("name", "string", "newline", "Bob")
        (subjects_array,) = nodes_mod.JsonArrayMerge.execute({"item_2": second_subject, "item_1": first_subject}, False)
        (subjects_field,) = nodes_mod.JsonField.execute("subjects", "array", "newline", subjects_array)

        schema = json.dumps(
            {
                "type": "object",
                "required": ["subjects"],
                "properties": {
                    "subjects": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["name"],
                            "properties": {
                                "name": {"type": "string"},
                            },
                        },
                    }
                },
            }
        )

        output = nodes_mod.JsonRootObject.execute(
            {"json_input_1": subjects_field},
            "{}",
            "overwrite",
            schema,
            True,
            False,
        )

        self.assertEqual(
            json.loads(output[0]),
            {"subjects": [{"name": "Alice"}, {"name": "Bob"}]},
        )

    def test_root_returns_ui_preview_payload(self):
        output = nodes_mod.JsonRootObject.execute({"json_input_1": '{"scene":"medina"}'}, "{}", "overwrite", "", False, False)
        self.assertIsInstance(output, FakeNodeOutput)
        self.assertEqual(tuple(output), ('{"scene": "medina"}',))
        self.assertEqual(output.ui, {"text": ('{"scene": "medina"}',)})


if __name__ == "__main__":
    unittest.main()
