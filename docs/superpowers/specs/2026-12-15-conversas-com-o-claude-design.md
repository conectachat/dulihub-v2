# Conversas com o Claude dentro do processo — desenho (15/dez)

## Por que

Hoje o Renato abre um **projeto no Claude chat para cada cliente** e trabalha
lá: lê as evidências, pede resumos, pesquisa na web argumentos para o proposed
endeavor e para os prongs I e III do NIW. O caso mora no DuliHub e a conversa
mora noutro lugar, sem ligação entre os dois, e o Claude chat não enxerga a
pasta de evidências do cliente — é preciso subir arquivo por arquivo.

O que ele quer: dentro de cada processo do DuliHub, uma aba **Conversas**,
com várias conversas, e o Claude lendo a pasta do cliente. De qualquer lugar,
inclusive pelo celular, a qualquer hora — como o Plural
(`github.com/Eagle-XP/plural`, privado), que inspirou a ideia. Construído do
zero, do jeito do DuliHub.

**Critério de aceite final:** pelo celular, com o PC dele desligado, o Renato
abre um processo de NIW, pergunta "quais evidências temos para o prong I?",
recebe a resposta aos poucos, pede um resumo salvo em arquivo, e encontra o
arquivo — em texto e em Word — na subpasta `_Claude` do cliente no OneDrive.

## Decisões do Renato

| Tema | Decisão |
|---|---|
| Cobrança | O **login da assinatura** do Renato, nunca a API paga por uso |
| Quem usa | Só o Renato |
| Onde roda | Na **VPS**, ligado 24h — não no PC. Funciona com o PC desligado |
| Arquivos | O Claude lê a pasta do cliente e **cria arquivos só em `_Claude`**. Nunca altera nem apaga os originais |
| Web | Pesquisa **e** abertura de páginas liberadas: é parte do trabalho (proposed endeavor, prongs I e III) |
| Cópia na VPS | Por cliente, vinda do OneDrive, apagada depois de **7 dias** sem conversa |
| Caminho de construção | **A** — serviço separado na VPS, com o banco como caixa de correio (abaixo) |
| Arquivos que o Claude cria | **Texto + Word automático**: o Claude escreve em Markdown e o serviço cria, ao lado, uma cópia `.docx` de cada `.md` novo ou alterado em `_Claude`. Sem layout próprio da Duli e sem PDF na Fase 1 |

As pastas dos clientes estão no **OneDrive pessoal** do Renato, em
`Duli Consulting/Clientes/`, dentro de `1. Em Andamento`, `2. Finalizados`,
`3. Suspenso` ou `4. Aguardando`. O cliente muda de pasta conforme o status.
Em 4/dez: 8,6 GB ao todo, 5,8 GB em "Em Andamento" (17 clientes, uns
340 MB por cliente).

## Abordagens

### Onde o Claude roda e como fala com o DuliHub

| | O que é | Troca |
|---|---|---|
| **A — serviço separado, banco como caixa de correio** (escolhida) | A tela grava a mensagem no Supabase. Um serviço novo no Easypanel (`claude-duli`) busca as pendentes, roda o Claude Code e grava a resposta aos poucos | Um serviço a mais para instalar. Em troca: segurança inteira na RLS, nada se perde se o serviço reiniciar (a mensagem espera), e publicar o app não corta resposta em andamento |
| B — dentro do app Next | O servidor do app roda o Claude | Cada publicação corta respostas; o container do app passaria a guardar documentos de cliente, o login da assinatura e o rclone |
| C — instalar o Plural | Usa o Plural e põe um link no processo | Dois sistemas, dois logins, dois bancos; não é "do jeito do DuliHub" |

### Como os arquivos chegam à VPS

| | O que é | Troca |
|---|---|---|
| **Cópia por cliente, com limpeza de 7 dias** (escolhida) | A cada mensagem, a VPS traz do OneDrive a pasta daquele cliente (só o que mudou) e, no fim, sobe só a `_Claude` | A primeira mensagem de um cliente "frio" espera o download. Só os clientes em uso ficam na VPS |
| Cópia completa sincronizada | Os 8,6 GB sempre na VPS | Todos os passaportes o tempo todo no servidor; sincronização constante |
| Ler do PC por túnel | O Claude na VPS lê o disco do PC | Exige o PC ligado — contradiz a decisão central |
| Ler o OneDrive pela internet, sem cópia | Arquivo a arquivo pelo conector | Lento, lê PDF pior, e as skills que esperam uma pasta não funcionam |

## Metas, não metas e antimetas

**Metas (Fase 1)**

- Aba Conversas no processo: lista, nova conversa, mensagens, resposta aos poucos.
- O Claude lê a pasta do cliente, pesquisa e abre páginas, cria em `_Claude`.
- Funciona do celular com o PC desligado.
- "Claude ligado / desligado" visível na aba.
- O "fio" da conversa continua: a segunda mensagem lembra a primeira, mesmo
  dias depois e depois da limpeza da cópia.

**Não metas (Fase 2 em diante)**

- Aprovar na tela antes de editar arquivo existente; skills que rodam
  programas (preencher PDF, Bash); Word com o layout da Duli e PDF — depende
  de rodar programas com os segredos do serviço protegidos.
- Anexar arquivo pelo celular; usar os arquivos da aba Documentos (Supabase).
- Instruções e memória por processo, editáveis na tela.
- Renomear e apagar conversa; botão "parar resposta".
- Outras pessoas da gestão, parceiros, outras organizações.

**Antimetas — se acontecer, falhou mesmo "funcionando"**

- Qualquer cobrança na API paga (`ANTHROPIC_API_KEY`).
- Arquivo original do cliente alterado ou apagado no OneDrive.
- Outra pessoa — gestão, equipe, parceiro — lendo as conversas do Renato.
- Uma falha no serviço `claude-duli` dar acesso a clientes, financeiro ou
  qualquer tabela além das conversas.
- Conversa sumindo, ou o Claude "esquecendo" a conversa depois da limpeza.

## Restrições

| Restrição | De onde vem |
|---|---|
| Nenhuma chave mestra (service role) em serviço | spec §12.2 |
| Toda tabela nova com RLS e policy na mesma migration; teste RLS vermelho antes | AGENTS.md |
| `organization_id` herdado do registro-pai (o processo) | AGENTS.md |
| Chaves estrangeiras compostas `(id, organization_id)` | AGENTS.md |
| Migration + `database.types.ts` no mesmo commit; não há banco de teste | AGENTS.md, spec §12.6 |
| Nada da montagem do app importa de fora de `src/`; a VPS monta o app sem `tests/`, `docs/` etc. | AGENTS.md (`contexto-do-docker.test.ts`) |
| Login da assinatura só para uso pessoal do Renato: a Anthropic não permite oferecê-lo a terceiros sem aprovação | página do Agent SDK |
| `bun`, nunca `npm` | AGENTS.md |

## O que o Renato vê

Na página do processo (`src/app/(app)/projetos/[id]/page.tsx`), uma quarta aba
em `AbasNaUrl`, **Conversas**, só para quem é da gestão (`ehDaGestao`) **e tem
um robô autorizado** (linha em `claude_runner_grants`) — na prática, só o
Renato. Outro da gestão não vê a aba: sem robô, as mensagens dele nunca
seriam respondidas. As policies de criação exigem as duas coisas.

```
Etapas (3/8)   Documentos (5/12)   Observações   Conversas
───────────────────────────────────────────────────────────
● Claude ligado                            [+ Nova conversa]

Conversas            │  Evidências do prong I
─────────────────────│───────────────────────────────────────
Evidências do prong I│  Você: quais evidências temos para o
Resumo do CV    12/12│  prong I?
                     │
                     │  Claude: Na pasta encontrei 3 grupos…
                     │  (escrevendo…)
                     │
                     │  [ Escreva…                    ] [Enviar]
```

No celular, uma coluna: a lista, e ao tocar, a conversa.

| Situação | O que aparece |
|---|---|
| Nova conversa | Pede o **nome da pasta do cliente** (ex.: `Fulano de Tal`), já preenchido com o da última conversa do mesmo processo. Título = começo da primeira mensagem |
| Claude desligado (sem sinal há mais de 90 s) | "Claude desligado — a mensagem fica guardada e será respondida quando ele voltar." O envio continua permitido |
| Esperando na fila | "Na fila…" |
| Baixando a pasta | "Trazendo a pasta do cliente…" |
| Respondendo | O texto cresce a cada ~1 s |
| Pasta não encontrada ou encontrada em dois lugares | Erro na própria mensagem, com a frase do motivo e as pastas onde procurou |
| Sem internet no aparelho | "Conversas precisam de internet." |

## As peças

### 1. Banco — migration `0079_conversas.sql`

| Tabela | Colunas principais | Quem lê / grava |
|---|---|---|
| `conversations` | `id`, `organization_id`, `project_id` (FK composta para `projects`), `user_id` (dono, padrão `auth.uid()`), `title`, `client_folder` (só o nome da pasta, sem caminho), `claude_session_id`, `created_at`, `updated_at` | Dono: lê e cria (só se for da gestão da organização do processo **e** tiver linha em `claude_runner_grants`). Robô autorizado pelo dono: lê e grava só `claude_session_id` e `updated_at` |
| `conversation_messages` | `id`, `conversation_id`, `organization_id` (FK composta), `role` (`user`/`assistant`), `text`, `status` (`pending`/`running`/`done`/`error`), `error`, `created_at`, `updated_at` | Dono: lê e cria mensagem `user`. Robô autorizado: lê, muda o `status` da `user`, cria e atualiza a `assistant` |
| `claude_runner_grants` | `owner_id`, `runner_user_id` | Ninguém grava pela API: criada **à mão no SQL Editor** uma vez. O dono lê a dele |
| `claude_runner_status` | `runner_user_id` (pk), `last_seen_at`, `version` | Robô grava a própria; o dono lê a do seu robô |

**O robô.** Um usuário do Supabase Auth criado à mão, **sem associação a
nenhuma organização**. Por isso a RLS de todas as outras tabelas já não lhe
mostra nada — clientes, financeiro, processos. O único caminho dele é o
`claude_runner_grants`: "o Renato autoriza este robô a ler e responder as
conversas **dele**". Revogar = apagar a linha ou bloquear o usuário.

**Por que `client_folder` mora na conversa, e não no processo:** o robô nunca
lê `projects`. Se morasse no processo, ele precisaria de acesso a processos.

**Nota para o AGENTS.md:** `claude_runner_grants` e `claude_runner_status` não
têm `organization_id` — não são dado de negócio, são a ligação de uma pessoa
com o seu serviço. Fica registrado como exceção, como `profiles`.

**Teste RLS novo** (`tests/rls/conversas.test.ts`), vermelho antes:

| Quem | Deve |
|---|---|
| Dono (gestão) | ver e criar as próprias conversas e mensagens |
| Outro da gestão da mesma organização | **não** ver as conversas do dono; **não** criar conversa (não tem robô) |
| Equipe comum (staff) | não ver nem criar |
| Outra organização | não ver |
| Robô autorizado | ver as conversas do dono, criar a resposta, atualizar status e sessão |
| Robô autorizado | **não** ver `people`, `projects`, `installments` nem conversas de quem não o autorizou |
| Robô autorizado | **não** mudar `user_id`, `organization_id`, `client_folder` nem o texto da mensagem do dono |

### 2. Tela

- `src/features/conversas/`: `actions.ts` (criar conversa, enviar mensagem,
  com `ActionState`/`gravou()`), `queries.ts`, `regras.ts` (ligado/desligado,
  título a partir da mensagem), `components/`.
- A página do processo é de servidor e não migrada: a lista inicial vem do
  servidor. **Enquanto há mensagem `pending` ou `running`**, o componente relê
  a conversa pelo cliente de navegador a cada ~1 s e para quando termina.
  Comentário no código: `shortcut: releitura a cada 1 s, trocar pelo canal em
  tempo real das Observações se pesar`.
- Exceção ao offline registrada no AGENTS.md, como os anexos de parcela: a aba
  precisa de internet.

### 3. Serviço `claude-duli` na VPS

Código em `runner/` na raiz do repositório, com `Dockerfile` próprio, rodando
com `bun`. Fica de fora da montagem do app (`.dockerignore` do app e o
`tsconfig` do app não o incluem). Serviço novo no projeto `dulihub` do
Easypanel.

| Peça | Como |
|---|---|
| Claude Code | Instalador nativo no container (se atualiza sozinho). Login: `CLAUDE_CODE_OAUTH_TOKEN`, gerado uma vez pelo Renato com `claude setup-token` |
| Trava de cobrança | Se `ANTHROPIC_API_KEY` existir no ambiente, o serviço **se recusa a iniciar** |
| Login no DuliHub | E-mail e senha do robô; chave pública do Supabase. Nunca a chave mestra |
| OneDrive | `rclone`, configurado uma vez pelo Renato no PC (`rclone config`, OneDrive pessoal) e a configuração colada no Ambiente do Easypanel. O rclone renova o acesso sozinho |
| Disco permanente 1: `/data/clientes/<pasta>` | A cópia dos clientes em uso. Caminho **não** depende do status: o cliente mudar de "Em Andamento" para "Finalizados" não muda a pasta local |
| Disco permanente 2: `~/.claude` | Os "fios" das conversas (sessões do Claude Code), as skills e plugins instalados. Sobrevive a reinício e à limpeza |
| Sinal de vida | Grava `claude_runner_status.last_seen_at` a cada 30 s |
| Publicação (decisão do construtor) | **Sem publicação automática** no serviço `claude-duli`: o Easypanel publica o app a cada `push`, e isso reiniciaria o serviço e cortaria a resposta em andamento. O `claude-duli` é publicado à mão no Easypanel, só quando `runner/` mudar. Entra em §12.7 e §12.8. Ao receber o sinal de parar, para de pegar mensagens novas |
| Validade do "fio" (decisão do construtor) | O Claude Code apaga sessões com mais de 30 dias por padrão; `cleanupPeriodDays` vai para um valor alto nas configurações do container, para a conversa continuar depois de meses |

**Para cada mensagem pendente** (uma de cada vez, a mais antiga primeiro):

1. Marca a mensagem do Renato `running`; cria a resposta `assistant` vazia,
   `running`.
2. **Acha a pasta**: lista as quatro pastas de status no OneDrive e procura
   `client_folder` pelo nome exato. Zero ou mais de uma → `error`, com a frase
   do motivo e onde procurou.
3. **Traz a pasta**: `rclone sync` do OneDrive para `/data/clientes/<pasta>`.
   Isso também desfaz qualquer coisa que tenha sido alterada localmente fora
   de `_Claude` — a segunda trava dos originais.
4. **Roda o Claude** dentro de `/data/clientes/<pasta>`, com saída em
   stream-json, `--resume <claude_session_id>` quando houver, e:
   - permitido: `Read`, `Glob`, `Grep`, `WebSearch`, `WebFetch`, `Skill`,
     `Write(./_Claude/**)`;
   - proibido explicitamente: `Bash`, `Edit`, `NotebookEdit` (proibido vence
     permitido);
   - instruções da Duli acrescentadas ao sistema: responder em português, a
     pasta é de um cliente da Duli, o que criar vai em `_Claude/`, nunca mexer
     nos originais.
5. Grava o `session_id` na conversa; grava o texto parcial na resposta a cada
   ~1 s; no fim, `done` (ou `error` com a frase). Limite de 30 minutos por
   resposta; passou, encerra e marca `error`.
6. **Word automático**: cada `.md` novo ou alterado em `_Claude` nesta
   resposta ganha ao lado um `.docx` de mesmo nome, convertido pelo `pandoc`
   instalado no container (o serviço converte, não o Claude — ele continua
   sem rodar programas). Falha na conversão não derruba a resposta: o `.md`
   fica, e a resposta ganha um aviso.
7. **Sobe a `_Claude`**: `rclone copy` de `/data/clientes/<pasta>/_Claude`
   para a mesma subpasta no OneDrive. **Nada mais sobe, nunca.** Se a subida
   falhar, a mensagem vira `error` e a próxima mensagem desse cliente **não**
   roda o passo 3 antes de subir de novo — o sync não pode apagar o que ainda
   não subiu.
8. Grava a data de último uso do cliente (para a limpeza).

**Limpeza**, uma vez por dia (04:30 UTC): apaga `/data/clientes/<pasta>` dos
clientes sem mensagem há mais de 7 dias e sem resposta em andamento. Não toca
em `~/.claude`, então o fio continua — o `--resume` depende só do caminho
`/data/clientes/<pasta>`, que volta igual no próximo download. Entra em §12.5
como tarefa agendada (onde roda, horário, quem fica sabendo).

**Se o serviço reiniciar no meio de uma resposta**: ao subir, toda mensagem
`running` vira `error` ("interrompida — envie de novo"). Sem retomada
automática na Fase 1.

## LGPD e segurança

| Ponto | Como fica |
|---|---|
| Documentos do cliente na VPS | ~~Só dos clientes com conversa nos últimos 7 dias~~ — mudou em 19/dez: **todos, de forma permanente**, no espelho do OneDrive (ver "LGPD, como ficou", no fim) |
| Documentos enviados à Anthropic | Já é o caso hoje, no Claude chat. Sem mudança de natureza |
| Texto malicioso num documento mandando o Claude abrir um link com dados | **Risco aceito pelo Renato** (15/dez): a web é parte do trabalho. Atenuante: o Claude não roda comandos e só escreve em `_Claude` |
| Segredos (token do Claude, senha do robô, rclone) | ~~Só no Ambiente do serviço `claude-duli` no Easypanel~~ — desde 19/dez, só na VPS: o login do Claude em `~/.claude`, o do OneDrive no `rclone` e o robô em `~/.config/dulihub-conversas/ambiente` (`chmod 600`); nunca no repositório |
| Robô comprometido | Alcança só as conversas do Renato e a `_Claude` no OneDrive. Bloquear o usuário no Supabase corta tudo |

## Documentação a atualizar no fim

`docs/spec.md` (seção nova 7.18 com os requisitos, §12.1, §12.2, §12.5),
`docs/banco.md`, `AGENTS.md` (exceção ao offline; tabelas sem
`organization_id`; o robô como único usuário fora de organização; arquivos de
cliente na VPS), `docs/plano.md`.

## A confirmar na construção

| Item | Se não der certo |
|---|---|
| `Write(./_Claude/**)` limita mesmo a escrita a essa subpasta no `claude -p` | Um gancho (hook) no container recusando escrita fora dela. A segunda trava (só `_Claude` sobe) continua valendo de qualquer jeito |
| As skills de plugin do Renato (NIW, EB-1, vera-*) instalam num servidor sem navegador | Copiar as pastas das skills para `~/.claude/skills` no disco permanente |
| Memória e disco livres na VPS da Hostinger | Ajustar o tamanho do plano antes de ligar |
| O rclone lê bem o OneDrive pessoal com nomes com acento e espaço | — (é o caso comum do rclone) |

## Deixado ao construtor

Nomes exatos de colunas e funções além dos acima; como a policy limita as
colunas que o robô pode mudar (gatilho ou `grant` por coluna); o formato
interno do parser de stream-json; o intervalo exato de releitura na tela; o
modelo do Claude (o padrão do Claude Code, salvo pedido do Renato).

---

## Atualização de 19/dez/2026 — versão enxuta

O Renato confirmou o objetivo: montar o caso inteiro dentro do DuliHub, sem ir e voltar do Claude desktop. A tela, o banco e o robô ficam como desenhados acima. Muda onde e como o Claude roda:

| Antes | Agora |
|---|---|
| Serviço `claude-duli` em container no Easypanel | Serviço `dulihub-conversas` direto na VPS (systemd do usuário), onde o Claude já está logado no plano Max |
| `rclone` traz a pasta do cliente a cada mensagem e limpa depois de 7 dias | O Claude lê o espelho local do OneDrive (`~/projetos/clientes-duli/Clientes`), que o sincronizador `clientes-duli-sync` atualiza a cada 10 min |
| O serviço converte para Word e sobe a `_Claude` | O sincronizador faz os dois; o serviço só o dispara ao terminar a resposta |
| `claude -p` com stream-json | Agent SDK (`query()`), com `canUseTool` restringindo leitura à pasta do cliente e escrita a `_Claude` |
| Estágio "Trazendo a pasta do cliente…" | Sai: a pasta já está no disco. A tela mostra "Na fila…" e "Respondendo…" |

Consequência aceita: a pasta do cliente pode estar até 10 min atrás do OneDrive.

**LGPD, como ficou (substitui a linha "Documentos do cliente na VPS" da tabela
acima):** os arquivos de **todos** os clientes ficam nesta VPS **de forma
permanente**, no espelho de todas as pastas do OneDrive, e não só dos clientes
com conversa nos últimos 7 dias; não há limpeza. A proteção é o disco da VPS e
a cerca do serviço (o Claude lê só a pasta do cliente da conversa e escreve só
em `_Claude`). As conversas e as cópias de arquivo que o Claude Code guarda
ficam em `~/.claude` por **10 anos** (`cleanupPeriodDays: 3650`, D17).
Registrado também em `docs/spec.md` §8 e no `AGENTS.md`. Plano: `docs/superpowers/plans/2026-12-15-conversas-com-o-claude.md`.
