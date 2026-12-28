export function trustedPerformanceOrigin(env = process.env) {
  if (env.VERCEL_ENV === "preview" && env.VERCEL_URL) {
    if (!/^[a-zA-Z0-9.-]+\.vercel\.app$/.test(env.VERCEL_URL)) throw new Error("Invalid preview host");
    return "https://" + env.VERCEL_URL;
  }
  return env.NODE_ENV === "production" ? "https://www.metricsflo.com" : "http://localhost:3000";
}
export function workspaceCookie(cookie = "", workspaceId) {
  if (!workspaceId) throw new Error("Workspace is required");
  return String(cookie || "").split(";").map(part => part.trim())
    .filter(part => part && !part.startsWith("metricsflo_active_workspace="))
    .concat("metricsflo_active_workspace=" + encodeURIComponent(workspaceId)).join("; ");
}
