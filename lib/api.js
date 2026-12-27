async function requestJSON(url, { method = "GET", body, timeoutMs = 0 } = {}) {
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(url, {
      method, credentials: "include", cache: "no-store", signal: controller?.signal,
      ...(method === "POST" ? { headers: {"Content-Type":"application/json"}, body: JSON.stringify(body || {}) } : {})
    });
    let data;
    try { data = await response.json(); }
    catch (error) {
      if (error?.name === "AbortError") throw error;
      throw new Error("Unexpected server response (" + response.status + "). Please retry.");
    }
    if (!response.ok || data?.success === false) {
      throw new Error(data?.error?.message || (typeof data?.error === "string" ? data.error : "") || "Request failed: " + response.status);
    }
    return data;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("The request took too long. Please try a shorter date range.");
    throw error;
  } finally { if (timer) clearTimeout(timer); }
}
export function apiGet(url, options = {}) { return requestJSON(url, options); }
export function apiPost(url, body, options = {}) { return requestJSON(url, {...options, method:"POST", body}); }
