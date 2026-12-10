/**
 * Some clients fill an empty optional prompt field with null, "" or spaces.
 * The MCP spec says prompt arguments are strings, so a null is rejected by the
 * SDK before our prompt code runs ("Failed to attach prompt" in Claude).
 * This drops null/blank arguments from prompts/get requests, and logs the
 * prompt name and argument keys so `wrangler tail` shows what a client sent.
 */
export async function normalizePromptArgs(request: Request): Promise<Request> {
  if (request.method !== "POST") return request;
  const text = await request.clone().text();
  let msg: any;
  try {
    msg = JSON.parse(text);
  } catch {
    return request; // not JSON: let the MCP handler answer with its own error
  }
  if (msg?.method !== "prompts/get") return request;

  const args = msg.params?.arguments;
  console.log(JSON.stringify({ event: "prompts/get", name: msg.params?.name, arguments: args ?? null }));
  if (!args || typeof args !== "object") return request;

  for (const [key, value] of Object.entries(args)) {
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
      delete args[key];
    } else if (typeof value === "string") {
      args[key] = value.trim();
    }
  }
  return new Request(request, { body: JSON.stringify(msg) });
}
