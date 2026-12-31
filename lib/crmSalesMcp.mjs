// Server-only Lord CRM discovery. Never log the credential-bearing URL.
export async function discoverCrmTools(endpoint, fetchImpl = fetch) {
  const url = new URL(endpoint);
  if (url.origin !== "https://crm.lord-men.com" || url.username || url.password || url.search || url.hash || !/^\/mcp-sales\/[a-f0-9]{32,128}$/.test(url.pathname)) {
    throw new Error("Invalid CRM endpoint");
  }
  let session, version = "2025-03-26";
  async function rpc(method, params, id) {
    const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    if (session) headers["Mcp-Session-Id"] = session;
    if (method !== "initialize") headers["MCP-Protocol-Version"] = version;
    let response;
    try {
      response = await fetchImpl(url.toString(), { method: "POST", headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000), body: JSON.stringify({jsonrpc:"2.0", ...(id === undefined ? {} : {id}), method, params}) });
    } catch { throw new Error("CRM transport unavailable"); }
    if (!response.ok) throw new Error("CRM HTTP " + response.status);
    session = response.headers.get("Mcp-Session-Id") || session;
    if (id === undefined) { await response.body?.cancel(); return; }
    let payload;
    if (response.headers.get("content-type")?.includes("text/event-stream")) {
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const {value, done} = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, {stream:true});
          if (buffer.length > 1000000) throw new Error("CRM response too large");
          let match;
          while ((match = /\r?\n\r?\n/.exec(buffer))) {
            const event = buffer.slice(0, match.index);
            buffer = buffer.slice(match.index + match[0].length);
            const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
            if (!data) continue;
            const parsed = JSON.parse(data);
            if (parsed.id === id) { payload = parsed; break; }
          }
          if (payload) break;
        }
      } finally { await reader.cancel(); }
    } else {
      payload = await response.json();
    }
    if (payload?.id !== id || payload.error || !payload.result) throw new Error("CRM RPC failed: " + method);
    return payload.result;
  }
  const init = await rpc("initialize", {protocolVersion:version, capabilities:{}, clientInfo:{name:"MetricsFlo",version:"1.0"}}, 1);
  version = init.protocolVersion;
  if (!["2025-03-26","2025-06-18","2025-11-25"].includes(version)) throw new Error("Unsupported CRM protocol");
  await rpc("notifications/initialized", {}, undefined);
  const tools = [];
  let cursor;
  for (let page=0; page<10; page++) {
    const result = await rpc("tools/list", cursor ? {cursor} : {}, page+2);
    if (!Array.isArray(result.tools)) throw new Error("Invalid CRM tool list");
    tools.push(...result.tools.map(t => ({name:t.name, description:t.description, inputSchema:t.inputSchema, annotations:t.annotations})));
    cursor = result.nextCursor;
    if (!cursor) return tools;
  }
  throw new Error("CRM tool list incomplete");
}
