"use client";

import { Check, Copy, KeyRound, Loader2, PenLine, Eye, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createApiToken, revokeApiToken, type ApiTokenSummary } from "@/lib/mcp/actions";

type ToolInfo = { name: string; title: string; description: string; writes: boolean };

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption text-muted-foreground font-semibold">{label}</span>
      <div className="bg-surface-2 flex items-center gap-2 rounded-2xl p-2 pl-3">
        <code className="min-w-0 flex-1 text-xs break-all">{value}</code>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Copiar ${label.toLowerCase()}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              toast.error("Não foi possível copiar. Selecione o texto e copie.");
            }
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </Button>
      </div>
    </div>
  );
}

const fmt = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(
        new Date(d),
      )
    : "nunca";

export function ConnectAiPanel({
  endpoint,
  tokens,
  tools,
}: {
  endpoint: string;
  tokens: ApiTokenSummary[];
  tools: ToolInfo[];
}) {
  const router = useRouter();
  const [name, setName] = useState("Claude");
  const [fresh, setFresh] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function create() {
    start(async () => {
      const res = await createApiToken({ name });
      if (res.ok) {
        setFresh(res.data.token);
        router.refresh();
      } else toast.error(res.message);
    });
  }

  function revoke(id: string) {
    start(async () => {
      const res = await revokeApiToken(id);
      if (res.ok) {
        toast.success("Conexão revogada");
        router.refresh();
      } else toast.error(res.message);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>1. Gere uma chave de conexão</CardTitle>
          <CardDescription>
            A chave dá à IA o mesmo acesso que você tem no Aprovo. Ela aparece uma única vez: guarde
            ou cole direto no assistente.
          </CardDescription>
        </CardHeader>
        {fresh ? (
          <div className="flex flex-col gap-3">
            <CopyField label="URL do conector (Claude e ChatGPT)" value={`${endpoint}/${fresh}`} />
            <CopyField label="Chave (para enviar como Bearer)" value={fresh} />
            <Button variant="secondary" onClick={() => setFresh(null)}>
              Já copiei
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor="token-name">Nome da conexão</Label>
            <div className="flex gap-2">
              <Input
                id="token-name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Claude da agência"
              />
              <Button onClick={create} disabled={pending || !name.trim()}>
                {pending ? (
                  <Loader2 aria-hidden className="motion-safe:animate-spin" />
                ) : (
                  <KeyRound aria-hidden />
                )}
                Gerar
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Adicione no seu assistente</CardTitle>
        </CardHeader>
        <div className="text-body flex flex-col gap-3">
          <div>
            <p className="font-semibold">Claude (claude.ai, app de desktop e celular)</p>
            <p className="text-muted-foreground">
              Configurações › Conectores › Adicionar conector personalizado. Dê o nome
              &quot;Aprovo&quot; e cole a <strong>URL do conector</strong> gerada acima.
            </p>
          </div>
          <div>
            <p className="font-semibold">ChatGPT</p>
            <p className="text-muted-foreground">
              Configurações › Apps e conectores › Configurações avançadas: ative o{" "}
              <strong>Modo desenvolvedor</strong>. Depois, em Apps e conectores › Criar, dê o nome
              &quot;Aprovo&quot;, cole a <strong>URL do conector</strong> e escolha a autenticação{" "}
              <strong>Sem autenticação</strong> (a chave já vai na URL). Disponível nos planos que
              têm o modo desenvolvedor.
            </p>
          </div>
          <div>
            <p className="font-semibold">Claude Code</p>
            <code className="bg-surface-2 mt-1 block rounded-2xl p-3 text-xs break-all">
              claude mcp add --transport http aprovo {endpoint} --header &quot;Authorization: Bearer
              SUA_CHAVE&quot;
            </code>
          </div>
          <div>
            <p className="font-semibold">Outros clientes MCP</p>
            <p className="text-muted-foreground">
              Transporte HTTP (Streamable HTTP) em <code className="text-xs">{endpoint}</code>, com
              o cabeçalho <code className="text-xs">Authorization: Bearer SUA_CHAVE</code>.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>O que a IA pode fazer</CardTitle>
          <CardDescription>
            Nada é publicado no Instagram nem enviado ao cliente pela IA: links de aprovação voltam
            para você compartilhar.
          </CardDescription>
        </CardHeader>
        <ul className="flex flex-col gap-3">
          {tools.map((t) => (
            <li key={t.name} className="flex gap-3">
              <span
                aria-hidden
                className="bg-brand-soft text-brand-ink flex size-9 shrink-0 items-center justify-center rounded-2xl"
              >
                {t.writes ? <PenLine className="size-4" /> : <Eye className="size-4" />}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-body flex flex-wrap items-center gap-2 font-semibold">
                  {t.title}
                  <Badge variant={t.writes ? "warning" : "secondary"}>
                    {t.writes ? "altera dados" : "só leitura"}
                  </Badge>
                </p>
                <p className="text-caption text-muted-foreground">{t.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Conexões ativas</CardTitle>
          <CardDescription>Revogue uma chave para cortar o acesso na hora.</CardDescription>
        </CardHeader>
        {tokens.length === 0 ? (
          <p className="text-body text-muted-foreground">Nenhuma conexão ainda.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {tokens.map((t) => (
              <li
                key={t.id}
                className="bg-surface-2 flex items-center justify-between gap-3 rounded-2xl p-3"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="text-body truncate font-semibold">{t.name}</span>
                  <span className="text-caption text-muted-foreground" suppressHydrationWarning>
                    {t.prefix}… · criada {fmt(t.createdAt)} · último uso {fmt(t.lastUsedAt)}
                  </span>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Revogar ${t.name}`}
                  disabled={pending}
                  onClick={() => revoke(t.id)}
                  className="hover:text-danger-ink"
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
