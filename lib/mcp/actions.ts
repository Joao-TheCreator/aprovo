"use server";
/** Session-authenticated management of MCP tokens (aba "Conectar IA"). */
import { and, desc, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { apiTokens } from "@/db/schema";
import { hashToken } from "@/lib/approvals/token";
import { getCurrentWorkspace, requireUser } from "@/lib/auth/require";
import type { ActionResult } from "@/lib/profiles/contracts";
import { newClearToken, tokenDisplayPrefix } from "./tokens";

export type ApiTokenSummary = {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
};

const MAX_ACTIVE_TOKENS = 10;

const createSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome para a conexão.").max(60),
});

export async function listApiTokens(): Promise<ApiTokenSummary[]> {
  const user = await requireUser();
  return db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
      createdAt: apiTokens.createdAt,
      lastUsedAt: apiTokens.lastUsedAt,
    })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
}

/** Creates a token and returns the clear value once; it is never shown again. */
export async function createApiToken(input: {
  name: string;
}): Promise<ActionResult<{ token: string }>> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "invalid_input",
      message: parsed.error.issues[0]?.message ?? "Erro.",
    };
  }
  const user = await requireUser();
  const ws = await getCurrentWorkspace(user.id);
  if (!ws) return { ok: false, code: "not_found", message: "Workspace não encontrado." };
  const active = await listApiTokens();
  if (active.length >= MAX_ACTIVE_TOKENS) {
    return {
      ok: false,
      code: "too_many",
      message: `No máximo ${MAX_ACTIVE_TOKENS} conexões ativas. Revogue uma antes de criar outra.`,
    };
  }
  const token = newClearToken();
  await db.insert(apiTokens).values({
    workspaceId: ws.id,
    userId: user.id,
    name: parsed.data.name,
    tokenHash: hashToken(token),
    prefix: tokenDisplayPrefix(token),
  });
  revalidatePath("/conectar-ia");
  return { ok: true, data: { token } };
}

export async function revokeApiToken(id: string): Promise<ActionResult> {
  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, code: "not_found", message: "Conexão não encontrada." };
  }
  const user = await requireUser();
  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, user.id)));
  revalidatePath("/conectar-ia");
  return { ok: true, data: undefined };
}
