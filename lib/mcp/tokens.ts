// Server-only module: never import from client components.
/** Personal access tokens for the MCP connector. Only the SHA-256 hash is persisted. */
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { apiTokens, users, workspaces } from "@/db/schema";
import { hashToken, issueToken } from "@/lib/approvals/token";
import type { Actor } from "@/lib/auth/actor";
import { getMemberRole } from "@/lib/workspace/membership";

/** Clear tokens look like `aprovo_<43 base64url chars>`, so they are easy to spot if leaked. */
export const TOKEN_PREFIX = "aprovo_";

export function newClearToken(): string {
  return `${TOKEN_PREFIX}${issueToken()}`;
}

export function tokenDisplayPrefix(clear: string): string {
  return clear.slice(0, TOKEN_PREFIX.length + 6);
}

/**
 * Resolves a clear token to the acting user, or null when unknown, revoked, or when the user is
 * no longer a member of the token's workspace (or the workspace was deleted).
 */
export async function verifyApiToken(clear: string): Promise<Actor | null> {
  if (!clear.startsWith(TOKEN_PREFIX) || clear.length > 200) return null;
  const [row] = await db
    .select({ token: apiTokens, user: users, ws: workspaces })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .innerJoin(workspaces, eq(workspaces.id, apiTokens.workspaceId))
    .where(
      and(
        eq(apiTokens.tokenHash, hashToken(clear)),
        isNull(apiTokens.revokedAt),
        isNull(workspaces.deletedAt),
      ),
    )
    .limit(1);
  if (!row) return null;
  const role = await getMemberRole(db, row.token.workspaceId, row.user.id);
  if (!role) return null;
  // Best effort; a failed timestamp update must not block the call.
  void db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiTokens.id, row.token.id))
    .catch(() => {});
  return {
    id: row.user.id,
    name: row.user.name,
    email: row.user.email,
    image: row.user.image,
    via: "mcp",
  };
}
