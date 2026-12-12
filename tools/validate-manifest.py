#!/usr/bin/env python3
"""Validate manifest.yml against the schema bundled with the Forge CLI.

`forge lint` needs an Atlassian login for its rule checks; schema validation is
the part that catches manifest mistakes (unknown modules, bad property names,
missing required fields), and that part can run offline like this.
"""
import json
import sys
import yaml
from jsonschema import Draft7Validator

SCHEMA = "/workspace/work/tooling/npm-global/lib/node_modules/@forge/cli/node_modules/@forge/manifest/out/schema/manifest-schema.json"


def main(path: str) -> int:
    manifest = yaml.safe_load(open(path))
    schema = json.load(open(SCHEMA))
    # The bundled schema can lag the manifest: `app.rovo` is required by the linter
    # from 2027-01-05 but is not yet in every published schema copy. Validate it
    # below by hand instead of failing the whole manifest.
    comparing = json.loads(json.dumps(manifest))
    rovo_meta = comparing.get("app", {}).pop("rovo", None)
    validator = Draft7Validator(schema)
    errors = sorted(validator.iter_errors(comparing), key=lambda e: list(e.path))
    if not errors:
        print(f"OK: {path} is valid against the Forge manifest schema "
              f"({len(manifest.get('modules', {}))} module types)")
        # Cross-check our own invariants that the schema cannot express.
        mods = manifest.get("modules", {})
        mcp = mods.get("rovo:mcp", [])
        if len(mcp) != 1:
            print(f"FAIL: expected exactly one rovo:mcp module, found {len(mcp)}")
            return 1
        module = mcp[0]
        if len(module.get("name", "")) > 30:
            print("FAIL: rovo:mcp name exceeds 30 characters")
            return 1
        action_keys = {a["key"] for a in mods.get("action", [])}
        missing = [t for t in module.get("tools", []) if t not in action_keys]
        if missing:
            print(f"FAIL: rovo:mcp tools without an action: {missing}")
            return 1
        if len(module.get("tools", [])) > 50:
            print("FAIL: more than 50 tools")
            return 1
        rovo = rovo_meta
        if rovo is None:
            print("FAIL: app.rovo metadata missing (required for rovo:mcp apps from 2027-01-05)")
            return 1
        if rovo is not None:
            if len(rovo.get("tag", "")) > 8:
                print("FAIL: app.rovo.tag exceeds 8 characters")
                return 1
            if len(rovo.get("description", "")) > 100:
                print("FAIL: app.rovo.description exceeds 100 characters")
                return 1
            if sum(len(k) for k in rovo.get("keywords", [])) > 50:
                print("FAIL: app.rovo.keywords exceed 50 characters in total")
                return 1
        handlers = {f["key"]: f["handler"] for f in mods.get("function", [])}
        for action in mods.get("action", []):
            handler = handlers.get(action.get("function"))
            if not handler:
                print(f"FAIL: action {action['key']} points at unknown function {action.get('function')}")
                return 1
            file_part, _, export_name = handler.partition(".")
            if not file_part or not export_name:
                print(f"FAIL: handler {handler} is not of the form file.export")
                return 1
        print(f"OK: {len(module['tools'])} tools, {len(mods.get('action', []))} actions, "
              f"{len(mods.get('function', []))} functions cross-checked")
        return 0
    for error in errors:
        print(f"FAIL: {'/'.join(str(p) for p in error.path) or '<root>'}: {error.message}")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "manifest.yml"))
