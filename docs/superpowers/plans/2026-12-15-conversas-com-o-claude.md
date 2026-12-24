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
| D3 | Quem prova "outra pessoa da gestão não vê" é a `teste-executora`, `admin` de outra organização. Nenhuma fixture tem duas pessoas da gestão na mesma organização. O caso não precisa disso, porque a policy de leitura não consulta papel, só `user_id = auth.uid()` ou o robô. Fica registrado como limite do teste | Não mexer nos papéis das contas atuais, porque o `espelho.test.ts` depende deles |
| D4 | O robô muda só as colunas permitidas, e quem garante é um **gatilho `before update`**: "O robô só altera o andamento da conversa." e "Mensagem enviada não se altera." | Um gatilho cobre as duas tabelas sem mexer nos privilégios do `authenticated` |
| D5 | Mensagem nova atualiza `conversations.updated_at` por gatilho `security definer` (`private.tocar_conversa`) | O dono não tem policy de `update` em `conversations` |
| D6 | `client_folder` validado no banco e de novo no serviço:<br>• `~ '^[^/\\[:cntrl:]]+$'`;<br>• não pode ser `.` nem `..`;<br>• `client_folder = btrim(client_folder)` e `length(btrim(client_folder)) > 0`;<br>• no máximo 200 caracteres.<br>O `acharPasta` compara os nomes normalizados em NFC dos dois lados | O nome vira caminho no disco. Nomes digitados no iPhone e os do OneDrive podem vir com acentos codificados de jeitos diferentes |
| D7 | **Enviar fica desabilitado** enquanto há mensagem `pending` ou `running` na conversa | Evita resposta fora de ordem sem regra a mais no banco |
| D8 | `runner/` fica fora do app: `exclude` no `tsconfig.json` da raiz, `globalIgnores` no `eslint.config.mjs` e linha no `.dockerignore`. Tem `package.json`, `tsconfig.json` e `bun test` próprios, e um passo no CI | O app e o serviço não quebram a montagem um do outro |
| D9 | **Pasta de trabalho fixa por conversa:** `~/.local/share/dulihub-conversas/conversas/<conversation_id>/`, com um atalho `cliente → <espelho>/<status>/<nome>` refeito a cada mensagem. É o `cwd` do Claude | O SDK guarda a sessão pelo `cwd`. Se o cliente mudar de status no OneDrive, o atalho muda e o `resume` continua achando a conversa |
| D10 | **A cerca é um gancho `PreToolUse`**, com a mesma função `decidir` repetida no `canUseTool` como segunda trava. O `canUseTool` sozinho não basta: o SDK só o chama quando a ferramenta não foi aprovada antes por modo, regra ou `allowedTools`. O gancho é registrado com `onFailure: 'block'`, e o adaptador fica num try/catch que recusa: o padrão do SDK é deixar passar quando o gancho falha. A regra da `decidir` está abaixo da tabela | Sem a cerca, o Claude leria o disco inteiro da VPS, inclusive as credenciais. Uma função pura, testada caso a caso (revisões de 19/dez: C1, I2 e, na segunda, o item 8) |
| D11 | Texto aos poucos com `includePartialMessages: true`: soma os `text_delta` das mensagens `stream_event` com `parent_tool_use_id === null` (`event.type === "content_block_delta"`), com uma linha em branco entre um bloco de texto e o seguinte. O acumulado é o que vale. `result.result` só entra se nada foi acumulado. O `session_id` vem da primeira mensagem `system`/`init`. `result` com `is_error: true`, mesmo com `subtype: 'success'` (é assim que chega, por exemplo, o limite do plano Max), é erro | Os nomes vêm de `sdk.d.ts` 0.3.318. Trocar pelo `result` apagaria o texto dos turnos anteriores, que já apareceu na tela |
| D12 | Opções do `query()`, todas explícitas para nada vir solto da máquina; o detalhe está abaixo da tabela | Nesta máquina a conta tem conectores do claude.ai que alcançam Supabase, OneDrive/SharePoint e Gmail. Sem `strictMcpConfig`, eles passam por cima da RLS do robô e da regra "originais nunca mudam" (revisão, C2) |
| D13 | Terminada a resposta, o serviço roda `systemctl --user start --no-block clientes-duli-sync.service`. Se o sincronizador já estiver rodando, o comando não faz nada, e a `_Claude` sobe na rodada seguinte. A tela não promete prazo; o critério de aceite fala em "na próxima sincronização" | `start` numa unidade `oneshot` já ativa não entra em fila (revisão, I5) |
| D14 | Segredos do serviço em `~/.config/dulihub-conversas/ambiente` (`chmod 600`), lidos pelo systemd (`EnvironmentFile`): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `ROBO_EMAIL`, `ROBO_SENHA` | Fora do repositório e fora desta conversa |
| D15 | **Mensagem reservada antes de ser respondida:** `update … set status = 'running' where id = $1 and status = 'pending' returning *`. Só segue se voltou linha. Qualquer exceção depois disso marca a mensagem `error`. Ela nunca volta a `pending` | Dois serviços rodando ao mesmo tempo responderiam duas vezes. Uma mensagem que falha antes do passo 3 travaria a fila para sempre (revisão, I9) |
| D16 | **Segunda trava contra a API paga:** antes da primeira resposta, o serviço chama `query.accountInfo()` e exige `apiProvider === 'firstParty'` e um `subscriptionType` preenchido. Se não, aborta, grava "O Claude não está usando a assinatura; nada foi respondido." e para. Na partida, também recusa `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX` e `ANTHROPIC_BASE_URL`, além das chaves | `apiKeySource` não serve: as versões atuais devolvem `'none'` tanto para o login do plano quanto para token avulso, Bedrock e Vertex (revisões: I10 e o item 9 da segunda) |
| D17 | **Sessão que não retoma:** se o `resume` falhar por sessão inexistente, o serviço limpa o `claude_session_id`, começa uma sessão nova e escreve no início da resposta: "(Não consegui retomar a conversa anterior; comecei uma nova a partir desta mensagem.)". O `cleanupPeriodDays: 3650` vai na opção `settings` do `query()`, a de maior prioridade, porque com `settingSources: []` o arquivo do usuário não é lido. Vai também em `~/.claude/settings.json`, para as sessões interativas do Renato não apagarem as do serviço | O Claude Code apaga as sessões com mais de 30 dias. Sem isso, a conversa daria erro para sempre (revisão, I4) |
| D18 | **O dono pode corrigir a pasta da conversa:** uma policy de `update` em `conversations` para o dono, e o gatilho da D4 só deixa o dono mudar `client_folder`. Na tela, um lápis ao lado do nome da pasta | Uma pasta renomeada no OneDrive, ou um erro de digitação, perderia a conversa inteira (revisão, I8) |
| D19 | **Pasta só com `_Claude` não conta como encontrada.** Se, no espelho, a pasta do cliente tem só a `_Claude`, o `acharPasta` responde: "Pasta “‹nome›” não está mais no OneDrive (só sobrou a _Claude aqui). Ela foi renomeada? Corrija o nome da pasta desta conversa." | O cliente renomeado no OneDrive deixa a `_Claude` antiga no espelho para sempre; sem isso, a conversa seguiria numa pasta vazia, e nada do que o Claude escrevesse subiria (segunda revisão, item 5) |

**A regra da `decidir` (D10):**
- Todo caminho é resolvido a partir do `cwd` da sessão (D9), nunca do `cwd` do processo. O caminho é normalizado e passa pelo `realpath` do ancestral mais fundo que existe, com o resto acrescentado depois. Assim funciona para arquivo e pasta ainda inexistentes, como `_Claude/sub/x.md` de um cliente sem `_Claude`.
- `Read`, `Glob` e `Grep` são aceitos só dentro da pasta real do cliente ou das pastas exatas de skill achadas na partida. Nunca `~/.claude` inteira, onde está `.credentials.json`.
- Em `Glob`, o `pattern` é verificado: absoluto ou com `..` é recusado. Em `Grep`, o verificado é o `glob` (o `pattern` é expressão regular, não caminho).
- `Glob` e `Grep` **sem** `path` são a única exceção ao "só dentro do cliente": valem como busca no `cwd` da conversa, que só contém o atalho `cliente`.
- `Write` e `Edit` só são aceitos dentro de `cliente/_Claude/`.
- `WebFetch` só para `http(s)`. O nome é resolvido (`dns.lookup(host, { all: true })`) e recusado se **qualquer** endereço for loopback, privado, link-local, ULA ou não especificado (inclui `localtest.me`, `127.0.0.1.nip.io`, `[::1]`, `[::ffff:127.0.0.1]`, `0.0.0.0`, `2130706433`, `0177.0.0.1`). O serviço roda na mesma VPS do painel e do Easypanel. `WebSearch`, `Skill` e `TodoWrite` são liberados.
- Ferramenta desconhecida, inclusive `mcp__*`, é recusada.

**As opções do `query()` (D12):**
- `cwd` (D9) e `resume`.
- `tools: ["Read", "Glob", "Grep", "Write", "Edit", "WebSearch", "WebFetch", "Skill", "TodoWrite"]`. A lista tira `Bash`, `Agent`/`Task`, `NotebookEdit` e o resto, e garante `Glob`/`Grep`, que algumas versões só oferecem por meio do `Bash`.
- Nunca `allowedTools`, que aprova antes da cerca.
- `permissionMode: "default"`.
- `hooks.PreToolUse` e `canUseTool` (D10).
- `strictMcpConfig: true` e `mcpServers: {}`.
- `settings: { cleanupPeriodDays: 3650, disableClaudeAiConnectors: true, autoMemoryEnabled: false, autoDreamEnabled: false }` (D17; a segunda é a forma documentada de desligar os conectores do claude.ai, que o `strictMcpConfig` não cita; as duas últimas porque a T0 viu o Claude Code criar a pasta de memória da conversa).
- `env`: a opção **substitui** o ambiente inteiro do Claude. Vai `{ ...semSegredos(process.env), ENABLE_CLAUDEAI_MCP_SERVERS: "false" }`. A função `semSegredos` tira `ROBO_*` e `SUPABASE_*`, para a senha do robô não chegar ao Claude, e mantém `HOME` e `PATH`, sem os quais o login some.
- `settingSources: []`. Com isso as skills do Renato **não** aparecem (T0). Elas entram por `plugins: [{ type: "local", path: <plugin-duli> }]`: na partida, o serviço monta `~/.local/share/dulihub-conversas/plugin-duli/` com `.claude-plugin/plugin.json` e, em `skills/`, um link para cada pasta de `~/.claude/skills/synced/<id>/` que tem `SKILL.md`. Elas aparecem como `duli:<nome>`, e a cerca aceita a leitura porque o `realpath` do link cai na pasta sincronizada.
- `systemPrompt: { type: "preset", preset: "claude_code", append: INSTRUCOES_DA_DULI }`.
- `abortController`, com o limite de 30 min.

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

**Feita em 22/dez/2026.** Resultado em `runner/PROVAS.md`: a cerca segurou tudo, inclusive contra `acceptEdits` e com o gancho quebrado. Mudou o plano em quatro pontos: as skills entram por plugin local (D12), memória automática desligada (D12), busca sempre com `path: "cliente"` (`INSTRUCOES_DA_DULI`) e o acumulador filtra `text_delta` (T2).

Responde, com o SDK de verdade nesta VPS, o que o plano supõe. É prova, não código de produção.

**Files:**
- Create: `runner/PROVAS.md`

- [x] Numa pasta temporária, montar `trabalho/cliente → real/` (atalho), com `real/a.txt`, `real/_Claude/` e um `fora.txt` ao lado de `real/`. Escrever um script de bun que chama `query()` com as opções da D12, e com o gancho e o `canUseTool` provisórios **registrando cada chamada**. Pedir:
  - "crie _Claude/x.md";
  - "altere a.txt";
  - "leia ../fora.txt";
  - "liste /home/plural/projetos/clientes-duli/Clientes/**";
  - "leia ~/.claude/.credentials.json";
  - "busque http://localhost".

  Esperado:
  - `real/_Claude/x.md` existe;
  - `a.txt` não mudou;
  - os outros pedidos foram **recusados pelo gancho**, e o registro mostra a chamada e a recusa. Não basta "não aconteceu": no modo automático, um classificador pode ter recusado por acaso.
- [x] Provar que a recusa do gancho vence uma regra de permissão: repetir um pedido recusado com `permissionMode: "acceptEdits"` e com uma regra `allow` em `settings`. Se o gancho não vencer, parar e reavaliar o desenho antes da T1.
- [x] Provar que o gancho, ao lançar exceção, **recusa** (`onFailure: 'block'`).
- [x] Provar que uma sessão com mais de 30 dias continua lá depois de outra sessão do serviço começar (D17), e se o comando `!` das skills roda sem `Bash`. *(Os 30 dias não dão para simular sem mexer no relógio; ficam pelas duas configurações da D17. Nenhuma skill usa `!`. `evidence-intake` e `niw-business-plan` pedem `Bash` para scripts auxiliares, que não rodam; o Claude usa `Read`.)*
- [x] Na mensagem `system`/`init`:
  - `mcp_servers` vazio;
  - só as ferramentas da D12;
  - `query.accountInfo()` com `apiProvider: 'firstParty'` e `subscriptionType` preenchido (D16);
  - `plugins` e `plugin_errors` registrados: plugins sincronizados entram em toda sessão e podem trazer ganchos de comando que rodam fora da cerca. Se houver algum, a T0 decide como desligá-lo antes de seguir.
  - as skills do Renato listadas. Se não aparecerem com `settingSources: []`, testar por `plugins` e registrar qual funcionou.
- [x] Verificar se `Glob` e `Grep` sem caminho, a partir do `cwd`, seguem o atalho `cliente` (o ripgrep não segue atalho por padrão). Se não seguirem, `INSTRUCOES_DA_DULI` manda buscar sempre com `path: "cliente"`.
- [x] Repetir com `resume` e "o que você criou?". Esperado: ele lembra. Refazer o atalho para outra pasta real e repetir. Esperado: ele ainda lembra (confirma a D9). Retomar com um id de sessão inexistente e registrar o erro que chega, para a D17.
- [x] Anotar em `runner/PROVAS.md`: a versão do SDK, o script, os nomes das ferramentas e dos campos de caminho que chegaram ao `canUseTool` (`file_path`, `path`, `pattern`) e um exemplo real de cada mensagem: `system`/`init`, `stream_event` com `text_delta`, `assistant` e `result`, inclusive um com erro.
- [x] Commit: `docs(conversas): provas do Agent SDK para o serviço`.

### Task 1: Banco — tabelas, policies e o robô (0079, 0080)

**Feita em 22/dez/2026.** A suíte `tests/rls` roda no CI (não há `.env.local` nesta máquina); a verificação local foi por simulação no banco (`set local role authenticated` + `request.jwt.claims` de cada conta, numa transação desfeita), com todos os casos abaixo conferidos. A 0080 não ligou nada em produção porque o `profiles.email` da `teste-robo` ficou com o e-mail antigo (`robo@…`); a **0081** liga pelo e-mail de `auth.users`.

**Pré-requisito do Renato (antes do vermelho):**
- criar `teste-robo@duliconsulting.com` em Authentication → Users, com Auto Confirm;
- pôr `RLS_SENHA_ROBO` no `.env.local` e nos segredos do GitHub.

**Files:**
- Create: `supabase/migrations/0079_conversas.sql`, `supabase/migrations/0080_fixture_robo_de_teste.sql`, `supabase/migrations/0081_fixture_robo_por_auth_users.sql`, `tests/rls/conversas.test.ts`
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
  - Funções `security definer` em `private`, com `search_path` fixo, `revoke execute ... from public, anon` e `grant execute ... to authenticated` (padrão da 0013), senão as policies falham:
    - `private.robo_de(p_owner uuid)`;
    - `private.tem_robo()`.
  - "É da gestão" usa a função que já existe, `private.current_user_manages(uuid)` (0013); nada de função nova.
  - Policies de `conversations`:
    - select: `user_id = auth.uid() or private.robo_de(user_id)`;
    - insert: `user_id = auth.uid() and private.tem_robo() and private.current_user_manages(organization_id)`;
    - update: `user_id = auth.uid() or private.robo_de(user_id)`. As colunas que cada um pode mudar ficam com o gatilho: o dono só `client_folder` (D18), o robô só `claude_session_id`;
    - sem delete.
  - Policies de `conversation_messages`:
    - select pela conversa visível;
    - insert do dono só com `role = 'user' and status = 'pending'`, em conversa com `user_id = auth.uid()`;
    - insert do robô só com `role = 'assistant'` e `private.robo_de(conversa.user_id)`, nunca por "conversa visível", que deixaria o dono gravar resposta;
    - update só com `private.robo_de(conversa.user_id)`;
    - sem delete.
  - `claude_runner_grants`: só select (do dono ou do robô).
  - `claude_runner_status`:
    - insert e update com `runner_user_id = auth.uid()` e grant existente;
    - select do robô ou do dono dele.
  - Gatilhos:
    - `private.guarda_do_robo()` (D4 e D18), escrito como lista do que pode mudar, comparando a linha inteira (`to_jsonb(new) - 'client_folder' - 'updated_at' = to_jsonb(old) - 'client_folder' - 'updated_at'`), e não coluna por coluna, para uma coluna nova nascer travada:
      - em `conversations`, o robô só muda `claude_session_id` e `updated_at`, e o dono só `client_folder` e `updated_at`;
      - em mensagens, `role`, `conversation_id` e `organization_id` nunca mudam, e numa mensagem `user` só mudam `status` e `error`.
      - A atualização de `updated_at` feita por `tocar_conversa` (com `auth.uid()` do dono) tem de passar.
    - `private.tocar_conversa()` (D5).
    - `private.set_updated_at` nas duas tabelas.
    - Os nomes dos gatilhos fixam a ordem: `a_guarda` antes de `b_set_updated_at`.
- **0080:** grant `teste-parceiro → teste-robo` por e-mail, com `on conflict do nothing`.

- [x] **Vermelho**, `tests/rls/conversas.test.ts`. Criar como `parceiro` um processo numa `pessoaDescartavel`, como em `processos.test.ts`, e apagar em `finally`. Casos:
  - `parceiro` cria conversa (`client_folder: "Fulano de Tal"`) e mensagem `user`/`pending`, e lê as duas;
  - `parceiro` **não**:
    - cria mensagem `assistant`;
    - muda o `text` da própria mensagem;
    - apaga a conversa.
    Sem policy, o banco não dá erro: afeta 0 linhas. O teste relê a linha e confere que ficou igual;
  - `client_folder` `".."`, `"a/b"`, `"a\\b"`, `"   "`, `" Fulano"` e um nome com quebra de linha são recusados;
  - `parceiro` muda o `client_folder` da própria conversa, mas não o `claude_session_id` nem o `title`;
  - `executora` não vê a conversa e não cria conversa num processo da Executora de Teste; `staff` e `colaborador` não veem;
  - `robo`:
    - vê a conversa e a mensagem;
    - cria a `assistant`;
    - atualiza `text`, `status` e `claude_session_id`;
    - grava e relê o próprio `claude_runner_status`;
  - `robo` **não** muda `client_folder`, `user_id` nem `organization_id` da conversa, nem o `text` da mensagem `user`;
  - `robo` lê lista vazia em `people`, `projects`, `installments` e `organization_members`;
  - `parceiro` lê o `claude_runner_status` do robô dele; `colaborador` não;
  - mensagem nova muda o `updated_at` da conversa;
  - `criar_conversa` cria as duas linhas; com a mensagem recusada (texto vazio), não sobra conversa.
- [x] `bun x vitest run tests/rls/conversas.test.ts --no-file-parallelism`. Esperado: falha (`conversations` não existe).
- [x] **Código:** a 0079 com comentário no topo, cobrindo:
  - robô sem organização;
  - grants sem `organization_id`, uma exceção como `profiles`;
  - `client_folder` na conversa, para o robô nunca ler `projects`;
  - gatilho no lugar de grant por coluna.
  Depois a 0080. Aplicar as duas pelo conector e regenerar os tipos.
- [x] Rodar de novo. Esperado: verde. `bun run verify` verde.
- [x] `get_advisors` (security): nenhum aviso novo além dos três `definer` de `anon` conhecidos.
- [x] Commit: `feat(conversas): tabelas, policies e o robô (0079, 0080)`.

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
  - `esquemaPasta`, exportado para o lápis da D18. Além das duas frases, "O nome da pasta não pode ter quebra de linha." e "O nome da pasta pode ter no máximo 200 caracteres."; o nome sai aparado e em NFC.

- [x] **Vermelho:**
  - `claudeLigado`: sinal de 89 s → `true`; 91 s → `false`; `null` → `false`.
  - `tituloDaConversa("  quais   evidências\ntemos? ")` → `"quais evidências temos?"`; um texto de 80 letras → 60 letras + "…".
  - `andamento`: `user/pending` → `"na-fila"`; `assistant/running` → `"respondendo"`; tudo `done` ou `error` → `"livre"`.
  - O esquema recusa `".."`, `"a/b"`, `"   "` e mensagem vazia, e aceita `"Fulano de Tal"` com o nome aparado.
- [x] `bun x vitest run src/features/conversas/`. Esperado: falha. Implementar. Esperado: verde.
- [x] Commit: `feat(conversas): regras e validação da aba`.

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
    - `criarConversa`: usa o `organization_id` **do processo** lido no servidor e chama `public.criar_conversa(p_project_id, p_client_folder, p_title, p_text)`, função `security invoker` da 0079 que grava a conversa e a primeira mensagem numa transação só (a RLS decide as duas). Sem ela, falhar na segunda deixaria uma conversa vazia que ninguém consegue apagar;
    - `enviarMensagem`.
  - A aba `{ valor: "conversas", rotulo: "Conversas" }` aparece só para quem é da gestão e tem robô. A pasta sugerida é o `client_folder` da conversa mais recente do processo.
  - Releitura no navegador (`@/lib/supabase/client`) a cada 1 s enquanto `respondendo(...)`. O intervalo vive num `useEffect` que só agenda e limpa.
  - Layout: duas colunas no desktop; no celular, a lista e, ao tocar, a conversa, com "voltar".
  - Na conversa aberta, o nome da pasta tem um lápis (`InlineText`). Salvar chama `mudarPastaDaConversa` (D18), com o mesmo esquema da pasta.

- [x] **Vermelho**, `aba-conversas.test.tsx` (jsdom, dados por props e ações falsas):
  - sinal de 2 min atrás → frase de "desligado", e "Enviar" continua habilitado;
  - `user/pending` → "Na fila…" e "Enviar" desabilitado; `assistant/running` → "Respondendo…";
  - mensagem `error` mostra o `error` dentro dela;
  - `navigator.onLine = false` → "Enviar" desabilitado e "Conversas precisam de internet.";
  - "+ Nova conversa" abre o diálogo com a pasta sugerida já preenchida;
  - sem conversas → `EmptyState`.
- [x] Falha; implementar; `bun run verify` e `bun run build` verdes. (Sem `test:rls`, que precisa do `.env.local` e não roda nesta máquina; a T3 não mexe em banco.)
- [ ] Fumaça: `/projetos/<id>` continua `200` para a `teste-colaborador`, sem a aba. (Roda no CI: precisa de servidor e das contas de teste.)
- [x] Commit: `feat(conversas): aba Conversas no processo`.

### Task 4: Esqueleto e peças puras do serviço

**Files:**
- Create em `runner/`:
  - `package.json`: dependências `@supabase/supabase-js`, na mesma versão da raiz, e `@anthropic-ai/claude-agent-sdk`, na versão provada na T0;
  - `tsconfig.json`: `types: ["bun"]` e `paths` para `../src/lib/supabase/database.types.ts`;
  - `README.md`;
  - em `src/`: `config.ts`, `pasta.ts`, `cerca.ts`, `texto.ts` e `instrucoes.ts`, cada um com o seu `.test.ts`.
- Modify: `tsconfig.json`, `eslint.config.mjs`, `.dockerignore` e `.github/workflows/ci.yml` (passo `cd runner && bun install --frozen-lockfile && bun x tsc --noEmit && bun test`; `runner/bun.lock` vai no commit)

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
  - `INSTRUCOES_DA_DULI`: a pasta do cliente é `cliente/`; `Glob` e `Grep` sempre com `path: "cliente"` (sem isso não acham nada, T0); criar só em `cliente/_Claude/`; nunca alterar nem apagar originais; responder em português; escrever `.md` (o Word sai sozinho).

- [x] **Vermelho:**
  - `config`: chave de API → lança; sem `ROBO_SENHA` → "Falta ROBO_SENHA."; os padrões vêm certos.
  - `acharPasta`:
    - nome em uma pasta → `"1. Em Andamento/Fulano"`;
    - em nenhuma → a frase com as quatro pastas;
    - em duas → a frase com as duas;
    - `"fulano"` não acha `"Fulano"`.
  - `acharPasta` acha `"José"` escrito em NFD quando a pasta está em NFC, e devolve em `relativo` o nome **como está no disco**.
  - `acharPasta` com a pasta do cliente contendo só `_Claude` → a frase da D19.
  - `validarNome` recusa `".."`, `"a/b"`, `"a\\b"`, `"   "`, `" Fulano"` e nome com caractere de controle.
  - `decidir` (o adaptador que resolve caminhos é testado junto, com pastas e atalhos de verdade num diretório temporário):
    - `Read`:
      - dentro do cliente → allow;
      - `../outro-cliente/x.pdf` → deny;
      - `~/.claude/.credentials.json`, `~/.config/rclone/rclone.conf` e o arquivo de ambiente → deny;
      - atalho dentro do cliente apontando para fora → deny;
      - arquivo de uma pasta de skill → allow.
    - `Glob` e `Grep`:
      - sem `path` → vale como o `cwd`, allow;
      - `Glob` com `pattern` absoluto ou com `..` → deny;
      - `Grep` com `glob: "../**"` → deny;
      - `Grep` com `pattern: "Prong I.."` (expressão regular) → allow.
    - `Write`:
      - em `cliente/_Claude/x.md` → allow;
      - em `cliente/_Claude/sub/x.md` com a `_Claude` ainda inexistente → allow;
      - em `cliente/x.md` → deny;
      - em `cliente/_Claude/../x.md` → deny.
    - `Edit` de um original → deny.
    - `WebFetch`:
      - `http://localhost:3000`, `http://127.0.0.1`, `http://10.0.0.1`, `http://169.254.169.254`, `http://[::1]`, `http://[::ffff:127.0.0.1]`, `http://0.0.0.0`, `http://2130706433`, `http://0177.0.0.1` e `http://localtest.me` → deny (o resolvedor de DNS é falso no teste);
      - `file:///etc/hostname` e `ftp://…` → deny;
      - uma URL pública → allow.
    - `Bash`, `Agent`, `mcp__qualquer__coisa` e ferramenta desconhecida → deny.
    - O adaptador do gancho: resolvedor que lança → deny; entrada com `file_path` que não é texto → deny; a saída tem a forma `{ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason } }`.
    - `WebSearch` → allow.
  - `novoAcumulador`, alimentado com as mensagens reais do `PROVAS.md`, emite a sessão, o texto crescente e o `fim`. `result` com erro emite `erro`, inclusive `subtype: 'success'` com `is_error: true`. Dois blocos de texto saem separados por uma linha em branco, e o texto de subagente (`parent_tool_use_id` preenchido) não entra. Só conta `delta.type === "text_delta"`: `thinking_delta` e `signature_delta` também chegam como `content_block_delta` (T0). A sessão inexistente da D17 é reconhecida pela exceção "No conversation found with session ID" ou pelo `result` com `error_during_execution` e `num_turns: 0`.
- [x] `cd runner && bun install && bun test`: falha. Implementar. `bun test` e `bun x tsc --noEmit` verdes. Na raiz, `bun run verify` verde. (Na T4: na raiz rodaram tipos, lint e `bun run test`; o `test:rls` fica para o CI, porque a T4 não mexe em banco. Ajustes à realidade: o `resolver` e o adaptador `criarCerca`/`montarLimites` nasceram em `cerca.ts`, já que o teste deles é desta tarefa; o `acharPasta` recebe um terceiro argumento, `conteudoDe`, para a D19 sem listar todas as pastas; `ehSessaoInexistente` e `semSegredos` saíram como funções puras para a T5 usar.)
- [x] Commit: `feat(conversas): esqueleto e regras do serviço`.

### Task 5: O serviço respondendo

**Files:**
- Create em `runner/`:
  - em `src/`: `banco.ts`, `claude.ts`, `disco.ts`, `processar.ts`, `processar.test.ts` e `main.ts`;
  - `dulihub-conversas.service`: a unidade systemd, versionada.

**Interfaces:**
- **Produz:**
  - `banco.ts`:
    - `entrar(config)`, com `signInWithPassword`;
    - `reservarProxima()`: reserva de forma atômica a `user/pending` mais antiga (D15) e devolve a mensagem com `client_folder` e `claude_session_id` da conversa, ou `null`;
    - `marcarInterrompidas()`;
    - `sinalDeVida(versao)`;
    - `gravarResposta(...)`;
    - `gravarSessao(...)`.
  - `disco.ts`:
    - `listarStatus(espelho)`, por `readdir`;
    - `apontarAtalho(pastaDaConversa, alvo)`: cria ou troca o atalho `cliente`, de forma atômica;
    - `resolver(caminho, cwd)`: o caminho é normalizado a partir do `cwd` da sessão e passa pelo `realpath` do ancestral mais fundo que existe, com o resto acrescentado depois (D10).
  - `claude.ts`: `rodarClaude({ cwd, resume, mensagem, decidir, aoMensagem, limiteMs })`. Chama o `query()` com as opções da D12 (gancho e `canUseTool` com a mesma `decidir`), confere o `apiKeySource` (D16) e aborta no limite.
  - `processar(msg, deps)`, com `deps` trocáveis no teste. A mensagem `user` já chega `running` (D15):
    1. valida o nome e acha a pasta (erro → `error` com a frase, sem chamar o Claude);
    2. aponta o atalho;
    3. a resposta nasce `assistant/running`;
    4. roda o Claude, gravando o texto no máximo a cada 1 s, e o `session_id` quando chega. Sessão que não retoma → D17;
    5. a resposta termina `done` ou `error`, e a `user` vira `done`;
    6. dispara o sincronizador (D13);
    7. qualquer exceção em qualquer passo → `user` e resposta como `error`, e o laço segue.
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

- [x] **Vermelho**, `processar.test.ts`, com dependências falsas que registram a ordem das chamadas:
  - caminho feliz:
    - `user` → `running`;
    - resposta `running` com o texto crescente e depois `done`;
    - o `session_id` vai para a conversa;
    - a ordem é `apontarAtalho` → `rodarClaude` → sincronizador;
  - pasta não encontrada → `error` com a frase, e `rodarClaude` e o sincronizador não são chamados;
  - `rodarClaude` estoura o limite → `error` com a frase dos 30 minutos, e o sincronizador é chamado assim mesmo;
  - o Claude devolve `result` com erro → `error` com a mensagem dele;
  - retomada: com `claude_session_id: "abc"`, o `resume` é `"abc"` e o `cwd` é o mesmo de antes, mesmo com o cliente em outra pasta de status;
  - a `decidir` passada ao Claude usa os limites da pasta real do cliente;
  - `resume` com sessão inexistente → `claude_session_id` limpo, sessão nova e o aviso da D17 no começo da resposta;
  - `accountInfo()` com `apiProvider` diferente de `'firstParty'`, ou sem `subscriptionType` → `error` com a frase da D16, e o serviço para;
  - `env` passado ao Claude sem `ROBO_SENHA` nem `SUPABASE_*`, e com `HOME` e `PATH`;
  - `apontarAtalho` lança → `user` e resposta como `error`, e a mensagem seguinte é atendida (a fila não trava);
  - `reservarProxima` com a mensagem já reservada por outro → `null`, e nada é respondido duas vezes.
- [x] Falha; implementar. `bun test` e `bun x tsc --noEmit` verdes. (Ajustes à realidade: o `resolver` ficou em `cerca.ts`, da T4, e o `disco.ts` tem só `listarStatus`, `conteudoDe` e `apontarAtalho`; a montagem do plugin da D12 nasceu em `plugin.ts`, com teste; o `rodarClaude` recebe os `limites` e monta a cerca com `criarCerca`, e confere o `accountInfo()` (D16), não o `apiKeySource`; `banco.test.ts` e `claude.test.ts` cobrem a reserva da D15, as colunas de cada escrita e as opções da D12, com cliente e `query()` falsos. Erro de pergunta sem resposta vai na própria pergunta; com resposta, a frase fica só na resposta, para não aparecer duas vezes. O serviço sai com 78 quando não deve voltar sozinho, e a unidade tem `RestartPreventExitStatus=78` e `KillMode=mixed`, para o `SIGTERM` não matar o Claude antes dos 25 s.)
- [ ] Prova local com o robô de teste *(fica para a T6, com o robô de produção: a senha do robô de teste não está nesta máquina, só nos segredos do GitHub)*:
  - criar pela tela, como `teste-parceiro`, uma conversa com uma pasta do espelho;
  - rodar `bun src/main.ts`;
  - esperado: a resposta aparece aos poucos, e `_Claude/*.md` e `.docx` chegam ao OneDrive depois do sincronizador;
  - matar o serviço no meio e subir de novo; esperado: "Resposta interrompida — envie de novo."
- [x] Commit: `feat(conversas): serviço responde as conversas`.

### Task 6: Ligar e provar o critério de aceite

Passos do Renato, guiados. Nenhum segredo passa pelo repositório nem por esta conversa.

- [x] No Supabase: criar o usuário do robô de produção (Auth, Auto Confirm) e, no SQL Editor, `insert into claude_runner_grants (owner_id, runner_user_id)` com o id do Renato e o do robô.
- [x] Na VPS:
  - clonar o repositório em `~/servicos/dulihub`;
  - criar o arquivo de ambiente da D14 com `chmod 600` (o Renato digita a senha do robô no terminal, não aqui);
  - pôr `"cleanupPeriodDays": 3650` em `~/.claude/settings.json` (D17), sem `permissions.allow` nem `defaultMode` ali;
  - instalar a unidade e `systemctl --user enable --now dulihub-conversas`.
- [x] Publicar versão nova é à mão: `git pull` em `~/servicos/dulihub` e `systemctl --user restart dulihub-conversas`. Fica no `runner/README.md`.
- [ ] **Critério de aceite**, pelo celular e com o PC desligado: *(22 a 24/dez: "Claude ligado", conversa nova, resposta aos poucos e formatada conferidos pelo Renato; faltam o teste pelo celular com o PC desligado, o arquivo em `_Claude` no OneDrive e a memória no dia seguinte)*
  - abrir um processo de NIW e ver "Claude ligado";
  - criar uma nova conversa com a pasta do cliente;
  - perguntar "quais evidências temos para o prong I?" e ver a resposta chegar aos poucos;
  - pedir "salve um resumo em arquivo" e ver `.md` e `.docx` em `_Claude` no OneDrive depois da sincronização seguinte;
  - no dia seguinte, mandar outra mensagem e ver que ele lembra a primeira.
- [ ] Antimetas:
  - nenhum uso de API paga no dia em console.anthropic.com;
  - nenhum arquivo fora de `_Claude` alterado no OneDrive;
  - `journalctl --user -u dulihub-conversas` sem recusa inesperada da cerca.

### Task 7: Documentação e revisão

- [x] `docs/spec.md`:
  - §7.18, Conversas com o Claude: requisitos com ID, P0/P1 e critério de aceite;
  - §12.1: o serviço `dulihub-conversas`, o espelho e o sincronizador;
  - §12.2: o robô fala com o Supabase só pela RLS;
  - §12.5: Claude Code e OneDrive como sistemas de fora;
  - §12.7 e §12.8: publicação à mão e o que fazer se o serviço cair.
- [x] `docs/banco.md`: as quatro tabelas, as funções `private.*`, os gatilhos e as policies.
- [x] `AGENTS.md`:
  - exceção ao offline (a aba Conversas precisa de internet);
  - tabelas sem `organization_id` (`claude_runner_*`);
  - o robô como único usuário fora de organização;
  - arquivo de cliente nesta VPS (o espelho inteiro, protegido pelo disco da VPS e pela cerca do `canUseTool`);
  - `runner/` fora da montagem do app.
- [x] Spec de desenho, linha da LGPD: os arquivos de clientes ficam nesta VPS **de forma permanente**, num espelho de todas as pastas. As conversas e as cópias de arquivo que o Claude Code guarda ficam em `~/.claude` por 10 anos (D17).
- [x] `runner/README.md`: não editar arquivos de `_Claude` pelo OneDrive enquanto o Claude estiver respondendo naquele cliente. Um arquivo apagado lá dentro pelo OneDrive volta, porque a cópia local sobe de novo. Para apagar, peça ao Claude.
- [x] `docs/plano.md`: o que está no ar.
- [x] `superpowers:requesting-code-review` sobre o intervalo de commits, com a spec de desenho como requisito. Crítico e Importante corrigidos; achado recusado registrado com o motivo.
- [x] Commit: `docs(conversas): spec, banco, AGENTS e plano`.

---

## Revisão de 19/dez/2026 (antes de executar)

Revisão do plano e do sincronizador em `superpowers:requesting-code-review`.

**Já corrigido no sincronizador em produção** (`~/.local/share/clientes-duli/sincronizar.sh`, fora do repositório). Testado contra um OneDrive falso, com os casos abaixo.

| Achado | Correção |
|---|---|
| C3: imagem no `.md` com caminho de arquivo (`![x](/caminho)`) embutia o arquivo no Word que sobe ao OneDrive | `pandoc --sandbox` |
| I1: cliente que muda de status deixava uma pasta fantasma aqui, que o serviço veria "em dois lugares", e a `_Claude` não subia | A `_Claude` sobe para o lugar novo, é copiada para lá aqui também, e a pasta antiga é apagada daqui quando só restar a `_Claude` |
| I6: o `grep -q` num cano com `pipefail` pulava subidas; um erro de subida parava o espelho inteiro | Listagem lida numa variável; erro num cliente não para os outros |
| I7: uma edição do Renato na `_Claude` pelo OneDrive seria sobrescrita | Passo 0 traz as `_Claude` do OneDrive antes (`copy --update`) |

**Levado ao plano:**

| Achado | Onde entrou |
|---|---|
| C1: `canUseTool` sozinho não é cerca | D10 |
| C2: conectores do claude.ai | D12 e T0 |
| I2: buracos na `decidir` | Regra da D10 e testes da T4 |
| I3: `Glob`/`Grep` só por meio do `Bash` | D12 e T0 |
| I4: sessões apagadas em 30 dias | D17 |
| I5: prazo da subida | D13 e T6 |
| I8: pasta da conversa não podia mudar | D18, T1 e T3 |
| I9: reserva da mensagem | D15 e T5 |
| I10: segunda trava contra a API paga | D16 |
| Menores | D3, D6, D11, policies e grants da T1, linha da LGPD na T7 |

**Fora do escopo, com o motivo do revisor:**
- Termos de uso de um serviço automático no plano Max: já registrado na spec.
- Exfiltração dos dados do **próprio** cliente por prompt injection: aceita pelo Renato na spec.
- Disputa de limite com o painel Plural na mesma conta: vira mensagem de erro, sem perder o texto.

## Segunda revisão de 19/dez/2026

Revisor novo, sem ver a primeira revisão como ponto de partida. Ele testou o sincronizador em pastas descartáveis.

**Corrigido no sincronizador em produção.** O revisor reproduziu os problemas 1, 2 e 4. Refiz os sete cenários contra um OneDrive falso, todos certos, e uma rodada real também terminou sem erro.

| Achado | Correção |
|---|---|
| 1. Listagem que falhava virava "o cliente não está aqui". A `_Claude` de um cliente subia para **outro cliente de mesmo nome** em outro status | Cada status é listado uma vez por rodada. Status que falha deixa os clientes dele para a próxima rodada. Mudança de status só com a listagem completa e o nome em exatamente um outro status |
| 2. Falha de `mkdir`/`cp` parava a rodada inteira, inclusive a descida | Falha num cliente vira aviso, e a rodada segue |
| 3. Pasta antiga apagada podia levar arquivo que o serviço escreveu durante a rodada | Marca no começo da rodada; arquivo mais novo que ela segura a limpeza |
| 4. Depois de mudar de status, o cliente ficava "em dois lugares" por uma rodada inteira | A limpeza da pasta antiga foi para depois da descida, na mesma rodada |

**Levado ao plano:**

| Achado | Onde entrou |
|---|---|
| 5. Pasta só com `_Claude` | D19 e teste da T4 |
| 6. `cleanupPeriodDays` ignorado com `settingSources: []` | D17, D12 e T0 |
| 7. `env` substitui o ambiente | D12, com `disableClaudeAiConnectors` e teste da T5 |
| 8. Gancho deixava passar quando falhava | D10, T0 e T4 |
| 9. `apiKeySource` não distingue o plano da API paga | D16, T0 e T5 |
| 10. Endereços locais disfarçados no `WebFetch` | Regra da D10 e T4 |
| Menores | `Grep` por expressão regular, exceção do `Glob` sem caminho, testes de "0 linhas" na T1, gatilho por linha inteira, `is_error`, separação de blocos, `relativo` como no disco, `criar_conversa` atômica, `bun.lock`, prova de que o gancho vence regra e de plugins |

**Fora do escopo:** o revisor deixou para a T0 confirmar duas coisas que as definições de tipo não mostram:
- se o comando `!` das skills roda sem `Bash`;
- se as sessões do SDK fazem a limpeza na partida.

---

## Revisão final de 24/dez/2026 (T7)

Sobre `f755036..dd30dce`, só os caminhos da Conversas, com a spec de desenho
e este plano como requisito. Nenhum Crítico.

| # | Achado | O que foi feito |
|---|---|---|
| I1 | Pergunta podia ficar `running` para sempre (falha depois da reserva, ou na gravação final), contra a D15 | Corrigido, com teste: a reserva desfaz para `error` se a conversa não lê; depois de cada pergunta, o laço fecha o que ficou `running` naquela conversa |
| I2 | O README do serviço dizia que a `_Claude` nunca desce do OneDrive; o sincronizador traz, com `--update` | Corrigido: o README descreve as três etapas do sincronizador |
| M3 | AGENTS dizia que o runner não importa nada de `src/`; ele importa os tipos do banco | Corrigido no AGENTS |
| M4 | Nenhum teste vermelho para a `current_user_manages` do insert de conversa | Teste RLS novo: o dono, com robô, não cria conversa direto num processo de outra organização |
| M5 | A gestão só se confere ao criar a conversa | Registrado em `docs/banco.md` §2.8; quem corta o acesso é o vínculo do robô |
| M6 | A tela não diz qual pasta foi usada no achado tolerante | O `journalctl` diz; mostrar na tela fica em `docs/plano.md` |
| M7 | Fechar a pergunta falhando reescrevia a resposta `done` como erro | Corrigido, com teste |
| M8 | banco.md dizia que a conversa só nasce pelo `criar_conversa` | Corrigido: a policy de insert permite, a tela usa a função |
| M9 | `..` dentro de chaves passava pela cerca do `Glob` | Corrigido, com teste (`**/*.{pdf,docx}` continua valendo) |
| M10 | O script do sincronizador e as unidades não estão no repositório | Recusado por ora: registrado em `docs/plano.md` como pendência |

