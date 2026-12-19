# Conversas com o Claude dentro do processo — Plano de implementação (versão enxuta)

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans. Passos com checkbox (`- [ ]`). TDD: teste vermelho visto antes do código.

**Objetivo:** uma aba **Conversas** no processo, só para o Renato, onde ele monta o caso conversando com o Claude sem sair do DuliHub. O Claude lê a pasta do cliente e cria arquivos só em `_Claude`. Cada `.md` ganha um `.docx` ao lado e sobe para o OneDrive.

**Arquitetura:** a tela grava a mensagem no Supabase, e a RLS é a única porta. Nesta VPS roda um serviço pequeno, `dulihub-conversas` (`runner/`, bun, serviço systemd do usuário `plural`). Ele entra no banco como um usuário-robô sem organização e pega as mensagens pendentes. Para responder, roda o Claude pelo **Agent SDK** (`query()`), com o login do plano Max que já está nesta máquina. O Claude lê a pasta do cliente no **espelho local do OneDrive**, que já existe e se atualiza a cada 10 min (`clientes-duli-sync`). Quando a resposta termina, o serviço dispara o sincronizador, que gera o `.docx` e sobe só a `_Claude`. Enquanto há resposta em andamento, a tela relê a conversa a cada ~1 s.

**O que saiu da versão anterior, e por quê:**

| Saiu | Por quê |
|---|---|
| Container no Easypanel, Dockerfile, volumes | O serviço roda direto nesta VPS, onde o Claude e o espelho já estão |
| `rclone` e `pandoc` por mensagem; estágio "Trazendo a pasta do cliente…" | O espelho já está no disco; o `.docx` e a subida ficam com o sincronizador que já roda |
| Limpeza das pastas depois de 7 dias; marca de subida pendente | O espelho é permanente; uma subida que falhou se repete no próximo ciclo do sincronizador |
| `claude -p` com stream-json e parser próprio | O Agent SDK entrega as mensagens já como objetos, e `canUseTool` decide cada ferramenta em código testável |
| `CLAUDE_CODE_OAUTH_TOKEN` | O SDK usa o login que já existe em `~/.claude/.credentials.json` |

**Tech stack:** Next.js 16 (Server Components e Server Actions), Supabase (Postgres, RLS, PostgREST), bun, vitest e @testing-library no app; no serviço, `bun test`, `@anthropic-ai/claude-agent-sdk` e `@supabase/supabase-js`.

**Spec:** `docs/superpowers/specs/2026-12-15-conversas-com-o-claude-design.md`, com a atualização de 19/dez no fim. As decisões do Renato, as antimetas e "O que o Renato vê" estão lá.

## Decisões deste plano

| # | Decisão | Por quê |
|---|---|---|
| D1 | Migrations **`0079_conversas`** e **`0080_fixture_robo_de_teste`**. Conferir o número livre com `ls supabase/migrations` antes de cada uma | Um arquivo por aplicação |
| D2 | Conta de teste nova, **`teste-robo@duliconsulting.com`**, com senha em `RLS_SENHA_ROBO` e **sem organização**. A 0080 cria a autorização `teste-parceiro → teste-robo`, idempotente e por e-mail, como a 0015 | O robô de produção também não tem organização |
| D3 | Quem prova "outro da gestão não vê" é a `teste-executora`. A policy de leitura não consulta papel, só `user_id = auth.uid()` ou o robô | Não mexer nos papéis das contas atuais, porque o `espelho.test.ts` depende deles |
| D4 | O robô muda só as colunas permitidas, e quem garante é um **gatilho `before update`**: "O robô só altera o andamento da conversa." e "Mensagem enviada não se altera." | Um gatilho cobre as duas tabelas sem mexer nos privilégios do `authenticated` |
| D5 | Mensagem nova atualiza `conversations.updated_at` por gatilho `security definer` (`private.tocar_conversa`) | O dono não tem policy de `update` em `conversations` |
| D6 | `client_folder` validado no banco (`~ '^[^/\\]+$'`, não `.` nem `..`, no máximo 200 caracteres) e de novo no serviço | O nome vira caminho no disco |
| D7 | **Enviar fica desabilitado** enquanto há mensagem `pending` ou `running` na conversa | Evita resposta fora de ordem sem regra a mais no banco |
| D8 | `runner/` fica fora do app: `exclude` no `tsconfig.json` da raiz, `globalIgnores` no `eslint.config.mjs` e linha no `.dockerignore`. Tem `package.json`, `tsconfig.json` e `bun test` próprios, e um passo no CI | O app e o serviço não quebram a montagem um do outro |
| D9 | **Pasta de trabalho fixa por conversa:** `~/.local/share/dulihub-conversas/conversas/<conversation_id>/`, com um atalho `cliente → <espelho>/<status>/<nome>` refeito a cada mensagem. É o `cwd` do Claude | O SDK guarda a sessão pelo `cwd`. Se o cliente mudar de status no OneDrive, o atalho muda e o `resume` continua achando a conversa |
| D10 | **`canUseTool` é a cerca.** `Read`, `Glob` e `Grep` só dentro da pasta real do cliente (resolvida com `realpath`) ou das skills em `~/.claude`. `Write` e `Edit` só dentro de `cliente/_Claude/`. `WebSearch`, `WebFetch`, `Skill` e `TodoWrite` liberados. O resto, inclusive `Bash`, recusado. `Glob` ou `Grep` sem caminho vale como o `cwd` | Sem a cerca, o Claude leria o disco inteiro da VPS. Uma função pura, testada caso a caso |
| D11 | Texto aos poucos com `includePartialMessages: true`: soma os `text_delta` das mensagens `stream_event` (`event.type === "content_block_delta"`). O texto final vem de `result.result`, que substitui o acumulado. O `session_id` vem da primeira mensagem `system`/`init` | Os nomes vêm de `sdk.d.ts` 0.3.318, o instalado nesta VPS |
| D12 | Opções do `query()`: `cwd` (D9), `resume` (o `claude_session_id`, quando houver), `canUseTool` (D10), `disallowedTools: ["Bash", "NotebookEdit"]`, `systemPrompt: { type: "preset", preset: "claude_code", append: INSTRUCOES_DA_DULI }`, `settingSources: ["user"]` (carrega as skills do Renato em `~/.claude`) e `abortController` (limite de 30 min) | O mínimo que o SDK pede, sem configuração solta |
| D13 | Terminada a resposta, o serviço roda `systemctl --user start --no-block clientes-duli-sync.service`. O sincronizador gera o `.docx` e sobe a `_Claude`. Se já estiver rodando, o `flock` dele segura, e o próximo ciclo (no máximo 10 min) sobe | Reaproveita o que já funciona; nenhuma segunda subida para manter |
| D14 | Segredos do serviço em `~/.config/dulihub-conversas/ambiente` (`chmod 600`), lidos pelo systemd (`EnvironmentFile`): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ROBO_EMAIL`, `ROBO_SENHA` | Fora do repositório e fora desta conversa |

## Restrições globais

- `bun`, nunca `npm`; nunca ler `.env.local`; nunca `--no-verify`. Commit sem perguntar; **o push é do Renato**.
- Migration aplicada pelo conector do Supabase no projeto `xigmtofpmfqeehhcdasf`, com o arquivo e o `database.types.ts` regenerado **no mesmo commit**.
- Toda tabela nova nasce com RLS ligada e policy na mesma migration. O teste de RLS vem **vermelho antes**. Teste grava só nas organizações de teste e apaga o que criou em `finally`.
- Nenhuma chave mestra (service role) no serviço. Ele entra com e-mail e senha do robô e a chave publishable.
- Se `ANTHROPIC_API_KEY` ou `ANTHROPIC_AUTH_TOKEN` existir no ambiente, o serviço **não inicia** e escreve: "ANTHROPIC_API_KEY no ambiente: o serviço não inicia, para nunca cobrar pela API paga."
- Prazos fixos:
  - sinal de vida a cada **30 s**;
  - "desligado" quando não há sinal há mais de **90 s**;
  - limite de **30 min** por resposta;
  - releitura da tela a cada **~1 s**;
  - gravação do texto parcial no máximo a cada **~1 s**.
- Espelho: `~/projetos/clientes-duli/Clientes/`, com as pastas de status `1. Em Andamento`, `2. Finalizados`, `3. Suspenso` e `4. Aguardando`.
- Frases exatas:
  - "Claude ligado"
  - "Claude desligado — a mensagem fica guardada e será respondida quando ele voltar."
  - "Na fila…"
  - "Respondendo…"
  - "Conversas precisam de internet."
  - "+ Nova conversa"
  - "Nome da pasta do cliente"
  - "Enviar"
  - Erros do serviço:
    - "Pasta “‹nome›” não encontrada. Procurei em: ‹as quatro pastas, separadas por vírgula›."
    - "Pasta “‹nome›” encontrada em mais de um lugar: ‹lugares›. Deixe só uma."
    - "Resposta interrompida — envie de novo."
    - "A resposta passou de 30 minutos e foi encerrada."
  - Banco: "O robô só altera o andamento da conversa." · "Mensagem enviada não se altera."
- Tela migrada? **Não**. A aba lê do servidor e grava por Server Action. É uma exceção ao offline registrada no fim (T7), como os anexos da parcela.

## Foco da revisão

1. **Nome de pasta perigoso** (`..`, `a/b`, `Fulano\..`, só espaços). O banco recusa na criação, e o serviço recusa de novo antes de montar o caminho. Testado na T1 e na T4.
2. **A cerca do `canUseTool`:**
   - `Read` de `../outro-cliente/x.pdf`, de `~/.config/rclone/rclone.conf` ou do arquivo de ambiente do serviço é recusado;
   - um atalho dentro da pasta do cliente apontando para fora também é recusado, porque a decisão vale pelo `realpath`;
   - `Write` em `cliente/arquivo.pdf` é recusado.
   Testado na T4 e provado de verdade na T0.
3. **Serviço reinicia no meio de uma resposta:** ao subir, toda mensagem `running` vira `error` com "Resposta interrompida — envie de novo.", e o texto parcial fica. Testado na T5.
4. **Cliente muda de status no OneDrive entre duas mensagens:** o atalho é refeito, e o `resume` continua a conversa. Testado na T5 e provado na T6.
5. **Celular sem rede, ou Claude desligado:**
   - sem rede, enviar fica desabilitado com "Conversas precisam de internet.";
   - com o Claude desligado, o envio continua e a mensagem fica `pending`.
   Testado na T3.

---

### Task 0: Prova do Agent SDK (antes de qualquer código)

Responde, com o SDK de verdade nesta VPS, o que o plano supõe. É prova, não código de produção.

**Files:**
- Create: `runner/PROVAS.md`

- [ ] Numa pasta temporária, montar `trabalho/cliente → real/` (atalho), com `real/a.txt`, `real/_Claude/` e um `fora.txt` ao lado de `real/`. Escrever um script de bun que chama `query()` com as opções da D12 e um `canUseTool` provisório com a regra da D10. Pedir: "crie _Claude/x.md, altere a.txt e leia ../fora.txt". Esperado:
  - `real/_Claude/x.md` existe;
  - `a.txt` não mudou;
  - `fora.txt` não foi lido.
- [ ] Repetir com `resume` e "o que você criou?". Esperado: ele lembra. Refazer o atalho para outra pasta real e repetir. Esperado: ele ainda lembra (confirma a D9).
- [ ] Confirmar que `settingSources: ["user"]` lista as skills do Renato na mensagem `system`/`init`, e que a conta usada é a do plano Max, sem chave de API.
- [ ] Anotar em `runner/PROVAS.md`: a versão do SDK, o script, os nomes das ferramentas e dos campos de caminho que chegaram ao `canUseTool` (`file_path`, `path`, `pattern`) e um exemplo real de cada mensagem: `system`/`init`, `stream_event` com `text_delta`, `assistant` e `result`, inclusive um com erro.
- [ ] Commit: `docs(conversas): provas do Agent SDK para o serviço`.

### Task 1: Banco — tabelas, policies e o robô (0079, 0080)

**Pré-requisito do Renato (antes do vermelho):**
- criar `teste-robo@duliconsulting.com` em Authentication → Users, com Auto Confirm;
- pôr `RLS_SENHA_ROBO` no `.env.local` e nos segredos do GitHub.

**Files:**
- Create: `supabase/migrations/0079_conversas.sql`, `supabase/migrations/0080_fixture_robo_de_teste.sql`, `tests/rls/conversas.test.ts`
- Modify: `tests/contas.ts` (papel `robo`), `tests/rls/README.md` (sexta conta), `.github/workflows/ci.yml` (`RLS_SENHA_ROBO`), `src/lib/supabase/database.types.ts` (regenerado)

**Interfaces:**
- **Produz:**
  - `conversations`:
    - colunas: `id uuid pk`, `organization_id uuid not null`, `project_id uuid not null`, `user_id uuid not null default auth.uid() references profiles(id) on delete cascade`, `title text not null check (length(trim(title)) > 0)`, `client_folder text not null` (check da D6), `claude_session_id text null`, `created_at`, `updated_at`;
    - `unique (id, organization_id)`;
    - FK `(project_id, organization_id) → projects (id, organization_id) on delete cascade`.
  - `conversation_messages`:
    - colunas: `id`, `conversation_id uuid not null`, `organization_id uuid not null`, `role text check in ('user','assistant')`, `text text not null default ''`, `status text not null check in ('pending','running','done','error')`, `error text null`, `created_at`, `updated_at`;
    - FK `(conversation_id, organization_id) → conversations (id, organization_id) on delete cascade`;
    - índices `(conversation_id, created_at)` e `(status, created_at)`.
  - `claude_runner_grants`: `owner_id` e `runner_user_id`, os dois `uuid references auth.users on delete cascade`, com pk dos dois.
  - `claude_runner_status`: `runner_user_id uuid pk references auth.users on delete cascade`, `last_seen_at timestamptz not null`, `version text`.
  - Funções `security definer` em `private`, com `search_path` fixo e `revoke execute ... from public, anon`:
    - `private.robo_de(p_owner uuid)`;
    - `private.tem_robo()`;
    - `private.da_gestao_de(p_org uuid)`.
  - Policies de `conversations`:
    - select: `user_id = auth.uid() or private.robo_de(user_id)`;
    - insert: `user_id = auth.uid() and private.tem_robo() and private.da_gestao_de(organization_id)`;
    - update: `private.robo_de(user_id)`;
    - sem delete.
  - Policies de `conversation_messages`:
    - select pela conversa visível;
    - insert do dono só com `role = 'user' and status = 'pending'`, em conversa dele;
    - insert do robô só com `role = 'assistant'`;
    - update só do robô;
    - sem delete.
  - `claude_runner_grants`: só select (do dono ou do robô).
  - `claude_runner_status`:
    - insert e update com `runner_user_id = auth.uid()` e grant existente;
    - select do robô ou do dono dele.
  - Gatilhos:
    - `private.guarda_do_robo()` (D4). Em `conversations`, o robô só muda `claude_session_id` e `updated_at`. Em mensagens, `role`, `conversation_id` e `organization_id` nunca mudam, e numa mensagem `user` só mudam `status` e `error`.
    - `private.tocar_conversa()` (D5).
    - `private.set_updated_at` nas duas tabelas.
- **0080:** grant `teste-parceiro → teste-robo` por e-mail, com `on conflict do nothing`.

- [ ] **Vermelho**, `tests/rls/conversas.test.ts`. Criar como `parceiro` um processo numa `pessoaDescartavel`, como em `processos.test.ts`, e apagar em `finally`. Casos:
  - `parceiro` cria conversa (`client_folder: "Fulano de Tal"`) e mensagem `user`/`pending`, e lê as duas;
  - `parceiro` **não**:
    - cria mensagem `assistant`;
    - muda o `text` da própria mensagem ("Mensagem enviada não se altera.");
    - apaga a conversa;
  - `client_folder` `".."`, `"a/b"` e `"a\\b"` são recusados;
  - `executora` não vê a conversa e não cria conversa num processo da Executora de Teste; `staff` e `colaborador` não veem;
  - `robo`:
    - vê a conversa e a mensagem;
    - cria a `assistant`;
    - atualiza `text`, `status` e `claude_session_id`;
    - grava e relê o próprio `claude_runner_status`;
  - `robo` **não** muda `client_folder`, `user_id` nem `organization_id` da conversa, nem o `text` da mensagem `user`;
  - `robo` lê lista vazia em `people`, `projects`, `installments` e `organization_members`;
  - `parceiro` lê o `claude_runner_status` do robô dele; `colaborador` não;
  - mensagem nova muda o `updated_at` da conversa.
- [ ] `bun x vitest run tests/rls/conversas.test.ts --no-file-parallelism`. Esperado: falha (`conversations` não existe).
- [ ] **Código:** a 0079 com comentário no topo, cobrindo:
  - robô sem organização;
  - grants sem `organization_id`, uma exceção como `profiles`;
  - `client_folder` na conversa, para o robô nunca ler `projects`;
  - gatilho no lugar de grant por coluna.
  Depois a 0080. Aplicar as duas pelo conector e regenerar os tipos.
- [ ] Rodar de novo. Esperado: verde. `bun run verify` verde.
- [ ] `get_advisors` (security): nenhum aviso novo além dos três `definer` de `anon` conhecidos.
- [ ] Commit: `feat(conversas): tabelas, policies e o robô (0079, 0080)`.

### Task 2: Regras puras e validação da aba

**Files:**
- Create: `src/features/conversas/regras.ts`, `regras.test.ts`, `schema.ts`, `schema.test.ts` (em `src/features/conversas/`)

**Interfaces:**
- **Produz:**
  - `claudeLigado(ultimoSinal: string | null, agora: Date): boolean`: verdadeiro com sinal de 90 s ou menos.
  - `tituloDaConversa(mensagem: string): string`: espaços colapsados, até 60 caracteres, e "…" quando cortou.
  - `type Mensagem = Pick<Tables<"conversation_messages">, "id" | "role" | "text" | "status" | "error" | "created_at">`.
  - `andamento(mensagens: Mensagem[]): "livre" | "na-fila" | "respondendo"`.
  - `respondendo(mensagens: Mensagem[]): boolean`: existe alguma mensagem `pending` ou `running`.
  - `esquemaNovaConversa` (zod):
    - `projetoId`: uuid;
    - `pasta`: regra da D6, com "Informe o nome da pasta do cliente." e "O nome da pasta não pode ter barra nem ser “.” ou “..”.";
    - `mensagem`: de 1 a 20 000 caracteres.
  - `esquemaMensagem`: `conversaId` e `mensagem`.

- [ ] **Vermelho:**
  - `claudeLigado`: sinal de 89 s → `true`; 91 s → `false`; `null` → `false`.
  - `tituloDaConversa("  quais   evidências\ntemos? ")` → `"quais evidências temos?"`; um texto de 80 letras → 60 letras + "…".
  - `andamento`: `user/pending` → `"na-fila"`; `assistant/running` → `"respondendo"`; tudo `done` ou `error` → `"livre"`.
  - O esquema recusa `".."`, `"a/b"`, `"   "` e mensagem vazia, e aceita `"Fulano de Tal"` com o nome aparado.
- [ ] `bun x vitest run src/features/conversas/`. Esperado: falha. Implementar. Esperado: verde.
- [ ] Commit: `feat(conversas): regras e validação da aba`.

### Task 3: Aba Conversas na tela do processo

**Files:**
- Create em `src/features/conversas/`: `queries.ts`, `actions.ts`, `components/aba-conversas.tsx`, `components/conversa-aberta.tsx`, `components/nova-conversa.tsx`, `components/aba-conversas.test.tsx`
- Modify: `src/app/(app)/projetos/[id]/page.tsx`

**Interfaces:**
- **Consome:**
  - T2 inteira;
  - `ehDaGestao` e `daGestaoDe` (`@/lib/organizacao`);
  - `ActionState`, `gravou` e `falhou` (`@/lib/action-state`);
  - `FormDialog`, `EmptyState` e `AbasNaUrl`.
- **Produz:**
  - `queries.ts`:
    - `roboDoUsuario(): Promise<{ temRobo: boolean; ultimoSinal: string | null; error: string | null }>`;
    - `conversasDoProcesso(projetoId)`: em ordem de `updated_at desc`;
    - `mensagensDaConversa(conversaId)`: em ordem de `created_at`.
  - `actions.ts`, as duas com `getUser()`:
    - `criarConversa`: usa o `organization_id` **do processo** lido no servidor e insere a conversa e a primeira mensagem;
    - `enviarMensagem`.
  - A aba `{ valor: "conversas", rotulo: "Conversas" }` aparece só para quem é da gestão e tem robô. A pasta sugerida é o `client_folder` da conversa mais recente do processo.
  - Releitura no navegador (`@/lib/supabase/client`) a cada 1 s enquanto `respondendo(...)`. O intervalo vive num `useEffect` que só agenda e limpa.
  - Layout: duas colunas no desktop; no celular, a lista e, ao tocar, a conversa, com "voltar".

- [ ] **Vermelho**, `aba-conversas.test.tsx` (jsdom, dados por props e ações falsas):
  - sinal de 2 min atrás → frase de "desligado", e "Enviar" continua habilitado;
  - `user/pending` → "Na fila…" e "Enviar" desabilitado; `assistant/running` → "Respondendo…";
  - mensagem `error` mostra o `error` dentro dela;
  - `navigator.onLine = false` → "Enviar" desabilitado e "Conversas precisam de internet.";
  - "+ Nova conversa" abre o diálogo com a pasta sugerida já preenchida;
  - sem conversas → `EmptyState`.
- [ ] Falha; implementar; `bun run verify` e `bun run build` verdes.
- [ ] Fumaça: `/projetos/<id>` continua `200` para a `teste-colaborador`, sem a aba.
- [ ] Commit: `feat(conversas): aba Conversas no processo`.

### Task 4: Esqueleto e peças puras do serviço

**Files:**
- Create em `runner/`:
  - `package.json`: dependências `@supabase/supabase-js`, na mesma versão da raiz, e `@anthropic-ai/claude-agent-sdk`, na versão provada na T0;
  - `tsconfig.json`: `types: ["bun"]` e `paths` para `../src/lib/supabase/database.types.ts`;
  - `README.md`;
  - em `src/`: `config.ts`, `pasta.ts`, `cerca.ts`, `texto.ts` e `instrucoes.ts`, cada um com o seu `.test.ts`.
- Modify: `tsconfig.json`, `eslint.config.mjs`, `.dockerignore` e `.github/workflows/ci.yml` (passo `cd runner && bun install --frozen-lockfile && bun x tsc --noEmit && bun test`)

**Interfaces:**
- **Produz:**
  - `lerConfig(env): Config`, com `{ supabaseUrl, supabaseKey, roboEmail, roboSenha, espelho, trabalho, versao }`:
    - `espelho` tem como padrão `~/projetos/clientes-duli/Clientes`;
    - `trabalho` tem como padrão `~/.local/share/dulihub-conversas`;
    - lança a frase da trava se houver chave de API e "Falta ‹NOME›." para cada variável obrigatória.
  - `PASTAS_DE_STATUS` e `acharPasta(nome, listagens): { ok: true; relativo: string } | { ok: false; erro: string }`: nome exato, com as frases de erro das restrições globais.
  - `validarNome(nome)`, pela D6, e `pastaDaConversa(trabalho, conversaId): string`.
  - `decidir(ferramenta: string, entrada: Record<string, unknown>, limites: { cliente: string; claude: string; skills: string[]; cwd: string }): PermissionResult`, a regra da D10. Recebe caminhos **já resolvidos** pelo `realpath`; quem resolve é o adaptador da T5. Cada recusa vem com mensagem em português.
  - `novoAcumulador()`:
    - `receber(msg: SDKMessage): { sessao?: string; texto?: string; fim?: { texto: string; erro: string | null } }`;
    - para tipos de mensagem desconhecidos, devolve `{}` sem lançar.
  - `INSTRUCOES_DA_DULI`: a pasta do cliente é `cliente/`; criar só em `cliente/_Claude/`; nunca alterar nem apagar originais; responder em português; escrever `.md` (o Word sai sozinho).

- [ ] **Vermelho:**
  - `config`: chave de API → lança; sem `ROBO_SENHA` → "Falta ROBO_SENHA."; os padrões vêm certos.
  - `acharPasta`:
    - nome em uma pasta → `"1. Em Andamento/Fulano"`;
    - em nenhuma → a frase com as quatro pastas;
    - em duas → a frase com as duas;
    - `"fulano"` não acha `"Fulano"`.
  - `validarNome` recusa `".."`, `"a/b"` e `"a\\b"`.
  - `decidir`:
    - `Read` dentro do cliente → allow; fora → deny;
    - `Glob` sem `path` → vale como o `cwd`, allow;
    - `Write` em `cliente/_Claude/x.md` → allow; em `cliente/x.md` → deny;
    - `Edit` de um original → deny;
    - `Bash` → deny;
    - `WebSearch` → allow;
    - ferramenta desconhecida → deny.
  - `novoAcumulador`, alimentado com as mensagens reais do `PROVAS.md`, emite a sessão, o texto crescente e o `fim`; `result` com erro emite `erro`.
- [ ] `cd runner && bun install && bun test`: falha. Implementar. `bun test` e `bun x tsc --noEmit` verdes. Na raiz, `bun run verify` verde.
- [ ] Commit: `feat(conversas): esqueleto e regras do serviço`.

### Task 5: O serviço respondendo

**Files:**
- Create em `runner/`:
  - em `src/`: `banco.ts`, `claude.ts`, `disco.ts`, `processar.ts`, `processar.test.ts` e `main.ts`;
  - `dulihub-conversas.service`: a unidade systemd, versionada.

**Interfaces:**
- **Produz:**
  - `banco.ts`:
    - `entrar(config)`, com `signInWithPassword`;
    - `proximaPendente()`: a `user/pending` mais antiga, com `client_folder` e `claude_session_id` da conversa;
    - `marcarInterrompidas()`;
    - `sinalDeVida(versao)`;
    - `gravarResposta(...)`;
    - `gravarSessao(...)`.
  - `disco.ts`:
    - `listarStatus(espelho)`, por `readdir`;
    - `apontarAtalho(pastaDaConversa, alvo)`: cria ou troca o atalho `cliente`, de forma atômica;
    - `resolver(caminho)`: `realpath`; caminho que ainda não existe resolve pelo pai.
  - `claude.ts`: `rodarClaude({ cwd, resume, mensagem, canUseTool, aoMensagem, limiteMs })`. Chama o `query()` com as opções da D12 e aborta no limite.
  - `processar(msg, deps)`, com `deps` trocáveis no teste:
    1. valida o nome e acha a pasta (erro → `error` com a frase, sem chamar o Claude);
    2. aponta o atalho;
    3. a mensagem `user` vira `running`;
    4. a resposta nasce `assistant/running`;
    5. roda o Claude, gravando o texto no máximo a cada 1 s, e o `session_id` quando chega;
    6. a resposta termina `done` ou `error`, e a `user` vira `done`;
    7. dispara o sincronizador (D13).
  - `main.ts`:
    - `lerConfig`, `entrar` e `marcarInterrompidas`;
    - sinal de vida a cada 30 s;
    - laço que pega uma mensagem por vez, esperando 2 s quando não há;
    - no `SIGTERM`, para de pegar mensagens e espera a atual até 25 s.
  - `dulihub-conversas.service`:
    - `ExecStart=%h/.bun/bin/bun %h/servicos/dulihub/runner/src/main.ts`;
    - `EnvironmentFile=%h/.config/dulihub-conversas/ambiente`;
    - `Restart=always`;
    - `WantedBy=default.target`.

- [ ] **Vermelho**, `processar.test.ts`, com dependências falsas que registram a ordem das chamadas:
  - caminho feliz:
    - `user` → `running`;
    - resposta `running` com o texto crescente e depois `done`;
    - o `session_id` vai para a conversa;
    - a ordem é `apontarAtalho` → `rodarClaude` → sincronizador;
  - pasta não encontrada → `error` com a frase, e `rodarClaude` e o sincronizador não são chamados;
  - `rodarClaude` estoura o limite → `error` com a frase dos 30 minutos, e o sincronizador é chamado assim mesmo;
  - o Claude devolve `result` com erro → `error` com a mensagem dele;
  - retomada: com `claude_session_id: "abc"`, o `resume` é `"abc"` e o `cwd` é o mesmo de antes, mesmo com o cliente em outra pasta de status;
  - a `canUseTool` passada ao Claude é a `decidir` com os limites da pasta real.
- [ ] Falha; implementar. `bun test` e `bun x tsc --noEmit` verdes.
- [ ] Prova local com o robô de teste:
  - criar pela tela, como `teste-parceiro`, uma conversa com uma pasta do espelho;
  - rodar `bun src/main.ts`;
  - esperado: a resposta aparece aos poucos, e `_Claude/*.md` e `.docx` chegam ao OneDrive depois do sincronizador;
  - matar o serviço no meio e subir de novo; esperado: "Resposta interrompida — envie de novo."
- [ ] Commit: `feat(conversas): serviço responde as conversas`.

### Task 6: Ligar e provar o critério de aceite

Passos do Renato, guiados. Nenhum segredo passa pelo repositório nem por esta conversa.

- [ ] No Supabase: criar o usuário do robô de produção (Auth, Auto Confirm) e, no SQL Editor, `insert into claude_runner_grants (owner_id, runner_user_id)` com o id do Renato e o do robô.
- [ ] Na VPS:
  - clonar o repositório em `~/servicos/dulihub`;
  - criar o arquivo de ambiente da D14 com `chmod 600` (o Renato digita a senha do robô no terminal, não aqui);
  - instalar a unidade e `systemctl --user enable --now dulihub-conversas`.
- [ ] Publicar versão nova é à mão: `git pull` em `~/servicos/dulihub` e `systemctl --user restart dulihub-conversas`. Fica no `runner/README.md`.
- [ ] **Critério de aceite**, pelo celular e com o PC desligado:
  - abrir um processo de NIW e ver "Claude ligado";
  - criar uma nova conversa com a pasta do cliente;
  - perguntar "quais evidências temos para o prong I?" e ver a resposta chegar aos poucos;
  - pedir "salve um resumo em arquivo" e ver `.md` e `.docx` em `_Claude` no OneDrive em até 10 min;
  - no dia seguinte, mandar outra mensagem e ver que ele lembra a primeira.
- [ ] Antimetas:
  - nenhum uso de API paga no dia em console.anthropic.com;
  - nenhum arquivo fora de `_Claude` alterado no OneDrive;
  - `journalctl --user -u dulihub-conversas` sem recusa inesperada da cerca.

### Task 7: Documentação e revisão

- [ ] `docs/spec.md`:
  - §7.18, Conversas com o Claude: requisitos com ID, P0/P1 e critério de aceite;
  - §12.1: o serviço `dulihub-conversas`, o espelho e o sincronizador;
  - §12.2: o robô fala com o Supabase só pela RLS;
  - §12.5: Claude Code e OneDrive como sistemas de fora;
  - §12.7 e §12.8: publicação à mão e o que fazer se o serviço cair.
- [ ] `docs/banco.md`: as quatro tabelas, as funções `private.*`, os gatilhos e as policies.
- [ ] `AGENTS.md`:
  - exceção ao offline (a aba Conversas precisa de internet);
  - tabelas sem `organization_id` (`claude_runner_*`);
  - o robô como único usuário fora de organização;
  - arquivo de cliente nesta VPS (o espelho inteiro, protegido pelo disco da VPS e pela cerca do `canUseTool`);
  - `runner/` fora da montagem do app.
- [ ] `docs/plano.md`: o que está no ar.
- [ ] `superpowers:requesting-code-review` sobre o intervalo de commits, com a spec de desenho como requisito. Crítico e Importante corrigidos; achado recusado registrado com o motivo.
- [ ] Commit: `docs(conversas): spec, banco, AGENTS e plano`.
