import { env } from "cloudflare:workers";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientMetadataResource } from "./cimd-fetch";
import { firstOrganizationOf, slugFor } from "./tenant";

/**
 * Better Auth, with D1 as its database.
 * - jwt(): signs the access tokens and serves /jwks.
 * - mcp(): the OAuth 2.1 authorization server for MCP, plus the protected
 *   resource metadata (RFC 9728) clients use to find it.
 * - cimd(): lets Claude and ChatGPT identify themselves with a Client ID
 *   Metadata Document (the 2026-07-28 spec's preferred way).
 * - organization(): every user belongs to a company (tenant) with a role.
 */
function createAuth() {
  const baseURL = env.BETTER_AUTH_URL;
  const resource = `${baseURL}/mcp`;

  const auth = betterAuth({
    appName: "Stockroom (learn-mcp-step-05)",
    baseURL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    // D1 binding: Better Auth detects it and uses its D1 SQLite dialect.
    database: env.AUTH_DB,
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    // The jwt() plugin's own /token route isn't needed: mcp() issues tokens.
    disabledPaths: ["/token"],
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      organization({
        // A user who creates a company is its admin. Roles used: admin, member.
        creatorRole: "admin",
      }),
      mcp({
        loginPage: "/sign-in",
        consentPage: "/consent",
        resource,
        // The company chosen when connecting is the consent's reference, and
        // it goes into the access token as org_id. It is never a tool input.
        postLogin: {
          page: "/sign-in",
          shouldRedirect: async () => false,
          consentReferenceId: async ({ session }) => {
            // On sign-up the session is created before the personal company
            // exists (the user.create "after" hook runs later), so that first
            // session has no active company. Fall back to the user's first company.
            const s = session as { activeOrganizationId?: string | null; userId: string };
            const orgId = s.activeOrganizationId || (await firstOrganizationOf(env.AUTH_DB, s.userId));
            if (!orgId) throw new Error("No company is selected for this session");
            return orgId;
          },
        },
        customAccessTokenClaims: async ({ referenceId }) => (referenceId ? { org_id: referenceId } : {}),
        // Dynamic Client Registration only as the fallback the spec still allows.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        // Anyone can register through DCR, so such clients only get the basic scopes.
        clientRegistrationDefaultScopes: ["openid", "profile", "email", "offline_access"],
      }),
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
    databaseHooks: {
      user: {
        create: {
          // First sign-up: create a personal company with this user as admin.
          after: async (user) => {
            await auth.api.createOrganization({
              body: { name: `${user.name || user.email}'s company`, slug: slugFor(user.id), userId: user.id },
            });
          },
        },
      },
      session: {
        create: {
          // Every new session starts in the user's company.
          before: async (session) => {
            const orgId = await firstOrganizationOf(env.AUTH_DB, session.userId);
            return { data: { ...session, activeOrganizationId: orgId } };
          },
        },
      },
    },
  });
  return auth;
}

/**
 * A fresh Better Auth instance for every request. Better Auth starts async
 * setup (its `$context` promise) inside the request that first uses it, and
 * Workers forbid settling a promise from one request inside another, so an
 * instance cached across requests fails on the second request. Building it
 * per request is cheap and keeps nothing in module scope.
 */
export function getAuth() {
  return createAuth();
}

export type Auth = ReturnType<typeof createAuth>;
