/**
 * MCP connector endpoint (Streamable HTTP, stateless, JSON responses).
 * Auth: personal access token from "Conectar IA", either as `Authorization: Bearer <token>`
 * (Claude Code, Claude Desktop config, other clients) or as the last path segment
 * `/api/mcp/<token>` (clients that only take a URL, like claude.ai custom connectors).
 */
import { NextResponse, type NextRequest } from "next/server";
import { allow } from "@/lib/approvals/rate-limit";
import { handleMcpMessage } from "@/lib/mcp/server";
import { verifyApiToken } from "@/lib/mcp/tokens";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 256 * 1024;

function unauthorized() {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32001, message: "Token inválido ou revogado. Gere um novo em Conectar IA." },
    },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="aprovo"' } },
  );
}

function tokenFrom(req: NextRequest, segments: string[] | undefined): string | null {
  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  if (segments?.length === 1) return segments[0];
  return null;
}

type Ctx = { params: Promise<{ token?: string[] }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { token: segments } = await ctx.params;
  const clear = tokenFrom(req, segments);
  if (!clear) return unauthorized();
  // Per token prefix: 120 calls/minute is far above any assistant's normal pace.
  if (!allow(`mcp:${clear.slice(0, 16)}`, 120)) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32002, message: "Muitas chamadas. Aguarde." } },
      { status: 429 },
    );
  }
  const actor = await verifyApiToken(clear);
  if (!actor) return unauthorized();

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Requisição grande demais." } },
      { status: 413 },
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido." } },
      { status: 400 },
    );
  }

  const result = await handleMcpMessage(actor, body);
  if (result === null) return new NextResponse(null, { status: 202 });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

/** No server-initiated stream: this server is stateless. */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
