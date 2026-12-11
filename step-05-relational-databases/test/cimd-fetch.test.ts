import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientMetadataResource } from "../src/cimd-fetch";

const CLIENT_DOC = "https://chatgpt.com/oauth/client.json";

function stubFetch(status: number, headers: Record<string, string> = {}) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(status === 304 ? null : "{}", { status, headers }));
}

afterEach(() => vi.restoreAllMocks());

describe("CIMD fetcher (security review)", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    it(`refuses a ${status} redirect`, async () => {
      stubFetch(status, { location: "https://evil.example/client.json" });
      await expect(fetchClientMetadataResource(CLIENT_DOC)).rejects.toThrow(/redirect/);
    });
  }

  it("lets 304 Not Modified through, for If-None-Match revalidation", async () => {
    stubFetch(304);
    const res = await fetchClientMetadataResource(CLIENT_DOC, { headers: { "if-none-match": '"abc"' } });
    expect(res.status).toBe(304);
  });

  it("asks fetch not to follow redirects at all", async () => {
    const spy = stubFetch(200);
    await fetchClientMetadataResource(CLIENT_DOC);
    expect(spy.mock.calls[0]![1]!.redirect).toBe("manual");
  });

  it("refuses plain HTTP, IP addresses and local host names", async () => {
    for (const url of ["http://chatgpt.com/oauth/client.json", "https://127.0.0.1/c.json", "https://[::1]/c.json", "https://localhost/c.json", "https://db.internal/c.json"]) {
      await expect(fetchClientMetadataResource(url)).rejects.toThrow();
    }
  });
});
