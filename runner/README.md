# dulihub-conversas

O serviço que responde a aba **Conversas** do processo. Roda nesta VPS, fora do
app (não entra no `tsc`, no lint nem na montagem do Next), com `bun`.

Ele entra no Supabase como o usuário-robô (só pela RLS, sem chave mestra), pega
as mensagens pendentes e responde com o Claude pelo Agent SDK, usando o login
do plano que já está na máquina. O Claude lê a pasta do cliente no espelho do
OneDrive e só escreve em `_Claude`. O plano inteiro, com as decisões, está em
`docs/superpowers/plans/2026-12-15-conversas-com-o-claude.md`; o que o SDK faz
de verdade está provado em `PROVAS.md`.

## Peças

| Arquivo | O que faz |
|---|---|
| `src/config.ts` | Lê o ambiente; não sobe com chave de API ou outro provedor no ambiente |
| `src/pasta.ts` | Valida o nome da pasta (a regra do banco) e acha o cliente nas quatro pastas de status |
| `src/cerca.ts` | O que cada ferramenta do Claude pode tocar, decidido pelo `realpath` |
| `src/texto.ts` | Junta o texto da resposta enquanto ele chega |
| `src/instrucoes.ts` | O que vai ao fim do prompt de sistema |

## Rodar os testes

```sh
cd runner
bun install --frozen-lockfile
bun x tsc --noEmit
bun test
```

Os testes não falam com o Claude, com o Supabase nem com a rede: a cerca é
testada com pastas e atalhos de verdade num diretório temporário e com um DNS
falso.
