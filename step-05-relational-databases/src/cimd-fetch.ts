/**
 * Fetch transport for Client ID Metadata Documents (CIMD) on Cloudflare Workers.
 *
 * When Claude or ChatGPT connect, their client_id is an HTTPS URL to a JSON
 * document describing them (ChatGPT: https://chatgpt.com/oauth/client.json).
 * Better Auth fetches it through this function. Rules:
 * - HTTPS only, and never to an IP address or a local-looking host name.
 * - Never follow a redirect (301, 302, 303, 307, 308): a redirect could point
 *   the server at a place the client's own URL doesn't control.
 * - Let 304 Not Modified through: Better Auth revalidates a cached document
 *   with If-None-Match and expects a 304.
 * Workers can't resolve DNS or pin an address themselves, but outbound fetches
 * from a Worker go through Cloudflare's network and can't reach private or
 * loopback addresses, which covers the "no special-use addresses" rule.
 */
const BLOCKED_HOSTS = /^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i;
const IP_LITERAL = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const TIMEOUT_MS = 5000;

export async function fetchClientMetadataResource(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.protocol !== "https:") throw new Error("Client metadata must be fetched over HTTPS");
  if (IP_LITERAL.test(url.hostname) || BLOCKED_HOSTS.test(url.hostname)) {
    throw new Error("Client metadata host is not allowed");
  }
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS),
  });
  if (REDIRECTS.has(response.status)) {
    throw new Error(`Client metadata request was redirected (HTTP ${response.status}); redirects are refused`);
  }
  return response;
}
