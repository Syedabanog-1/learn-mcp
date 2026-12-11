import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import { getAuth } from "./auth";
import { normalizePromptArgs } from "./normalize-prompt-args";
import { consentPage, signInPage } from "./pages";
import { buildServer } from "./server";
import { currentRole, type Identity } from "./tenant";

// Created ONCE per isolate. For every request the factory builds a fresh
// McpServer for the identity passed in authInfo.extra by the /mcp route below.
const mcpHandler = createMcpHandler(
  (ctx) => {
    const identity = ctx.authInfo?.extra?.identity as Identity | undefined;
    if (!identity) throw new Error("MCP request reached the server without a verified identity");
    return buildServer({ identity, onNotesChanged: () => mcpHandler.notify.resourcesChanged() });
  },
  { route: "/mcp" },
);

function jsonRpcError(status: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }, { status });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const auth = getAuth();

    // Better Auth: sign-in, OAuth endpoints, JWKS and discovery metadata.
    if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
      return auth.handler(request);
    }
    if (url.pathname === "/sign-in") return signInPage();
    if (url.pathname === "/consent") return consentPage(url);

    if (url.pathname === "/mcp") {
      // No valid token -> 401 with a WWW-Authenticate header pointing at our
      // protected resource metadata, so Claude and ChatGPT start the sign-in.
      const protectedMcp = requireMcpAuth(
        auth,
        async (req, claims) => {
          const userId = claims.sub;
          const orgId = typeof claims.org_id === "string" ? claims.org_id : undefined;
          if (!userId || !orgId) return jsonRpcError(403, "This token has no user or company. Reconnect the connector.");
          // Role is read from the membership table on EVERY request, so removing
          // someone or changing their role takes effect on their next call.
          const role = await currentRole(env.AUTH_DB, userId, orgId);
          if (!role) return jsonRpcError(403, "You are no longer a member of this company.");
          const identity: Identity = { userId, orgId, role };
          const authHeader = req.headers.get("authorization") ?? "";
          return mcpHandler.fetch(await normalizePromptArgs(req), {
            authInfo: {
              token: authHeader.replace(/^Bearer\s+/i, ""),
              clientId: typeof claims.azp === "string" ? claims.azp : "unknown",
              scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
              expiresAt: claims.exp,
              extra: { identity },
            },
          });
        },
        { resource: `${env.BETTER_AUTH_URL}/mcp` },
      );
      return protectedMcp(request);
    }

    if (url.pathname === "/") {
      return new Response("learn-mcp-step-04: MCP endpoint is at /mcp (sign-in required)\n", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
