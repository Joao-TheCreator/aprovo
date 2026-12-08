import { PhoneFrame } from "@/components/app/PhoneFrame";
import { listApiTokens } from "@/lib/mcp/actions";
import { TOOLS } from "@/lib/mcp/tools";
import { ConnectAiPanel } from "./ConnectAiPanel";

export const metadata = { title: "Conectar IA" };
export const dynamic = "force-dynamic";

export default async function ConectarIaPage() {
  const tokens = await listApiTokens();
  const baseUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const tools = TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    writes: t.writes,
  }));
  return (
    <PhoneFrame className="flex flex-col gap-6 pb-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-h1">Conecte a sua IA</h1>
        <p className="text-body text-muted-foreground">
          Ligue o Claude, o ChatGPT ou outro assistente compatível com MCP ao Aprovo. A IA passa a
          ver os seus perfis, o feed planejado e o retorno dos clientes, e pode escrever legendas e
          gerar links de aprovação por você.
        </p>
      </div>
      <ConnectAiPanel endpoint={`${baseUrl}/api/mcp`} tokens={tokens} tools={tools} />
    </PhoneFrame>
  );
}
