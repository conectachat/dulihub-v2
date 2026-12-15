# Conversas com o Claude dentro do processo — Plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans. Passos com checkbox (`- [ ]`). TDD: teste vermelho visto antes do código.

**Objetivo:** uma aba **Conversas** no processo, só para o Renato, onde ele conversa com o Claude Code. O Claude roda na VPS, lê a pasta do cliente vinda do OneDrive e cria arquivos só em `_Claude`, cada `.md` com um `.docx` ao lado.

**Arquitetura:** a tela grava a mensagem no Supabase (RLS como única porta). Um serviço novo, `claude-duli` (`runner/`, bun, container próprio no Easypanel), entra no banco como um usuário-robô sem organização. Ele pega as mensagens pendentes, traz a pasta do cliente com `rclone`, roda `claude -p` em stream-json e grava a resposta aos poucos. Depois converte os `.md` com `pandoc` e sobe só a `_Claude`. Enquanto há resposta em andamento, a tela relê a conversa a cada ~1 s.

**Tech stack:** Next.js 16 (Server Components e Server Actions), Supabase (Postgres, RLS, PostgREST), bun, vitest e @testing-library no app; no serviço, `bun test`, Claude Code CLI, rclone e pandoc.

**Spec:** `docs/superpowers/specs/2026-12-15-conversas-com-o-claude-design.md`. Ler antes de começar: as decisões do Renato, as antimetas e as tabelas de "O que o Renato vê" estão lá e não se repetem aqui.

## Decisões deste plano

| # | Decisão | Por quê |
|---|---|---|
| D1 | Migrations **`0079_conversas`** e **`0080_fixture_robo_de_teste`**. Conferir o número livre com `ls supabase/migrations` antes de criar cada uma | Um arquivo por aplicação (`supabase/migrations/README.md`) |
| D2 | Conta de teste nova, **`teste-robo@duliconsulting.com`**, senha em `RLS_SENHA_ROBO`, **sem associação a organização**. A 0080 cria a autorização `teste-parceiro → teste-robo`, idempotente e por e-mail, como a 0015 | O robô de produção também não tem organização. O teste prova o mesmo desenho |
| D3 | Quem prova "outro da gestão não vê" é a `teste-executora`: `admin` da Executora de Teste, `staff` da Parceiro de Teste e sem robô. Nenhuma fixture tem duas pessoas da gestão na mesma organização, e a policy de leitura não consulta papel nenhum (só `user_id = auth.uid()` ou o robô), então ser da gestão não abre nada | Não mexer nos papéis das contas atuais: o `espelho.test.ts` depende deles |
| D4 | Coluna a mais em `conversation_messages`: **`stage text null check (stage in ('fetching','answering'))`**, preenchida só pelo robô na resposta | A tela precisa distinguir "Trazendo a pasta do cliente…" de "Respondendo" (a spec deixa os nomes de coluna ao construtor) |
| D5 | O robô só muda as colunas permitidas por **gatilho `before update`**, e não por `grant` por coluna. O gatilho recusa com "O robô só altera o andamento da conversa." | Um gatilho cobre as duas tabelas e a regra "dono não edita mensagem" sem mexer nos privilégios do `authenticated` |
| D6 | Mensagem nova atualiza `conversations.updated_at` por gatilho `security definer` (`private.tocar_conversa`). A lista ordena por `updated_at desc` | O dono não tem policy de `update` em `conversations` |
| D7 | `client_folder` validado no banco: `check (client_folder ~ '^[^/\\]+$' and client_folder not in ('.', '..') and length(client_folder) <= 200)`, e de novo no serviço antes de montar qualquer caminho | O nome vira caminho em `/data/clientes/<pasta>`: sem a trava, `..` sairia da pasta |
| D8 | Na tela, **enviar fica desabilitado** enquanto a conversa tem mensagem `pending` ou `running`. O banco não recusa: com duas pendentes, o robô responde em ordem, com `--resume` | Evita resposta fora de ordem na tela sem regra a mais no banco |
| D9 | `runner/` fica fora do app: `exclude` no `tsconfig.json` da raiz, `globalIgnores` no `eslint.config.mjs` e linha no `.dockerignore`. Ele tem `package.json`, `tsconfig.json` e testes (`bun test`) próprios, e um passo próprio no CI | O app e o serviço não podem quebrar a montagem um do outro |
| D10 | `runner/Dockerfile` usa como contexto a **raiz do repositório**, com `runner/Dockerfile.dockerignore` deixando passar só `runner/` e `src/lib/supabase/database.types.ts` | O serviço usa os tipos gerados sem copiá-los à mão (regra do AGENTS.md) |
| D11 | Texto aos poucos: `claude -p --output-format stream-json --verbose --include-partial-messages`. Soma os `text_delta` de `stream_event`; o texto final vem de `result.result`, que substitui o acumulado | O parser fica ao construtor na spec; isto fixa o formato antes da T5 |
| D12 | Estado do serviço fora do banco: `/data/estado/<pasta>.subida-pendente` (marca de subida falhada). O último uso de cada pasta, para a limpeza, vem do banco: a mensagem mais recente das conversas com aquele `client_folder` | Uma fonte da verdade só. A marca fica fora da pasta do cliente para o `rclone sync` não apagá-la |

## Restrições globais

- `bun`, nunca `npm`; nunca ler `.env.local`; nunca `--no-verify`. Commit sem perguntar; **o push é do Renato**.
- Migration aplicada pelo conector do Supabase (`apply_migration`) no projeto `xigmtofpmfqeehhcdasf`, com o arquivo e `src/lib/supabase/database.types.ts` regenerado **no mesmo commit**.
- Toda tabela nova com RLS ligada e policy na mesma migration. O teste de RLS vem **vermelho antes**. Teste grava só nas organizações de teste e apaga o que criou em `finally`.
- Nenhuma chave mestra (service role) no serviço. Ele entra com e-mail e senha do robô e a chave publishable.
- Se `ANTHROPIC_API_KEY` existir no ambiente, o serviço **não inicia** e escreve: "ANTHROPIC_API_KEY no ambiente: o serviço não inicia, para nunca cobrar pela API paga."
- Ferramentas do Claude: permitidas `Read`, `Glob`, `Grep`, `WebSearch`, `WebFetch`, `Skill`, `Write(./_Claude/**)`; proibidas `Bash`, `Edit`, `NotebookEdit`.
- Prazos fixos: sinal de vida a cada **30 s**; "desligado" sem sinal há mais de **90 s**; limite de **30 min** por resposta; limpeza diária às **04:30 UTC** das pastas sem mensagem há mais de **7 dias**; releitura da tela a cada **~1 s**; gravação do texto parcial a cada **~1 s**.
- Pastas de status no OneDrive, dentro de `Duli Consulting/Clientes/`: `1. Em Andamento`, `2. Finalizados`, `3. Suspenso`, `4. Aguardando`.
- Frases exatas:
  - "Claude ligado" · "Claude desligado — a mensagem fica guardada e será respondida quando ele voltar."
  - "Na fila…" · "Trazendo a pasta do cliente…" · "Conversas precisam de internet." · "+ Nova conversa" · "Nome da pasta do cliente" · "Enviar"
  - Erros do serviço: "Pasta “‹nome›” não encontrada. Procurei em: ‹as quatro pastas, separadas por vírgula›." · "Pasta “‹nome›” encontrada em mais de um lugar: ‹lugares›. Deixe só uma." · "Resposta interrompida — envie de novo." · "A resposta passou de 30 minutos e foi encerrada." · "Não consegui subir a pasta _Claude para o OneDrive. Envie de novo para tentar outra vez." · aviso anexado: "Não consegui criar o Word de ‹arquivo›.md; o texto ficou salvo."
  - Banco: "O robô só altera o andamento da conversa." · "Mensagem enviada não se altera."
- Tela migrada? **Não**: a aba lê do servidor e grava por Server Action. É uma exceção ao offline registrada no fim (T8), como os anexos da parcela.
- `bun run verify` antes de cada commit; na T4 em diante, também `cd runner && bun test && bun x tsc --noEmit`.

## Foco da revisão

1. **Nome de pasta perigoso** (`..`, `a/b`, `Fulano\..`, só espaços): o banco recusa na criação e o serviço recusa de novo antes de montar o caminho. Testes na T1 (RLS) e na T5 (`caminhoLocal`).
2. **Subida da `_Claude` falha e o Renato manda outra mensagem do mesmo cliente:** o serviço sobe a `_Claude` pendente **antes** do `rclone sync`, que de outro modo apagaria o que não subiu. Teste na T6.
3. **Serviço reinicia no meio de uma resposta:** ao subir, toda mensagem `running` vira `error` com "Resposta interrompida — envie de novo." e o texto parcial fica. Teste na T6.
4. **Conversa retomada depois da limpeza dos 7 dias:** a pasta volta para o mesmo `/data/clientes/<pasta>`, o `--resume` usa o `claude_session_id` guardado e o fio continua. Teste na T6 (argumentos e caminho iguais) e prova manual na T7.
5. **Celular sem rede, ou o Claude desligado na hora de enviar:** sem rede, enviar fica desabilitado com "Conversas precisam de internet."; com o Claude desligado, o envio continua e a mensagem fica `pending`. Teste na T3.

---

### Task 0: Prova do Claude Code (antes de qualquer código)

Fecha os itens de "A confirmar na construção" que dependem só do CLI. É prova, não código de produção.

**Files:**
- Create: `runner/PROVAS.md`

**Interfaces:**
- **Produz:** a linha de comando confirmada, que a T5 transforma em `argumentosDoClaude`; e a lista de eventos do stream-json que a T5 transforma em parser.

- [ ] Numa pasta temporária com `a.txt` e `_Claude/`, rodar `claude -p "crie _Claude/x.md e altere a.txt" --output-format stream-json --verbose --include-partial-messages --allowedTools Read Glob Grep Write(./_Claude/**) --disallowedTools Bash Edit NotebookEdit`. Esperado: `_Claude/x.md` existe e `a.txt` não mudou. Se `a.txt` mudar, registrar e seguir pelo plano B da spec: gancho `PreToolUse` que recusa `Write` fora de `_Claude/`, configurado em `runner/claude-settings.json`.
- [ ] Na mesma pasta, `--resume <session_id da primeira>` com "o que você criou?". Esperado: lembra. Depois mover a pasta para outro caminho e repetir. Esperado: não acha a sessão (confirma que o caminho precisa ser fixo, D12 e Foco 4).
- [ ] Anotar em `runner/PROVAS.md`: os comandos, a versão do CLI e um exemplo real de cada evento (`system/init`, `stream_event` com `text_delta`, `assistant`, `result`, inclusive `result` com `is_error`).
- [ ] Commit: `docs(conversas): provas do Claude Code para o serviço`.

### Task 1: Banco — tabelas, policies e o robô (0079, 0080)

Spec: "As peças §1" e a tabela de teste RLS.

**Pré-requisito do Renato (antes do vermelho):** criar `teste-robo@duliconsulting.com` em Authentication → Users com Auto Confirm, pôr `RLS_SENHA_ROBO` no `.env.local` e nos segredos do GitHub.

**Files:**
- Create: `supabase/migrations/0079_conversas.sql`, `supabase/migrations/0080_fixture_robo_de_teste.sql`, `tests/rls/conversas.test.ts`
- Modify: `tests/contas.ts` (papel `robo`), `tests/rls/README.md` (sexta conta), `.github/workflows/ci.yml` (`RLS_SENHA_ROBO`), `src/lib/supabase/database.types.ts` (regenerado)

**Interfaces:**
- **Produz:**
  - `conversations` (`id uuid pk`, `organization_id uuid not null`, `project_id uuid not null`, `user_id uuid not null default auth.uid() references profiles(id) on delete cascade`, `title text not null check (length(trim(title)) > 0)`, `client_folder text not null` (check da D7), `claude_session_id text null`, `created_at`, `updated_at`), com `unique (id, organization_id)` e FK `(project_id, organization_id) → projects (id, organization_id) on delete cascade`.
  - `conversation_messages` (`id`, `conversation_id uuid not null`, `organization_id uuid not null`, `role text check in ('user','assistant')`, `text text not null default ''`, `status text not null check in ('pending','running','done','error')`, `stage` da D4, `error text null`, `created_at`, `updated_at`), com FK `(conversation_id, organization_id) → conversations (id, organization_id) on delete cascade` e índices `(conversation_id, created_at)` e `(status, created_at)`.
  - `claude_runner_grants` (`owner_id uuid references auth.users on delete cascade`, `runner_user_id uuid references auth.users on delete cascade`, pk dos dois); `claude_runner_status` (`runner_user_id uuid pk references auth.users on delete cascade`, `last_seen_at timestamptz not null`, `version text`).
  - Funções `security definer` em `private`, com `search_path` fixo: `private.robo_de(p_owner uuid) returns boolean` (há grant `owner_id = p_owner and runner_user_id = auth.uid()`); `private.tem_robo() returns boolean` (há grant com `owner_id = auth.uid()`); `private.da_gestao_de(p_org uuid) returns boolean` (`organization_members` com `role in ('owner','admin')` para `auth.uid()`).
  - Policies: `conversations` select `user_id = auth.uid() or private.robo_de(user_id)`; insert `user_id = auth.uid() and private.tem_robo() and private.da_gestao_de(organization_id)`; update `private.robo_de(user_id)`; sem delete. `conversation_messages` select pela conversa visível; insert do dono só com `role = 'user' and status = 'pending'` em conversa dele; insert do robô só com `role = 'assistant'`; update só do robô; sem delete. `claude_runner_grants` só select (dono ou robô), sem escrita pela API. `claude_runner_status` insert e update com `runner_user_id = auth.uid()` e grant existente; select do robô ou do dono dele.
  - Gatilhos: `private.guarda_do_robo()` `before update` nas duas tabelas (D5). Em `conversations`, o robô só muda `claude_session_id` e `updated_at`. Em `conversation_messages`: `role`, `conversation_id` e `organization_id` nunca mudam; em mensagem `user` só mudam `status` e `error`. Fora disso, recusa com as frases da D5 e de "Banco". `private.tocar_conversa()` `after insert` em mensagens (D6). `private.set_updated_at` nas duas.
- **0080:** insere o grant `teste-parceiro → teste-robo` buscando os ids por e-mail em `auth.users`, com `on conflict do nothing`.

- [ ] **Vermelho**, `tests/rls/conversas.test.ts`. Criar como `parceiro` um processo numa `pessoaDescartavel` e apagar a pessoa em `finally`; precisa de tipo de visto e status da fixture, como em `processos.test.ts`:
  - `parceiro` cria conversa (`client_folder: "Fulano de Tal"`) e mensagem `user`/`pending`, e lê as duas;
  - `parceiro` **não** cria mensagem `assistant`, não muda o `text` da própria mensagem ("Mensagem enviada não se altera.") e não apaga a conversa;
  - `client_folder` `".."`, `"a/b"` e `"a\\b"` são recusados;
  - `executora` não vê a conversa e não cria conversa num processo da Executora de Teste (sem robô); `staff` e `colaborador` não veem;
  - `robo` vê a conversa e a mensagem, cria a `assistant` com `stage: 'fetching'`, atualiza `text`, `status`, `stage` e `claude_session_id`, e grava e relê o próprio `claude_runner_status`;
  - `robo` **não** muda `client_folder`, `user_id` nem `organization_id` da conversa, nem o `text` da mensagem `user`;
  - `robo` lê lista vazia em `people`, `projects`, `installments` e `organization_members`;
  - `parceiro` lê o `claude_runner_status` do robô dele; `colaborador` não;
  - mensagem nova muda o `updated_at` da conversa.
- [ ] `bun x vitest run tests/rls/conversas.test.ts --no-file-parallelism`. Esperado: falha (`conversations` não existe).
- [ ] **Código:** a 0079, com comentário no topo: robô sem organização; grants sem `organization_id` (exceção como `profiles`); `client_folder` na conversa para o robô nunca ler `projects`; gatilho no lugar de grant por coluna. Depois a 0080.
- [ ] Aplicar as duas pelo conector e regenerar os tipos.
- [ ] Rodar de novo. Esperado: verde. `bun run verify` verde.
- [ ] Rodar `get_advisors` (security). Esperado: nenhum aviso novo além dos três `definer` de `anon` conhecidos; as funções novas não são executáveis por `anon` (`revoke execute ... from public, anon`).
- [ ] Commit: `feat(conversas): tabelas, policies e o robô (0079, 0080)`.

### Task 2: Regras puras e validação da aba

**Files:**
- Create: `src/features/conversas/regras.ts`, `src/features/conversas/regras.test.ts`, `src/features/conversas/schema.ts`, `src/features/conversas/schema.test.ts`

**Interfaces:**
- **Produz:**
  - `claudeLigado(ultimoSinal: string | null, agora: Date): boolean`: verdadeiro se o sinal tem 90 s ou menos.
  - `tituloDaConversa(mensagem: string): string`: espaços colapsados, primeiros 60 caracteres e "…" quando cortou.
  - `type Mensagem = Pick<Tables<"conversation_messages">, "id" | "role" | "text" | "status" | "stage" | "error" | "created_at">`
  - `andamento(mensagens: Mensagem[]): "livre" | "na-fila" | "trazendo-pasta" | "respondendo"`
  - `respondendo(mensagens: Mensagem[]): boolean`: alguma `pending` ou `running`. Liga a releitura e desabilita o envio (D8).
  - `esquemaNovaConversa` (zod: `projetoId` uuid; `pasta` com a regra da D7 e "Informe o nome da pasta do cliente." / "O nome da pasta não pode ter barra nem ser “.” ou “..”."; `mensagem` de 1 a 20 000 caracteres) e `esquemaMensagem` (`conversaId` uuid, `mensagem`).

- [ ] **Vermelho:** `claudeLigado` com sinal de 89 s → `true`, 91 s → `false`, `null` → `false`; `tituloDaConversa("  quais   evidências\ntemos? ")` → `"quais evidências temos?"`, e um texto de 80 letras → 60 letras + "…"; `andamento` com `user/pending` → `"na-fila"`, com `assistant/running/fetching` → `"trazendo-pasta"`, com `assistant/running/answering` → `"respondendo"` e com tudo `done`/`error` → `"livre"`; o esquema recusa `".."`, `"a/b"`, `"   "` e mensagem vazia, e aceita `"Fulano de Tal"`, com o nome aparado.
- [ ] `bun x vitest run src/features/conversas/`. Esperado: falha (módulo não existe).
- [ ] Implementar. `bun x vitest run src/features/conversas/`. Esperado: verde.
- [ ] Commit: `feat(conversas): regras e validação da aba`.

### Task 3: Aba Conversas na tela do processo

**Files:**
- Create: `src/features/conversas/queries.ts`, `src/features/conversas/actions.ts`, `src/features/conversas/components/aba-conversas.tsx`, `src/features/conversas/components/conversa-aberta.tsx`, `src/features/conversas/components/nova-conversa.tsx`, `src/features/conversas/components/aba-conversas.test.tsx`
- Modify: `src/app/(app)/projetos/[id]/page.tsx`

**Interfaces:**
- **Consome:** T2 inteira; `ehDaGestao`/`daGestaoDe` (`@/lib/organizacao`); `ActionState`, `gravou`, `falhou` (`@/lib/action-state`); `FormDialog`; `EmptyState`; `AbasNaUrl`.
- **Produz:**
  - `queries.ts`: `robôDoUsuario(): Promise<{ temRobo: boolean; ultimoSinal: string | null; error: string | null }>` (lê `claude_runner_grants` e `claude_runner_status`); `conversasDoProcesso(projetoId: string)` → lista com `id, title, client_folder, updated_at`, ordenada por `updated_at desc`; `mensagensDaConversa(conversaId: string)` → `Mensagem[]` em ordem de `created_at`.
  - `actions.ts`: `criarConversa(_: ActionState, form: FormData): Promise<ActionState & { conversaId?: string }>`. Lê o processo pelo servidor e usa o `organization_id` **dele**; o título vem de `tituloDaConversa`; insere a conversa e a primeira mensagem. `enviarMensagem(_: ActionState, form: FormData): Promise<ActionState>`. As duas usam `getUser()`.
  - A aba aparece em `page.tsx` como `{ valor: "conversas", rotulo: "Conversas" }` só se `daGestao && temRobo`. A pasta sugerida na nova conversa é o `client_folder` da conversa mais recente do processo.
  - A releitura no navegador (`@/lib/supabase/client`) relê `mensagensDaConversa` e `claude_runner_status` a cada 1 s enquanto `respondendo(...)`, e para quando acaba. Comentário: `shortcut: releitura a cada 1 s, trocar pelo canal em tempo real das Observações se pesar`. Sem `setState` em efeito de montagem: o intervalo vive num `useEffect` que só agenda e limpa.
  - Layout da spec: duas colunas no desktop; uma no celular (a lista e, ao tocar, a conversa, com "voltar"). Raios e cores pelo AGENTS.md.

- [ ] **Vermelho**, `aba-conversas.test.tsx` (jsdom, sem rede; dados por props e ações falsas):
  - sinal de 2 min atrás mostra "Claude desligado — a mensagem fica guardada e será respondida quando ele voltar." e o botão "Enviar" continua habilitado;
  - última mensagem `user/pending` mostra "Na fila…" e "Enviar" desabilitado; `assistant/running/fetching` mostra "Trazendo a pasta do cliente…";
  - mensagem `error` mostra o texto do `error` dentro da própria mensagem;
  - com `navigator.onLine = false`, "Enviar" fica desabilitado e aparece "Conversas precisam de internet.";
  - "+ Nova conversa" abre o diálogo com "Nome da pasta do cliente" já preenchido com a pasta sugerida;
  - sem conversas, aparece o `EmptyState`.
- [ ] `bun x vitest run src/features/conversas/`. Esperado: falha.
- [ ] Implementar queries, actions, componentes e a aba na página.
- [ ] `bun run verify` verde; `bun run build` verde.
- [ ] Fumaça: `bun run dev` e `bun run test:fumaca`. Esperado: `/projetos/<id>` continua `200` para a `teste-colaborador` (sem a aba).
- [ ] Commit: `feat(conversas): aba Conversas no processo`.

### Task 4: Esqueleto do serviço fora da montagem do app

**Files:**
- Create: `runner/package.json` (dependência única `@supabase/supabase-js`, a mesma versão da raiz; script `test: bun test`), `runner/tsconfig.json` (`types: ["bun"]`, com `paths` para `../src/lib/supabase/database.types.ts`), `runner/Dockerfile`, `runner/Dockerfile.dockerignore`, `runner/claude-settings.json` (`cleanupPeriodDays: 3650` e, se a T0 pediu, o gancho), `runner/README.md` (o que é, variáveis, volumes e como publicar à mão), `runner/src/config.ts`, `runner/src/config.test.ts`
- Modify: `tsconfig.json` (`exclude` + `"runner"`), `eslint.config.mjs` (`"runner/**"` em `globalIgnores`), `.dockerignore` (`runner`), `.github/workflows/ci.yml` (passo "Serviço claude-duli": `cd runner && bun install --frozen-lockfile && bun x tsc --noEmit && bun test`)

**Interfaces:**
- **Produz:** `lerConfig(env: Record<string, string | undefined>): Config`, com `Config = { supabaseUrl, supabaseKey, roboEmail, roboSenha, claudeToken, rcloneRemoto, raizOneDrive, dataDir, versao }`, vindo de `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ROBO_EMAIL`, `ROBO_SENHA`, `CLAUDE_CODE_OAUTH_TOKEN`, `RCLONE_REMOTO` (padrão `onedrive:`), `ONEDRIVE_RAIZ` (padrão `Duli Consulting/Clientes`), `DATA_DIR` (padrão `/data`) e `VERSAO`. Lança a frase da trava se `ANTHROPIC_API_KEY` existir, e "Falta ‹NOME›." para cada obrigatória.
- **Dockerfile:** `oven/bun` com `rclone`, `pandoc` e o Claude Code pelo instalador nativo (`curl -fsSL https://claude.ai/install.sh | bash`); copia `runner/` e `src/lib/supabase/database.types.ts`; `claude-settings.json` vai para `~/.claude/settings.json` na partida, sem sobrescrever o volume; `CMD ["bun", "src/main.ts"]`.

- [ ] **Vermelho**, `config.test.ts`: com `ANTHROPIC_API_KEY: "x"` lança a frase exata; sem `ROBO_SENHA` lança "Falta ROBO_SENHA."; completo devolve os padrões de `RCLONE_REMOTO`, `ONEDRIVE_RAIZ` e `DATA_DIR`.
- [ ] `cd runner && bun install && bun test`. Esperado: falha.
- [ ] Implementar. `bun test` verde; `bun x tsc --noEmit` verde (no `runner/`).
- [ ] Na raiz, `bun run verify` verde. O `contexto-do-docker.test.ts` continua verde: nada do app importa `runner/`.
- [ ] `docker build -f runner/Dockerfile .` na raiz. Esperado: monta, e `docker run --rm <img> claude --version`, `rclone version` e `pandoc --version` respondem.
- [ ] Commit: `feat(conversas): esqueleto do serviço claude-duli`.

### Task 5: Peças puras do serviço

**Files:**
- Create: `runner/src/pasta.ts`, `runner/src/argumentos.ts`, `runner/src/stream.ts`, `runner/src/limpeza.ts`, `runner/src/word.ts`, cada um com o seu `.test.ts`

**Interfaces:**
- **Consome:** `runner/PROVAS.md` (T0).
- **Produz:**
  - `PASTAS_DE_STATUS = ["1. Em Andamento", "2. Finalizados", "3. Suspenso", "4. Aguardando"] as const`
  - `acharPasta(nome: string, listagens: Record<(typeof PASTAS_DE_STATUS)[number], string[]>): { ok: true; remoto: string } | { ok: false; erro: string }`. Compara o nome exato, devolve `"<status>/<nome>"` e usa as frases de erro de "Restrições globais".
  - `caminhoLocal(dataDir: string, nome: string): string`. Lança com nome inválido (regra da D7), devolve `"<dataDir>/clientes/<nome>"` e garante que o resultado normalizado está dentro de `<dataDir>/clientes/`.
  - `INSTRUCOES_DA_DULI: string` (português; pasta de cliente da Duli; criar só em `_Claude/`; nunca alterar nem apagar originais) e `argumentosDoClaude(opcoes: { sessionId: string | null; mensagem: string }): string[]` (as flags da D11 e das "Restrições globais", `--append-system-prompt INSTRUCOES_DA_DULI` e `--resume` só com `sessionId`).
  - `novoLeitor(): { ler(linha: string): Evento[] }`, com `Evento = { tipo: "sessao"; id: string } | { tipo: "texto"; acumulado: string } | { tipo: "fim"; texto: string; erro: string | null }`. Linha que não é JSON é ignorada, sem lançar.
  - `pastasParaApagar(locais: string[], ultimoUso: Map<string, Date>, emAndamento: Set<string>, agora: Date): string[]`: mais de 7 dias, fora de `emAndamento`, e pasta sem uso conhecido entra.
  - `mdsParaConverter(antes: Map<string, number>, depois: Map<string, number>): string[]`: caminho → `mtimeMs`; `.md` novo ou com `mtime` maior.

- [ ] **Vermelho:** `acharPasta` com o nome em uma pasta → `ok` e `"1. Em Andamento/Fulano"`; em nenhuma → a frase com as quatro pastas; em duas → a frase com as duas; `"fulano"` não acha `"Fulano"`. `caminhoLocal` lança com `".."`, `"a/b"` e `"a\\b"`, e aceita `"José da Silva"`. `argumentosDoClaude` contém `Write(./_Claude/**)` e `Bash` depois de `--disallowedTools`, não tem `--resume` com `sessionId: null` e tem `--resume abc` com `"abc"`. `novoLeitor`, alimentado com as linhas reais do `PROVAS.md`, emite a sessão, o texto crescente e o `fim` com o texto do `result`; `result` com `is_error` emite `erro`. `pastasParaApagar` com uso de 8 dias → apaga, 6 dias → não, 8 dias em andamento → não. `mdsParaConverter` ignora `.docx` e `.md` sem mudança.
- [ ] `cd runner && bun test`. Esperado: falha.
- [ ] Implementar. `bun test` e `bun x tsc --noEmit` verdes.
- [ ] Commit: `feat(conversas): peças puras do serviço`.

### Task 6: O serviço respondendo — banco, rclone, Claude e o laço

**Files:**
- Create: `runner/src/banco.ts`, `runner/src/rclone.ts`, `runner/src/claude.ts`, `runner/src/pandoc.ts`, `runner/src/processar.ts`, `runner/src/processar.test.ts`, `runner/src/main.ts`

**Interfaces:**
- **Consome:** T4 e T5 inteiras; as tabelas da T1.
- **Produz:**
  - `banco.ts`: `entrar(config): Promise<SupabaseClient<Database>>` (`signInWithPassword` do robô); `proximaPendente()`, que devolve a `user/pending` mais antiga com a conversa (`client_folder`, `claude_session_id`) ou `null`; `marcarInterrompidas()`, que passa toda `running` para `error` com "Resposta interrompida — envie de novo."; `sinalDeVida(versao)` (upsert em `claude_runner_status`); `ultimoUsoPorPasta(): Map<string, Date>`.
  - `rclone.ts`: `listarStatus(config): Promise<Record<Status, string[]>>` (`rclone lsjson --dirs-only` em cada pasta de status); `trazer(config, remoto, local)` (`rclone sync`); `subirClaude(config, local, remoto)` (`rclone copy <local>/_Claude <remoto>/_Claude`). As três lançam com o `stderr`.
  - `claude.ts`: `rodarClaude(opcoes: { cwd: string; args: string[]; aoEvento: (e: Evento) => void; limiteMs: number }): Promise<void>`. Usa `Bun.spawn`, lê o stdout linha a linha com `novoLeitor`, mata o processo no limite e lança `"limite"`.
  - `pandoc.ts`: `paraWord(md: string): Promise<void>` (`pandoc <md> -o <mesmo nome>.docx`).
  - `processar.ts`: `processar(msg: Pendente, deps: Deps): Promise<void>`. `Deps` reúne as funções acima e `agora`, para o teste trocar cada uma por uma falsa. Segue os passos 1 a 8 da spec, com a ordem da marca da D12: se existe `<dataDir>/estado/<pasta>.subida-pendente`, sobe primeiro e só então faz o `sync`; subida falhada cria a marca e grava o erro. O texto parcial vai ao banco no máximo uma vez por segundo, e o final sempre.
  - `main.ts`: `lerConfig`; `entrar`; `marcarInterrompidas`; sinal de vida a cada 30 s; laço que pega uma pendente por vez (espera 2 s quando não há); limpeza às 04:30 UTC (`pastasParaApagar` + `rm -rf` só dentro de `<dataDir>/clientes/`, sem tocar em `~/.claude`); ao `SIGTERM`, para de pegar mensagens novas e espera a atual até 25 s.

- [ ] **Vermelho**, `processar.test.ts`, com dependências falsas que registram a ordem das chamadas:
  - caminho feliz: a mensagem `user` vira `running`; a resposta nasce `running/fetching`, passa a `answering`, recebe o texto crescente e termina `done`; o `session_id` vai para a conversa; `x.md` criado vira `x.docx`; a ordem é `trazer` → `rodarClaude` → `paraWord` → `subirClaude`;
  - pasta não encontrada: a resposta termina `error` com a frase, e `trazer` e `rodarClaude` nunca são chamados;
  - `subirClaude` falha: `error` com a frase de subida e a marca criada. Na mensagem seguinte da mesma pasta, `subirClaude` vem **antes** de `trazer` e a marca some;
  - `paraWord` falha: a resposta termina `done`, com o aviso do Word no fim do texto;
  - `rodarClaude` lança `"limite"`: `error` com a frase dos 30 minutos, e a `_Claude` sobe assim mesmo;
  - retomada: com `claude_session_id: "abc"`, os argumentos levam `--resume abc` e o `cwd` é o mesmo `caminhoLocal` de antes da limpeza.
- [ ] `cd runner && bun test`. Esperado: falha.
- [ ] Implementar `processar.ts` e os adaptadores. `bun test` e `bun x tsc --noEmit` verdes.
- [ ] Prova local, com o robô de teste e o `rclone` apontado para uma pasta local (`RCLONE_REMOTO=/tmp/onedrive-falso/`): criar pela tela, como `teste-parceiro`, uma conversa de um processo de teste; rodar `bun src/main.ts`. Esperado: a resposta aparece aos poucos na tela, e `_Claude/*.md` e `.docx` aparecem em `/tmp/onedrive-falso/…/_Claude`. Matar o serviço no meio e subir de novo. Esperado: "Resposta interrompida — envie de novo."
- [ ] Commit: `feat(conversas): serviço responde as conversas`.

### Task 7: Ligar na VPS e provar o critério de aceite

Passos do Renato, guiados; nenhum segredo passa pelo repositório nem por esta conversa.

- [ ] No PC: `claude setup-token`, que gera o `CLAUDE_CODE_OAUTH_TOKEN`; `rclone config`, com um remoto `onedrive` do OneDrive pessoal; copiar o conteúdo do `rclone.conf`.
- [ ] No Supabase: criar o usuário do robô de produção (Auth, Auto Confirm) e, no SQL Editor, `insert into claude_runner_grants (owner_id, runner_user_id)` com os ids do Renato e do robô.
- [ ] No Easypanel, projeto `dulihub`: serviço `claude-duli` pelo GitHub, com Dockerfile `runner/Dockerfile`, contexto na raiz e **publicação automática desligada**. Ambiente: as variáveis de `lerConfig` e `RCLONE_CONFIG_CONTENT` (o `main.ts` grava em `~/.config/rclone/rclone.conf` na partida). Volumes permanentes em `/data` e em `/root/.claude`. Conferir antes memória e disco livres da VPS.
- [ ] Instalar as skills do Renato (NIW, EB-1, vera-*) no volume `~/.claude`. Se o plugin não instalar sem navegador, copiar as pastas para `~/.claude/skills` (plano B da spec).
- [ ] **Critério de aceite**, pelo celular e com o PC desligado: abrir um processo de NIW; "Claude ligado"; nova conversa com a pasta do cliente; "quais evidências temos para o prong I?" responde aos poucos; "salve um resumo em arquivo" cria `.md` e `.docx` em `_Claude` no OneDrive; numa segunda mensagem no dia seguinte, ele lembra a primeira.
- [ ] Antimetas conferidas: em console.anthropic.com, nenhum uso de API no dia; no OneDrive, nenhum arquivo fora de `_Claude` com data de alteração do teste.

### Task 8: Documentação e revisão

- [ ] `docs/spec.md`: seção **7.18 Conversas com o Claude**, com requisitos com ID, P0/P1 e critério de aceite (os da spec de desenho); §12.1 (o serviço `claude-duli` e o OneDrive); §12.2 (robô → Supabase só pela RLS); §12.5 (limpeza das 04:30 UTC: onde roda, horário e quem fica sabendo; Claude Code e OneDrive como sistemas de fora); §12.7 e §12.8 (publicação à mão do `claude-duli` e o que fazer se cair).
- [ ] `docs/banco.md`: as quatro tabelas, as funções `private.*`, os gatilhos e as policies.
- [ ] `AGENTS.md`: exceção ao offline (a aba Conversas precisa de internet); tabelas sem `organization_id` (`claude_runner_*`, como `profiles`); o robô como único usuário fora de organização; arquivo de cliente na VPS (só dos clientes com conversa nos últimos 7 dias); `runner/` fora da montagem do app.
- [ ] `docs/plano.md`: o que está no ar e a Fase 2 combinada.
- [ ] `superpowers:requesting-code-review` sobre o intervalo de commits, com a spec de desenho como requisito. Crítico e Importante corrigidos; achado recusado registrado com o motivo.
- [ ] Commit: `docs(conversas): spec, banco, AGENTS e plano`.
