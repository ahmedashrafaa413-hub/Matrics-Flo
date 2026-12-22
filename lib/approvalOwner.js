// Who may approve what Claude proposed (Snapchat changes, new campaigns):
// the signed-in MetricsFlo owner, through the browser session only. A request
// with an Authorization header (how the MCP connector authenticates) is refused.
import { cookies } from "next/headers";
import { requireUser } from "./serverAuth";

export async function ownerFromCookie(request) {
  if (request.headers.get("authorization")) {
    const e = new Error("Approvals accept the browser session only, not API tokens.");
    e.status = 403;
    throw e;
  }
  if (!cookies().get("sb-access-token")?.value && !cookies().get("sb-refresh-token")?.value) {
    const e = new Error("Sign in to MetricsFlo first.");
    e.status = 401;
    throw e;
  }
  const user = await requireUser(request);
  const ownerId = process.env.METRICSFLO_AI_OWNER_USER_ID;
  if (!ownerId || user.id !== ownerId) {
    const e = new Error("Only the MetricsFlo owner can approve changes.");
    e.status = 403;
    throw e;
  }
  return user;
}
