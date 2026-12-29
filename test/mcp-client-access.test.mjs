import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { READ_ONLY_TOOLS, clientMayUseTool, isReadOnlyClient, oauthClientId } from "../lib/mcpClientAccess.mjs";
import { fetchTikTokReport } from "../lib/tiktokApi.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const CLAUDE = "a86e989b-d668-481a-8105-6fc1a74d9f39";
const AGENTS = "11111111-2222-3333-4444-555555555555";
const WRITES = ["snap_propose_change", "snap_propose_undo", "propose_campaign", "cancel_campaign_proposal"];

test("the client is read from the token, and an unreadable token is never a website login", () => {
  assert.equal(oauthClientId(jwt({ sub: "u" })), null);
  assert.equal(oauthClientId(jwt({ sub: "u", client_id: AGENTS })), AGENTS);
  for (const bad of ["", "abc", "a.b.c", null, jwt(null), jwt({ client_id: "" })]) assert.equal(oauthClientId(bad), "unknown");
});

test("unlisted clients only read; the existing connectors and website logins keep every tool", () => {
  for (const id of [AGENTS, "unknown"]) {
    assert.ok(isReadOnlyClient(id));
    for (const tool of WRITES) assert.equal(clientMayUseTool(id, tool), false);
    assert.ok(clientMayUseTool(id, "get_google_ads_insights"));
    assert.equal(clientMayUseTool(id, "a_tool_added_later"), false);
  }
  for (const id of [CLAUDE, null]) for (const tool of WRITES) assert.ok(clientMayUseTool(id, tool));
});

test("every MCP tool is classed as a read or a write", async () => {
  const route = await read("app/api/mcp/route.js");
  const names = [...route.matchAll(/^const (?:\w+_TOOL|TOOL) = \{\s*name: "(\w+)"/gm)].map((m) => m[1]);
  assert.deepEqual([...names].sort(), [...READ_ONLY_TOOLS, ...WRITES].sort());
});

test("the route checks the client before any tool runs", async () => {
  const route = await read("app/api/mcp/route.js");
  assert.ok(route.indexOf("auth.getUser(token)") < route.indexOf("oauthClientId(token)"));
  assert.ok(route.indexOf("if (!clientMayUseTool(clientId, name))") < route.indexOf("if (name === FIELDS_TOOL.name)"));
  assert.match(route, /\.filter\(\(tool\) => clientMayUseTool\(clientId, tool\.name\)\)/);
});

test("AI client tokens cannot open the app's own API or a browser session", async () => {
  assert.match(await read("lib/serverAuth.js"), /oauthClientId\(accessToken\) !== null\) \{\s*return \{ user: null/);
  assert.match(await read("app/api/auth/session/route.js"), /oauthClientId\(accessToken\) !== null/);
});

test("a TikTok read waits once when TikTok says too many requests", async (t) => {
  const replies = [{ code: 40100, message: "App 1 reaches the QPS limit 10, current QPS is 11." }, { code: 0, data: { list: [], page_info: { total_page: 1 } } }];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => Response.json(replies[Math.min(calls++, 1)]));
  const args = { token: "t", advertiserId: "1", startDate: "2026-12-28", endDate: "2026-12-28", retryDelayMs: 1 };
  assert.deepEqual((await fetchTikTokReport(args)).rows, []);
  assert.equal(calls, 2);
  t.mock.method(globalThis, "fetch", async () => { calls++; return Response.json(replies[0]); });
  await assert.rejects(fetchTikTokReport(args), /QPS limit/);
  assert.equal(calls, 4);
});
