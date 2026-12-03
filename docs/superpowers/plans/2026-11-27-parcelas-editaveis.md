# Parcelas editáveis na cobrança — Plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans. Passos com checkbox (`- [ ]`). TDD: teste vermelho visto antes do código.

**Objetivo:** a cobrança do Financeiro nasce e se corrige por uma tabela de parcelas (valor, vencimento e forma por parcela), com o total fixo, gravada tudo-ou-nada no banco, e toda alteração em cobrança e parcela fica registrada com quem fez.

**Arquitetura:** duas funções novas no banco (`criar_cobranca`, `reprogramar_cobranca`, `security invoker`) recebem o plano inteiro e gravam numa transação; a fila sobe um passo `rpc` só, e a `sobreposicao.ts` mostra o efeito enquanto ele espera. O registro de alterações é uma tabela alimentada por gatilho em `receivables` e `installments`. Uma tabela de parcelas só, usada na criação e na edição.

**Tech stack:** Next.js 16, Supabase (Postgres, RLS, PostgREST), Dexie (espelho e fila), bun, vitest, @testing-library.

**Spec:** `docs/superpowers/specs/2026-11-27-parcelas-editaveis-design.md` (aprovada pelo Renato em 27/nov, revista contra o código). Ler antes de começar: as frases, as regras de parcela paga e os critérios de aceite 1 a 18 estão lá.

## Decisões deste plano

| # | Decisão | Por quê |
|---|---|---|
| D1 | A spec fala numa "0074" e numa "0075". Aqui viram migrations por tarefa de banco; **as reais**: `0074_registro_de_alteracoes`, `0075_registro_quem_fez` (e-mail em vez de nome, `seq`, privilégios do service_role), `0076_criar_cobranca`, `0077_reprogramar_cobranca`, `0078_reprogramar_removidas_antes`. O fechamento da porta lateral (a "0075" da spec) fica com o próximo número livre, **na entrega seguinte**, fora deste plano | O banco é um só (produção) e cada tarefa aplica a sua para os testes de RLS rodarem; um arquivo por aplicação é a regra do `supabase/migrations/README.md` |
| D2 | **Conferir o número livre antes de criar cada migration** (`ls supabase/migrations`). Em 27/nov há uma `0073_leads_de_teste.sql` de outro trabalho, ainda sem commit; se ela não estiver no `main`, não commitar nada que dependa dela e não mexer nos arquivos dela | Outro trabalho em andamento no mesmo repositório |
| D3 | O aparelho põe `organization_id` (a organização **da pessoa**, lida do espelho) em `p_cobranca` e em cada objeto de `p_parcelas`. **As funções ignoram essas chaves** e tiram a organização da pessoa (cobrança) ou da cobrança (parcela). Servem só à sobreposição | A `sobrepor` é pura e só vê a tabela que está montando; sem a organização no passo, a linha inventada sairia sem ela (achado 3 da revisão). Ignorada no banco, não abre porta: o I24 continua fechado |
| D4 | `FormDialog` ganha a prop opcional `podeSalvar?: boolean` (padrão `true`); falsa, o botão de salvar fica desabilitado. A tabela fica no estado do pai do `FormDialog` | A spec pede "Criar cobrança"/"Salvar" desabilitados com a soma aberta; hoje o filho não consegue travar o botão (o `exigeFormaValida` da forma contorna isso). A ação continua conferindo pelo schema, como rede de segurança |
| D5 | A tabela nova mora em `src/components/tabela-de-parcelas.tsx`, com o estado puro em `src/lib/plano-de-parcelas.ts` | Usada na criação e na edição (`AGENTS.md`: uma tela não reimplementa a outra); a regra pura testa sem React |
| D6 | O gatilho do registro e as funções de leitura dele são `security definer` em `private`, como `private.marcar_lapide` | Ninguém tem policy de `insert` na `receivable_changes`; só o gatilho escreve. Não é porta para `anon` (a regra do `AGENTS.md` é sobre `public`) |
| D7 | Tipo novo da linha do tempo: `parcelas_alteradas`, rótulo "Parcelas", ícone `ListOrdered` (lucide) | O padrão do `vencimento_alterado` (D2 do plano de 24/nov) |
| D8 | "Alterações" abre uma janela que lê `receivable_changes` do servidor, só com internet; sem rede, o botão mostra "Alterações precisam de internet." | Como os anexos (`cobrancas.tsx`); a tabela não entra no espelho |

## Restrições globais

- `bun`, nunca `npm`; nunca ler `.env.local`; nunca `--no-verify`. Commit sem perguntar; **o push é do Renato**, um push só no fim.
- Migration aplicada pelo conector do Supabase (`apply_migration`) no projeto `xigmtofpmfqeehhcdasf`, arquivo no mesmo commit, e `database.types.ts` regenerado (`generate_typescript_types`) no mesmo commit.
- Toda migration que mexe em policy entra com o teste de RLS correspondente, vermelho antes. Testes de RLS só nas organizações de teste; quem cria, apaga em `finally`.
- As migrations desta entrega são **compatíveis com o código no ar**: nada que o app de hoje grava pode passar a ser recusado (gatilho do registro não recusa nada; o `unique` adiável continua imediato fora das funções).
- Valores: `numeric(14,2)`; no aparelho, conta em centavos (`emCentavos`/`emMoeda`, `lib/totals.ts`); entrada pelo `parseMoney` (`lib/numbers.ts`).
- Frases exatas (tela e banco iguais):
  - "Faltam ‹valor›" / "Sobram ‹valor›" / "Soma ‹soma› de ‹total› ✓" (valores por `formatarMoeda`)
  - "Ajustar na última parcela" · "Dividir igual de novo" · "As mudanças nas parcelas se perdem." · "+ Adicionar parcela"
  - "Editar parcelas" · "Mudar o total" · "antes: ‹valor›" · "Alterações"
  - "A parcela ‹n› já foi paga. Mudar o valor dela muda o recebido de ‹mês›." (mês por extenso, minúsculo: "novembro")
  - "A parcela ‹n› já foi paga — desfaça a baixa antes de removê-la."
  - "Desfaça a baixa antes de remover." · "Remova os anexos antes."
  - "A soma das parcelas precisa fechar com o total." · "Informe um valor maior que zero." · "Valor com mais de dois decimais." · "A cobrança precisa de ao menos uma parcela." · "No máximo 36 parcelas." · "Parcela paga não muda de vencimento."
  - Atividade: "Parcelas de ‹cobrança› alteradas: ‹mudanças separadas por "; "›." — cada mudança como na spec §3 ("parcela 1 de R$ 15.500,00 para R$ 16.000,00"; "parcela 2 de R$ 15.500,00 Pix para R$ 15.000,00 Cartão"; "total de R$ 31.000,00 para R$ 32.000,00"; "parcela 3 incluída: R$ 1.000,00 Pix em 10/01/2027"; "parcela 3 removida")
- `bun run verify` antes de cada commit.

## Foco da revisão

1. **Valor digitado do jeito brasileiro** na linha ("16.000", "16.000,50", "16000,5") vira 16000 / 16000,50 / 16000,50, e "16,000.00" não vira 16 — T6.
2. **Cobrança em dólar** usa a mesma tabela, com "US$" nas frases da soma — T6.
3. **Parcela nova com vencimento antes de uma paga** renumera a paga para depois, sem mexer no `paid_on` — T3.
4. **Duas edições seguidas sem internet** (editar, editar de novo antes de subir): a segunda parte do plano que a sobreposição mostra, e o servidor termina com a segunda — T5.
5. **Remover todas as linhas**: a soma mostra "Faltam ‹total›", salvar fica desabilitado, e a função recusa lista vazia com "A cobrança precisa de ao menos uma parcela." — T6 e T2.

---

### Task 1: Registro de alterações no banco (0074)

Critérios 12, 15 e parte do 11 da spec; seção 5 da spec.

**Files:**
- Create: `supabase/migrations/0074_registro_de_alteracoes.sql`, `supabase/provas/registro-sem-chave-estrangeira.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerado)
- Test: `tests/rls/registro-de-alteracoes.test.ts`

**Interfaces:**
- **Produz:** tabela `public.receivable_changes` (`id uuid pk`, `organization_id uuid not null`, `receivable_id uuid not null`, `installment_id uuid null`, `person_id uuid null`, `operation text check in ('insert','update','delete')`, `before jsonb null`, `after jsonb null`, `changed_by uuid null`, `changed_by_email text not null`, `changed_at timestamptz not null default now()`), **sem chave estrangeira nenhuma**; índice em `(receivable_id, changed_at)`. Gatilho `after insert or update or delete` em `receivables` e `installments` → `private.registrar_alteracao_financeira()`. RLS: `select` para membros da organização; nenhuma policy de `insert`/`update`/`delete`; gatilho `before update or delete` na própria tabela que recusa sempre ("O registro de alterações não se altera."). `installments_receivable_id_number_key` refeita como `unique (receivable_id, number) deferrable initially immediate` (nome igual).

- [ ] **Vermelho**, `tests/rls/registro-de-alteracoes.test.ts` (organização de teste, conta `staff` e `admin` de `tests/rls/clientes.ts`):
  - criar cobrança com 2 parcelas (por `insert` direto, como hoje) → 3 linhas `insert` em `receivable_changes`, `changed_by` = id da conta, `changed_by_email` = e-mail de login dela;
  - `update` de `title` → 1 linha `update` com `before = {"title": "A"}`, `after = {"title": "B"}` (sem `updated_at`);
  - `update` de `paid_on` (baixa) → 1 linha; `update` que não muda nada → nenhuma linha;
  - `delete` da cobrança → 1 linha da cobrança e 2 das parcelas, estas com `person_id` nulo e `receivable_id` certo; as 5 continuam lá depois;
  - `update` e `delete` em `receivable_changes`, como `admin`, são recusados (mesmo com a linha visível);
  - outra organização de teste não lê as linhas (lista vazia);
  - excluir uma pessoa com cobrança continua funcionando (`pessoaDescartavel` + delete) e o registro fica.
- [ ] **Prova** `supabase/provas/registro-sem-chave-estrangeira.sql` (rodada pelo conector, `execute_sql`, num bloco desfeito, como as provas de 24/nov): a `receivable_changes` não tem nenhuma `foreign key` (`information_schema.table_constraints`), e por isso excluir um usuário com linhas no registro não toca nelas (critério 15 — a conta de teste não se apaga pela API).
- [ ] `bun x vitest run tests/rls/registro-de-alteracoes.test.ts --no-file-parallelism`. Esperado: falha (tabela não existe).
- [ ] **Código:** a migration, com o comentário no topo explicando: gatilho para nenhum caminho escapar; sem FK por causa da 0060; `person_id` nulo na cascata; nome copiado; o `unique` adiável para a renumeração da T3. O gatilho:
  - grava só as colunas que mudaram, sem `updated_at`/`created_at`; `update` sem mudança não grava;
  - `person_id` da cobrança direto; da parcela, lido de `receivables` (nulo se já não existe);
  - `changed_by_email`: o e-mail de `auth.users` de `auth.uid()` (o gatilho lê `auth.users`); sem `auth.uid()`, "Sistema". A tela mostra o nome atual do perfil de `changed_by`, senão o e-mail guardado, senão "Sistema".
- [ ] Aplicar pelo conector; regenerar os tipos.
- [ ] Teste verde; `bun run test:rls` inteiro verde (o gatilho não pode quebrar suíte nenhuma).
- [ ] Commit: `feat(financeiro): registro de quem alterou cobrança e parcela (0074)`.

### Task 2: `criar_cobranca` (0075)

Critérios 1, 3, 8, 9, 14, 16 da spec.

**Files:**
- Create: `supabase/migrations/0075_criar_cobranca.sql`
- Modify: `src/lib/supabase/database.types.ts`
- Test: `tests/rls/criar-cobranca.test.ts`

**Interfaces:**
- **Produz:** `public.criar_cobranca(p_cobranca jsonb, p_parcelas jsonb) returns uuid`, `security invoker`, `grant execute to authenticated`. `p_cobranca`: `{ id, person_id, project_id?, title, amount, list_amount?, currency, organization_id? }`. `p_parcelas`: `[{ id, amount, due_on, method, organization_id? }]`. `organization_id` recebido é ignorado (D3). Devolve o id.

- [ ] **Vermelho**, `tests/rls/criar-cobranca.test.ts`:
  - 31000 em `[16000 pix 2026-11-26, 15000 cartao 2026-12-10]` → cobrança e 2 parcelas, números 1 e 2, `organization_id` da pessoa;
  - parcelas fora de ordem de data → numeradas pela data; empate mantém a ordem da lista;
  - soma 30500 → "A soma das parcelas precisa fechar com o total." e nada gravado (nem a cobrança);
  - valor 0 e -1 → "Informe um valor maior que zero."; `333.335, 333.335, 333.33` em 1000 → "Valor com mais de dois decimais."; valor como texto (`"16000"`) recusado;
  - `[]` → "A cobrança precisa de ao menos uma parcela."; 37 parcelas → "No máximo 36 parcelas."; método `"dinheiro"` recusado;
  - mesma chamada duas vezes → sucesso, uma cobrança só; mesma chamada depois de renomear e dar baixa → sucesso, nada muda (o nome novo e a baixa ficam);
  - cliente de parceiro (fixture de `cliente-de-parceiro.test.ts`) chamada pela `teste-executora` → nasce com a organização do cliente;
  - outra organização: pessoa invisível → recusada com a frase de pessoa não encontrada, nada gravado;
  - `receivable_changes` ganha 3 linhas `insert` (a T1 continua valendo pela função).
- [ ] Rodar; esperado: falha (função não existe).
- [ ] **Código:** a função. Conferências antes de gravar, na ordem dos testes. Idempotência: `select` da cobrança pelo id (com a RLS de quem chama) → se existe, `return p_cobranca->>'id'`. Erros com `raise exception using errcode = 'P0001'` e as frases das restrições globais.
- [ ] Aplicar, regenerar tipos, verde, `bun run test:rls` verde.
- [ ] Commit: `feat(financeiro): criar_cobranca tudo-ou-nada com a organização do cliente (0075)`.

### Task 3: `reprogramar_cobranca` (0076)

Critérios 4, 5, 6, 8, 11, 14, 17 da spec; "Concorrência" da spec.

**Files:**
- Create: `supabase/migrations/0076_reprogramar_cobranca.sql`
- Modify: `src/lib/supabase/database.types.ts`
- Test: `tests/rls/reprogramar-cobranca.test.ts`

**Interfaces:**
- **Consome:** a T1 (`receivable_changes`, `unique` adiável) e a T2 (`criar_cobranca`, para montar os cenários).
- **Produz:** `public.reprogramar_cobranca(p_id uuid, p_amount numeric, p_parcelas jsonb, p_ocorrido_em timestamptz) returns void`, `security invoker`, `grant execute to authenticated`. `p_parcelas`: `[{ id, amount, due_on, method, organization_id? }]` — o plano completo; `organization_id` ignorado.

- [ ] **Vermelho**, `tests/rls/reprogramar-cobranca.test.ts` (cenário base: 31000 em 15500 pix 26/11 **paga** + 15500 pix 10/12, criado pela T2):
  - o caso do Renato: `[16000 pix 26/11 (id da 1), 15000 cartao 10/12 (id da 2)]` → valores e forma novos, `paid_on`/`paid_rate` da 1 intactos;
  - uma atividade `parcelas_alteradas` com `occurred_at = p_ocorrido_em` e o texto exato "Parcelas de EB-2 NIW alteradas: parcela 1 de R$ 15.500,00 para R$ 16.000,00; parcela 2 de R$ 15.500,00 Pix para R$ 15.000,00 Cartão.";
  - o mesmo plano de novo → nada muda e **nenhuma** segunda atividade;
  - parcela paga fora da lista → "A parcela 1 já foi paga — desfaça a baixa antes de removê-la."; com `due_on` diferente → "Parcela paga não muda de vencimento.";
  - parcela em aberto fora da lista → sai; id novo → entra; parcela com anexo fora da lista → a recusa da 0048, e nada muda;
  - id de parcela de **outra** cobrança na lista → recusado;
  - parcela nova com vencimento 2026-11-01 (antes da paga) → números 1 (nova), 2 (paga), 3; em `receivable_changes`, cada parcela tem **uma** linha `update` de `number`, nenhuma com número intermediário;
  - `p_amount` 32000 com a soma 32000 → total novo, e "total de R$ 31.000,00 para R$ 32.000,00" na atividade; `p_amount` acima do `list_amount` → a frase do `check`;
  - soma diferente, decimais, valor 0, lista vazia, 37 → as frases da T2;
  - como `staff` (não gestão) → aceito (critério 13);
  - outra organização → cobrança não encontrada, nada muda.
- [ ] Rodar; esperado: falha.
- [ ] **Código:** a função, nesta ordem: `select … from receivables where id = p_id for update` (não achou → "Cobrança não encontrada."); `select … from installments where receivable_id = p_id for update`; conferências; `set constraints installments_receivable_id_number_key deferred`; `delete` das que saíram, `update` das que ficaram (cada uma uma vez, já com o número final), `insert` das novas; `update` do `amount` se mudou; a atividade, só se algo mudou. O texto da atividade é montado na função, com `R$`/`US$` conforme a moeda e os rótulos de método da tela ("Pix", "Boleto", "Cartão", "Transferência", "Cripto").
- [ ] Aplicar, regenerar tipos, verde, `bun run test:rls` verde.
- [ ] Commit: `feat(financeiro): reprogramar_cobranca com o plano inteiro (0076)`.

### Task 4: A conta do plano (puro)

**Files:**
- Create: `src/lib/plano-de-parcelas.ts`
- Modify: `src/lib/parcelas.ts` (`gerarParcelas` sem `entrada`)
- Test: `src/lib/plano-de-parcelas.test.ts`, `src/lib/parcelas.test.ts` (existente: sai o bloco de entrada)

**Interfaces:**
- **Produz**, em `src/lib/plano-de-parcelas.ts`:
  - `type LinhaDoPlano = { chave: string; id: string; amount: string; due_on: string; method: Metodo; paga: boolean; paidOn: string | null; temAnexo: boolean }` — `amount` como digitado; `chave` estável para o React; `id` da parcela (novo = `novoId()`).
  - `planoGerado(total: number, quantidade: number, primeiroVencimento: string, metodo: Metodo): LinhaDoPlano[]` — sobre `gerarParcelas`.
  - `diferencaEmCentavos(total: number, linhas: LinhaDoPlano[]): number` — total menos a soma (positivo = falta).
  - `ajustadoNaUltima(total: number, linhas: LinhaDoPlano[]): LinhaDoPlano[]` — põe a diferença na última linha **não paga**; sem linha não paga, devolve igual.
  - `linhaNova(linhas: LinhaDoPlano[], total: number): LinhaDoPlano` — vencimento um mês depois da última (`somarMeses`), forma da última, valor = o que falta (vazio se nada falta).
  - `erroDoPlano(total: number, linhas: LinhaDoPlano[]): string | null` — a primeira frase das restrições globais que se aplica, na ordem: vazia, mais de 36, valor ≤ 0, mais de dois decimais, soma.
  - `paraEnvio(linhas: LinhaDoPlano[], organizationId: string): { id: string; amount: number; due_on: string; method: Metodo; organization_id: string }[]` — na ordem da tabela (a função numera).

- [ ] **Vermelho**, `plano-de-parcelas.test.ts`:
  - `planoGerado(31000, 2, "2026-11-26", "pix")` → 15500 e 15500, 26/11 e 26/12, pix;
  - `diferencaEmCentavos(31000, [16000, 15500])` → `-50000`; `ajustadoNaUltima` → 16000 e 15000;
  - com a última paga, `ajustadoNaUltima` mexe na penúltima não paga; todas pagas → igual;
  - `linhaNova` depois de 31/01 → 28/02 (ou 29 no bissexto);
  - `erroDoPlano`: `[]`, 37 linhas, "0", "-5", "333,335", soma aberta, plano certo → as frases e `null`;
  - os cinco jeitos de digitar do Foco da revisão 1 passam por `parseMoney`.
- [ ] Ajustar `parcelas.test.ts` (sai `entrada`). Rodar; esperado: falham os novos.
- [ ] **Código.** Conta em centavos.
- [ ] `bun run test` verde. Commit: `feat(financeiro): a conta do plano de parcelas`.

### Task 5: Gravações pela fila e sobreposição

Critérios 7, 8, 16, 18 da spec; achados 3, 6 e 11 da revisão.

**Files:**
- Modify: `src/features/financeiro/schema.ts`, `src/features/financeiro/escritas-locais.ts`, `src/lib/local/sobreposicao.ts`
- Test: `src/features/financeiro/escritas-locais.test.ts`, `src/lib/local/sobreposicao.test.ts`

**Interfaces:**
- **Consome:** T2/T3 (nomes e argumentos das funções), T4 (`paraEnvio`, `erroDoPlano`).
- **Produz:**
  - `cobrancaSchema`: sai `quantidade`, `primeiro_vencimento`, `entrada`, `method`; entra `parcelas` (texto JSON de `paraEnvio`), conferido por `erroDoPlano`.
  - `criarCobranca(_prev: ActionState, formData: FormData): Promise<ActionState>` — mesma assinatura; enfileira `{ tipo: "rpc", nome: "criar_cobranca", args: { p_cobranca, p_parcelas } }`, alvo = id da cobrança. `organization_id` = a da pessoa no espelho (`lerTabela(banco, "people", itens)`), não `ctx.organizationId`.
  - `editarParcelas(_prev: ActionState, formData: FormData): Promise<ActionState>` — campos `id`, `amount`, `parcelas`; nada mudou → `gravou()` sem fila; enfileira `reprogramar_cobranca` com `p_ocorrido_em = new Date().toISOString()`, alvo = id da cobrança, `depende = dependeDe(itens, id)`.
  - `dependenciasDaParcela(itens: ItemDaFila[], parcela: { id: string; receivable_id: string }): string[]` — `dependeDe` da parcela **mais** o da cobrança; usada por `darBaixa`, `desfazerBaixa` e `mudarVencimento` (o formulário da baixa passa a mandar `receivable_id` escondido).
  - `sobrepor`: entende `criar_cobranca` e `reprogramar_cobranca` (D3).

- [ ] **Vermelho**, `escritas-locais.test.ts`:
  - criar: um item, um passo `rpc` `criar_cobranca`, com `organization_id` da pessoa (pessoa de outra organização no espelho → essa organização);
  - criar com soma aberta → a frase e nada na fila;
  - editar: passo `reprogramar_cobranca` com o plano e `p_ocorrido_em`; plano igual ao atual → nada na fila;
  - editar cobrança ainda na fila → `depende` traz o id dela;
  - baixa e mudar vencimento de parcela criada só pela fila → `depende` traz o id da cobrança;
  - mudar vencimento de parcela criada só pela fila → a atividade sai com `organization_id` preenchido.
- [ ] **Vermelho**, `sobreposicao.test.ts`:
  - `criar_cobranca` pendente aparece em `receivables` e em `installments`, com `organization_id`, números pela data, marcadas pendentes;
  - `reprogramar_cobranca` pendente: parcela da lista com o valor novo, a que saiu some, a nova aparece, `paid_on`/`paid_rate` do espelho mantidos, total novo na cobrança;
  - duas `reprogramar_cobranca` em sequência → vale a segunda (Foco da revisão 4);
  - item em conflito continua mostrando o plano, com o motivo.
- [ ] Rodar; esperado: falham os novos.
- [ ] **Código.** A sobreposição numera como a função (data, depois ordem da lista).
- [ ] `bun run test` verde. Commit: `feat(financeiro): criar e editar cobrança pela fila, tudo-ou-nada`.

### Task 6: A tabela das parcelas e a Nova cobrança

Critérios 1, 2, 3 da spec; seção 1 da spec.

**Files:**
- Create: `src/components/tabela-de-parcelas.tsx`
- Modify: `src/components/form-dialog.tsx` (D4), `src/app/(app)/clientes/[id]/cobrancas.tsx` (`NovaCobranca`)
- Test: `src/components/tabela-de-parcelas.test.tsx`, `src/app/(app)/clientes/[id]/cobrancas.test.tsx`, `src/components/form-dialog.test.tsx` (se existir; senão, no de `cobrancas`)

**Interfaces:**
- **Consome:** T4.
- **Produz:** `TabelaDeParcelas({ linhas, total, moeda, aoMudar }: { linhas: LinhaDoPlano[]; total: number; moeda: "BRL" | "USD"; aoMudar: (linhas: LinhaDoPlano[]) => void })` (o campo do total mora em quem a usa: a Nova cobrança e o "Mudar o total" da T7) — controlada pelo pai; desenha as linhas, "+ Adicionar parcela", × por linha (desabilitado em linha paga, com "Desfaça a baixa antes de remover.", e em linha com anexo, com "Remova os anexos antes."), a linha da soma e "Ajustar na última parcela". Data de linha paga só leitura, com "Paga em ‹dd/mm›".

- [ ] **Vermelho**, `tabela-de-parcelas.test.tsx`: soma fechada mostra "Soma R$ 31.000,00 de R$ 31.000,00 ✓"; 16000 na 1ª mostra "Sobram R$ 500,00" e o link; clicar o link deixa a 2ª em 15.000,00; trocar a forma da 2ª chama `aoMudar` com `cartao`; × some com a linha; em dólar as frases saem em US$.
- [ ] **Vermelho**, `cobrancas.test.tsx` (Nova cobrança): 31000 em 2x preenche 15.500/15.500; mudar "Parcelas" para 3 refaz enquanto nada foi mexido; depois de mexer, mudar "Parcelas" não refaz e "Dividir igual de novo" pede "As mudanças nas parcelas se perdem."; com a soma aberta, "Criar cobrança" está `disabled`; o campo "Entrada" não existe mais.
- [ ] Rodar; esperado: falham.
- [ ] **Código.** `NovaCobranca` guarda as linhas e o "foi mexida" no estado, passa `podeSalvar={erroDoPlano(total, linhas) === null}` e manda `parcelas` em `<input type="hidden">` com `paraEnvio`. Layout no celular: cada linha empilha valor, data e forma.
- [ ] `bun run test` e `bun run lint` verdes. Commit: `feat(financeiro): tabela de parcelas na nova cobrança`.

### Task 7: Editar parcelas

Critérios 4, 5, 6, 13 da spec; seção 2 da spec.

**Files:**
- Modify: `src/app/(app)/clientes/[id]/cobrancas.tsx` (`EditarParcelas`, botão ao lado de Excluir)
- Test: `src/app/(app)/clientes/[id]/cobrancas.test.tsx`

**Interfaces:**
- **Consome:** T5 (`editarParcelas`), T6 (`TabelaDeParcelas`).

- [ ] **Vermelho**, `cobrancas.test.tsx`, com a cobrança do Renato (15.500 pago em 26/11 + 15.500 em aberto):
  - "Editar parcelas" abre com as duas linhas, o total fixo "Total R$ 31.000,00" e "Mudar o total";
  - mudar a 1ª para 16000 mostra "A parcela 1 já foi paga. Mudar o valor dela muda o recebido de novembro.";
  - a 1ª não tem × ativo nem data editável; a 2ª tem;
  - "Mudar o total" destrava o campo e mostra "antes: R$ 31.000,00"; a soma passa a valer contra o total novo;
  - sem mudança, Salvar fecha sem enfileirar;
  - parcela com anexo (online) tem × desabilitado com "Remova os anexos antes.";
  - cobrança sem parcelas abre com "Faltam R$ 1.500,00".
- [ ] Rodar; esperado: falham.
- [ ] **Código.** A moeda não aparece como campo. O mês do aviso sai do `paid_on` da linha paga cujo valor mudou.
- [ ] `bun run test` verde. Commit: `feat(financeiro): editar parcelas depois de criada`.

### Task 8: "Alterações" e o tipo novo na linha do tempo

Critério 12 da spec (tela); seção 5 da spec; achado 10 da revisão.

**Files:**
- Create: `src/features/financeiro/alteracoes.ts`, `src/app/(app)/clientes/[id]/alteracoes-da-cobranca.tsx`
- Modify: `src/app/(app)/clientes/[id]/cobrancas.tsx` (botão), `src/features/people/montagem.ts` (`TIPOS_DO_SISTEMA`), `src/components/perfil/timeline.tsx`, `src/features/people/timeline-queries.ts`
- Test: `src/features/financeiro/alteracoes.test.ts`, `src/features/people/timeline-actions.test.ts`

**Interfaces:**
- **Consome:** T1.
- **Produz:**
  - `alteracoesDaCobranca(supabase: SupabaseClient<Database>, receivableId: string): Promise<{ alteracoes: Tables<"receivable_changes">[]; error: string | null }>` — ordem do mais novo para o mais antigo.
  - `fraseDaAlteracao(linha: Tables<"receivable_changes">, moeda: "BRL" | "USD"): string` — por exemplo "Renato deu baixa na parcela 1 em 26/11/2026"; "Renato mudou a parcela 2 de R$ 15.500,00 Pix para R$ 15.000,00 Cartão"; "Renato criou a cobrança"; "Renato excluiu a cobrança"; "Renato desfez a baixa da parcela 1"; "Renato mudou o vencimento da parcela 2 de 26/12/2026 para 10/12/2026"; "Renato renomeou a cobrança para ‹título›".

- [ ] **Vermelho**, `alteracoes.test.ts`: cada uma das frases acima a partir de um `before`/`after` de exemplo; `changed_by_email` "Sistema" sai como "Sistema …".
- [ ] **Vermelho**, `timeline-actions.test.ts`: `parcelas_alteradas` está em `TIPOS_DO_SISTEMA` e `deleteEntry` a recusa.
- [ ] Rodar; esperado: falham.
- [ ] **Código.** A janela lista data e hora (`formatarDataHora`) e a frase; sem rede, D8. Timeline: D7.
- [ ] `bun run test` verde. Commit: `feat(financeiro): alterações da cobrança, com quem fez`.

### Task 9: Documentos, verificação e o caso real

**Files:**
- Modify: `docs/spec.md` (REC-10, REC-11, REC-12; REC-1 e REC-2 sem o I20/I24), `docs/plano.md` (estado atual e a entrega), `docs/revisao-2026-11.md` (I20 e I24 resolvidos na cobrança manual)

- [ ] Atualizar os três documentos (REC com o texto da spec, "Requisitos para o `docs/spec.md`").
- [ ] `bun run verify` verde; `bun run test:fumaca` verde.
- [ ] Commit: `docs: parcelas editáveis — spec, plano e revisão`.
- [ ] **Parar e avisar o Renato:** o push é dele. Depois do push e de `/api/versao` mostrar o commit, pedir que ele corrija pela tela a cobrança EB-2 NIW de R$ 31.000 (critério 4) e confira "Alterações" e a linha do tempo. Registrar no `docs/plano.md` a pendência da entrega seguinte: fechar a porta lateral (a "0075" da spec), quando a Sincronização dos aparelhos não mostrar item antigo.
