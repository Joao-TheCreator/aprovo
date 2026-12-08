// Server-only module: never import from client components.
/**
 * Tools exposed by the Aprovo MCP connector. Every handler runs inside runAsActor(), so it reuses
 * the app's own queries and actions with their workspace checks; nothing here queries tenant data
 * directly.
 */
import { z } from "zod";
import { createApprovalRequest } from "@/lib/approvals/actions";
import { listApprovalRequests } from "@/lib/approvals/queries";
import { updatePost } from "@/lib/posts/actions";
import { getPost } from "@/lib/posts/queries";
import { getProfileFeed, listProfiles } from "@/lib/profiles/queries";
import { listPublications } from "@/lib/publishing/queries";

/** An error whose message is meant for the user (returned as a tool result with isError). */
export class ToolError extends Error {}

export type McpTool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  /** true when the tool changes data (clients may ask the user before calling it). */
  writes: boolean;
  run: (args: unknown) => Promise<unknown>;
};

function tool<S extends z.ZodObject>(def: {
  name: string;
  title: string;
  description: string;
  input: S;
  writes: boolean;
  run: (args: z.infer<S>) => Promise<unknown>;
}): McpTool {
  return {
    ...def,
    run: (args) => def.run(def.input.parse(args ?? {})),
  };
}

const uuid = (what: string) => z.string().uuid().describe(`ID (UUID) ${what}`);

const STATUS_LABEL: Record<string, string> = {
  draft: "rascunho",
  pending_approval: "aguardando aprovação",
  approved: "aprovada",
  changes_requested: "ajustes solicitados",
  scheduled: "agendada",
  publishing: "publicando",
  published: "publicada",
  publish_failed: "falha ao publicar",
};
const status = (s: string) => STATUS_LABEL[s] ?? s;

const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const postUrl = (profileId: string, postId: string) =>
  `${appUrl()}/perfis/${profileId}/posts/${postId}`;
const normalize = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const TOOLS: McpTool[] = [
  /*
   * `search` and `fetch` follow the shape ChatGPT expects for deep research and company knowledge
   * (search -> {results: [{id, title, url}]}, fetch -> {id, title, text, url, metadata}).
   */
  tool({
    name: "search",
    title: "Buscar publicações",
    description:
      'Busca publicações planejadas em todos os perfis do workspace pelo texto da legenda, pelo @ do perfil ou pelo status (ex.: "aprovada", "ajustes"). Devolve ids para usar em fetch.',
    input: z.object({
      query: z.string().trim().max(200).describe("Texto a procurar."),
    }),
    writes: false,
    run: async ({ query }) => {
      const words = normalize(query).split(/\s+/).filter(Boolean);
      const profiles = await listProfiles();
      const results: { id: string; title: string; url: string }[] = [];
      for (const p of profiles) {
        if (results.length >= 20) break;
        const feed = await getProfileFeed(p.id);
        if (!feed) continue;
        for (const item of feed.items) {
          if (item.kind !== "planned") continue;
          const haystack = normalize(
            `@${p.igUsername} ${p.displayName ?? ""} ${status(item.status)} ${item.caption ?? ""}`,
          );
          if (words.length && !words.every((w) => haystack.includes(w))) continue;
          const snippet = (item.caption ?? "").replace(/\s+/g, " ").slice(0, 60);
          results.push({
            id: item.id,
            title: `@${p.igUsername} · ${status(item.status)}${snippet ? ` · ${snippet}` : ""}`,
            url: postUrl(p.id, item.id),
          });
          if (results.length >= 20) break;
        }
      }
      return { results };
    },
  }),
  tool({
    name: "fetch",
    title: "Abrir publicação",
    description:
      "Texto completo de uma publicação encontrada por search: perfil, tipo, status, legenda, hashtags, notas e último comentário do cliente.",
    input: z.object({ id: z.string().uuid().describe("id devolvido por search.") }),
    writes: false,
    run: async ({ id }) => {
      const post = await getPost(id);
      if (!post) throw new ToolError("Publicação não encontrada.");
      const tipo = post.kind === "video" ? "vídeo" : post.media.length > 1 ? "carrossel" : "foto";
      const lines = [
        `Perfil: @${post.profile.igUsername}`,
        `Tipo: ${tipo} (${post.media.length} mídia${post.media.length === 1 ? "" : "s"})`,
        `Status: ${status(post.status)}`,
        post.scheduledFor ? `Agendada para: ${post.scheduledFor.toISOString()}` : null,
        "",
        "Legenda:",
        post.caption || "(sem legenda)",
        post.hashtags.length ? `\nHashtags: ${post.hashtags.map((h) => `#${h}`).join(" ")}` : null,
        post.notes ? `\nNotas internas: ${post.notes}` : null,
        post.lastClientComment ? `\nÚltimo comentário do cliente: ${post.lastClientComment}` : null,
      ].filter((l): l is string => l !== null);
      return {
        id: post.id,
        title: `@${post.profile.igUsername} · ${tipo} · ${status(post.status)}`,
        text: lines.join("\n"),
        url: postUrl(post.profileId, post.id),
        metadata: { perfil: post.profile.igUsername, status: post.status, tipo },
      };
    },
  }),
  tool({
    name: "perfis_listar",
    title: "Listar perfis",
    description:
      "Lista os perfis do Instagram (clientes) do workspace, com a contagem de publicações por status. Comece por aqui para descobrir o perfil_id.",
    input: z.object({}),
    writes: false,
    run: async () => {
      const list = await listProfiles();
      return list.map((p) => ({
        perfil_id: p.id,
        usuario: `@${p.igUsername}`,
        nome: p.displayName,
        publicacoes_por_status: Object.fromEntries(
          Object.entries(p.counts)
            .filter(([, n]) => n > 0)
            .map(([s, n]) => [status(s), n]),
        ),
      }));
    },
  }),
  tool({
    name: "feed_ver",
    title: "Ver feed planejado",
    description:
      "Mostra a grade planejada de um perfil na ordem do feed (a primeira aparece no topo): tipo, status, legenda e número de mídias. Traz também as últimas publicações já no ar, úteis para seguir o tom do perfil.",
    input: z.object({
      perfil_id: uuid("do perfil"),
      publicadas: z
        .number()
        .int()
        .min(0)
        .max(30)
        .default(9)
        .describe("Quantas publicações já no ar incluir (padrão 9)."),
    }),
    writes: false,
    run: async ({ perfil_id, publicadas }) => {
      const feed = await getProfileFeed(perfil_id);
      if (!feed) throw new ToolError("Perfil não encontrado.");
      const planned = feed.items.flatMap((i) => (i.kind === "planned" ? [i] : []));
      const imported = feed.items.flatMap((i) => (i.kind === "imported" && !i.isHidden ? [i] : []));
      return {
        perfil: {
          usuario: `@${feed.profile.igUsername}`,
          nome: feed.profile.displayName,
          bio: feed.profile.biography,
          seguidores: feed.profile.followersCount,
        },
        planejadas: planned.map((p, idx) => ({
          ordem: idx + 1,
          publicacao_id: p.id,
          tipo: p.postKind === "video" ? "vídeo" : p.mediaCount > 1 ? "carrossel" : "foto",
          midias: p.mediaCount,
          status: status(p.status),
          legenda: p.caption,
          agendada_para: p.scheduledFor,
        })),
        ja_publicadas: imported.slice(0, publicadas).map((p) => ({
          tipo: p.mediaType,
          legenda: p.caption,
          publicada_em: p.publishedAt,
          link: p.permalink,
        })),
      };
    },
  }),
  tool({
    name: "publicacao_ver",
    title: "Ver publicação",
    description:
      "Detalhes de uma publicação: legenda, hashtags, notas internas, status, último comentário do cliente e a lista de mídias (fotos e vídeos, com links temporários).",
    input: z.object({ publicacao_id: uuid("da publicação") }),
    writes: false,
    run: async ({ publicacao_id }) => {
      const post = await getPost(publicacao_id);
      if (!post) throw new ToolError("Publicação não encontrada.");
      return {
        publicacao_id: post.id,
        perfil: `@${post.profile.igUsername}`,
        tipo: post.kind === "video" ? "vídeo" : post.media.length > 1 ? "carrossel" : "foto",
        status: status(post.status),
        legenda: post.caption,
        hashtags: post.hashtags.map((h) => `#${h}`),
        notas_internas: post.notes,
        agendada_para: post.scheduledFor,
        ultimo_comentario_do_cliente: post.lastClientComment,
        midias: post.media.map((m, i) => ({
          lamina: i + 1,
          tipo: m.kind === "video" ? "vídeo" : "foto",
          duracao_s: m.durationMs ? Math.round(m.durationMs / 100) / 10 : undefined,
          largura: m.width,
          altura: m.height,
          previa: m.kind === "video" ? m.posterUrl : m.previewUrl,
          original: m.originalUrl,
        })),
      };
    },
  }),
  tool({
    name: "aprovacoes_listar",
    title: "Listar aprovações",
    description:
      "Pedidos de aprovação (de um perfil ou de todos), com o retorno do cliente em cada publicação: aprovada, ajustes solicitados (com o comentário) ou pendente.",
    input: z.object({
      perfil_id: uuid("do perfil (opcional; sem ele, todos os perfis)").optional(),
      somente_abertos: z
        .boolean()
        .default(true)
        .describe("Só pedidos ainda abertos ou parcialmente decididos (padrão true)."),
    }),
    writes: false,
    run: async ({ perfil_id, somente_abertos }) => {
      const list = await listApprovalRequests(perfil_id);
      return list
        .filter((r) => !somente_abertos || r.status === "open" || r.status === "partially_decided")
        .slice(0, 30)
        .map((r) => ({
          pedido_id: r.id,
          perfil: `@${r.profile.igUsername}`,
          titulo: r.title,
          criado_em: r.createdAt,
          situacao: r.status,
          contagem: {
            aprovadas: r.counts.approved,
            ajustes: r.counts.changes,
            pendentes: r.counts.pending,
          },
          itens: r.items.map((it) => ({
            publicacao_id: it.postId,
            status: status(it.status),
            legenda: it.caption,
            decisao: it.decision
              ? {
                  resultado:
                    it.decision.decision === "approved" ? "aprovada" : "ajustes solicitados",
                  comentario: it.decision.comment,
                  quem: it.decision.approverName ?? it.decidedViaLink,
                  quando: it.decision.decidedAt,
                }
              : null,
          })),
        }));
    },
  }),
  tool({
    name: "agendadas_listar",
    title: "Listar agendamentos",
    description: "Publicações agendadas, publicadas e com falha de um perfil.",
    input: z.object({ perfil_id: uuid("do perfil") }),
    writes: false,
    run: async ({ perfil_id }) => listPublications(perfil_id),
  }),
  tool({
    name: "publicacao_editar_texto",
    title: "Editar legenda, hashtags e notas",
    description:
      "Altera a legenda, as hashtags e/ou as notas internas de uma publicação. Atenção: mudar legenda ou hashtags de uma publicação aprovada a devolve para rascunho (precisa de nova aprovação) e cancela um agendamento. Notas internas não mudam o status. Mostre o texto ao usuário e confirme antes de gravar.",
    input: z.object({
      publicacao_id: uuid("da publicação"),
      legenda: z
        .string()
        .max(2200)
        .optional()
        .describe("Nova legenda completa (até 2.200 caracteres)."),
      hashtags: z
        .array(z.string())
        .max(30)
        .optional()
        .describe("Lista completa de hashtags, com ou sem #. Substitui a atual."),
      notas: z.string().max(2000).optional().describe("Notas internas (o cliente não vê)."),
    }),
    writes: true,
    run: async ({ publicacao_id, legenda, hashtags, notas }) => {
      if (legenda === undefined && hashtags === undefined && notas === undefined) {
        throw new ToolError("Informe ao menos legenda, hashtags ou notas.");
      }
      const res = await updatePost({
        postId: publicacao_id,
        caption: legenda,
        hashtags,
        notes: notas,
      });
      if (!res.ok) throw new ToolError(res.message);
      return { ok: true, mensagem: "Publicação atualizada." };
    },
  }),
  tool({
    name: "aprovacao_criar_link",
    title: "Criar link de aprovação",
    description:
      "Envia publicações (rascunho ou com ajustes solicitados) para aprovação e devolve os links para o cliente. Não manda mensagem a ninguém: quem compartilha o link é o usuário. Gera um link por pessoa em destinatarios, ou um link aberto se a lista vier vazia. Confirme com o usuário antes de chamar.",
    input: z.object({
      perfil_id: uuid("do perfil"),
      publicacao_ids: z.array(z.string().uuid()).min(1).max(50).describe("Publicações a aprovar."),
      destinatarios: z
        .array(z.string().trim().min(1).max(80))
        .max(5)
        .default([])
        .describe("Nomes de quem vai aprovar (um link para cada). Vazio = um link aberto."),
      titulo: z.string().trim().max(120).optional(),
      mensagem: z.string().trim().max(1000).optional().describe("Recado que o cliente vê no link."),
    }),
    writes: true,
    run: async ({ perfil_id, publicacao_ids, destinatarios, titulo, mensagem }) => {
      const res = await createApprovalRequest({
        profileId: perfil_id,
        postIds: publicacao_ids,
        title: titulo,
        message: mensagem,
        mode: destinatarios.length ? "personal" : "shared",
        recipients: destinatarios.map((name) => ({ name })),
      });
      if (!res.ok) throw new ToolError(res.message);
      return res.data;
    },
  }),
];

export function findTool(name: string): McpTool | undefined {
  return TOOLS.find((t) => t.name === name);
}
