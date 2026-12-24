import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const route = await readFile(new URL("../app/api/mcp/route.js", import.meta.url), "utf8");

// A property that is in a tool's schema but not in TOOL_ARGS makes every call
// that uses it fail with "Unexpected arguments".
test("every documented tool argument is accepted by the MCP route", () => {
  const tools = [...route.matchAll(/^const (\w+_TOOL|TOOL) = \{\n([\s\S]*?)^\};/gm)];
  assert.ok(tools.length >= 10);
  let checked = 0;
  for (const [, constant, body] of tools) {
    const line = route.match(new RegExp(`\\[${constant}\\.name\\]: \\[([^\\]]*)\\]`));
    assert.ok(line, `${constant} has no TOOL_ARGS entry`);
    const accepted = [...line[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
    const documented = [...body.matchAll(/^ {6}(\w+): \{/gm)].map((m) => m[1]);
    for (const key of documented) assert.ok(accepted.includes(key), `${constant}: "${key}" is documented but refused`);
    checked += documented.length;
  }
  assert.ok(checked >= 40, `only ${checked} arguments checked`);
});

test("a scheduled ad set copy is accepted", () => {
  assert.match(route, /\[SNAP_PROPOSE_CHANGE_TOOL\.name\]: \[[^\]]*"start_date"/);
});
