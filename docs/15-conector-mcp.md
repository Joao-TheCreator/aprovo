# 15 · Conector MCP ("Conectar IA")

Permite ligar o Claude, o ChatGPT ou outro cliente MCP ao Aprovo. Aba **Conectar IA** (`/conectar-ia`).

## Como funciona

- **Endpoint:** `POST /api/mcp` (Streamable HTTP, sem estado, respostas JSON; `GET` devolve 405).
- **Autenticação:** chave pessoal gerada na aba, enviada como `Authorization: Bearer <chave>` ou
  como último segmento da URL (`/api/mcp/<chave>`), para clientes que só aceitam URL (conector
  personalizado do claude.ai). Guardamos só o SHA-256 (`api_tokens.token_hash`), como nos links
  de aprovação. A chave aparece uma vez; revogar corta o acesso na hora.
- **Escopo:** a chave age como o usuário que a criou (`lib/auth/actor.ts` + `requireUser()`), então
  toda ferramenta passa pelas mesmas checagens de workspace das telas. Se a pessoa sai do
  workspace ou ele é excluído, a chave para de funcionar.
- **Limite:** 120 chamadas/minuto por chave (por instância), corpo até 256 KB, 10 chaves ativas
  por pessoa.

## ChatGPT

Modo desenvolvedor ligado (Configurações › Apps e conectores › Avançado), criar app com a URL
`/api/mcp/<chave>` e autenticação "Sem autenticação". `search` e `fetch` seguem o formato que o
ChatGPT exige para Deep Research e conhecimento da empresa; no modo desenvolvedor todas as
ferramentas ficam disponíveis.

## Ferramentas

| Ferramenta | Tipo | O que faz |
|---|---|---|
| `search` | leitura | Busca publicações por legenda, @ ou status (formato do ChatGPT) |
| `fetch` | leitura | Texto completo de uma publicação achada por `search` |
| `perfis_listar` | leitura | Perfis do workspace e contagem por status |
| `feed_ver` | leitura | Grade planejada em ordem + últimas publicações no ar (tom do perfil) |
| `publicacao_ver` | leitura | Legenda, hashtags, notas, mídias, último comentário do cliente |
| `aprovacoes_listar` | leitura | Pedidos de aprovação com decisão e comentário por item |
| `agendadas_listar` | leitura | Agendadas, publicadas e com falha |
| `publicacao_editar_texto` | escrita | Legenda, hashtags e notas (mesmas regras do editor) |
| `aprovacao_criar_link` | escrita | Envia para aprovação e devolve os links (não envia mensagem) |

Fora de propósito por enquanto: publicar no Instagram, excluir, reordenar a grade e subir mídia
pela IA.

## Ideias para a próxima etapa

- OAuth 2.1 no lugar da chave na URL (fluxo recomendado pelo claude.ai para conectores).
- `feed_reordenar`, `publicacao_criar` a partir de mídias já enviadas, `aprovacao_reabrir`.
- Resumo semanal: o que o cliente aprovou, pediu de ajuste e o que está parado há dias.
