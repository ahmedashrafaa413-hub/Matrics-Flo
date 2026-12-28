import test from "node:test";
import assert from "node:assert/strict";
import { trustedPerformanceOrigin, workspaceCookie } from "../lib/performanceRequest.mjs";
test("performance forwarding uses a server-controlled origin", () => {
  assert.equal(trustedPerformanceOrigin({ NODE_ENV: "production" }), "https://www.metricsflo.com");
  assert.equal(trustedPerformanceOrigin({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "project-123.vercel.app" }), "https://project-123.vercel.app");
  assert.throws(() => trustedPerformanceOrigin({ VERCEL_ENV: "preview", VERCEL_URL: "evil.example/path" }));
});
test("only the authorized workspace cookie is forwarded", () => {
  assert.equal(workspaceCookie("sb-access-token=session; metricsflo_active_workspace=other; metricsflo_active_workspace=older", "authorized"),
    "sb-access-token=session; metricsflo_active_workspace=authorized");
  assert.equal(workspaceCookie(null, "w"), "metricsflo_active_workspace=w");
  assert.throws(() => workspaceCookie("", ""));
});
