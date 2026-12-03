# Parcelas editáveis na cobrança — desenho (27/nov)

## Por que

O Renato fechou um EB-2 NIW de R$ 31.000: **16.000 no Pix agora e 15.000 no
cartão depois**. Ao criar a cobrança no perfil do cliente, escolheu 2 parcelas
e o app dividiu igual — 15.500 + 15.500, as duas no Pix. Ele só percebeu depois
de dar baixa na primeira, e aí não havia como corrigir: o valor e a forma de uma
parcela não se editam, e a única saída era excluir a cobrança inteira (com a
baixa junto) e criar de novo.

Negócio de verdade não se divide igual. Entrada maior, saldo no cartão, uma
parcela que o cliente antecipa — é o normal, não a exceção.

O caso real, no banco em 27/nov: cobrança `9903cdbb…` ("EB-2 NIW", R$ 31.000),
parcela 1 de 15.500 Pix paga em 26/11, parcela 2 de 15.500 Pix vencendo em
10/12. **Critério de aceite final: o Renato corrige essa cobrança sozinho, pela
tela, para 16.000 Pix (paga) + 15.000 cartão.**

## O que existe hoje

| | Hoje (`clientes/[id]/cobrancas.tsx`, `features/financeiro/`) |
|---|---|
| Valor das parcelas | `gerarParcelas` (`lib/parcelas.ts`) divide igual, com a sobra de centavos na 1ª. O campo "Entrada (opcional)" deixa a 1ª diferente e divide o resto |
| Forma de pagamento | Um select para a cobrança inteira, apesar de `installments.method` ser **por parcela** desde a 0033 |
| Vencimentos | Mensais a partir do 1º (`somarMeses`) |
| Depois de criada | Renomear, excluir a cobrança inteira, dar e desfazer baixa, mudar vencimento da parcela em aberto (com histórico `vencimento_alterado`), anexos. **Não** se muda valor, forma, nem quantidade de parcelas |
| Como grava | Fila do aparelho (`escritas-locais.ts`): um item com vários passos `insert` — cobrança e cada parcela —, aplicados **um a um** pelo PostgREST, não numa transação |

Dois defeitos conhecidos moram exatamente aqui (`docs/revisao-2026-11.md`):

- **I20** — a cobrança com várias partes não é tudo-ou-nada; entrada negativa
  gera parcela negativa (reproduzido na revisão de nov). A única cobrança do
  banco cuja soma não fecha, "Cobrança do parceiro" (US$ 1.500, sem parcelas),
  é sobra da suíte de testes, da organização "Executora de Teste" — não é
  cobrança de cliente.
- **I24** — a cobrança é carimbada com a organização de quem clicou, não com a
  do cliente.

A forma de pagamento do lead (CRM, entrega 4a/4b) já aceita partes com valor e
forma próprios, e o Ganho cria uma cobrança por parte (`ganhar_negocio`, 0059).
Ela **não muda** neste desenho. O que muda é a cobrança no Financeiro — a manual
e, depois de criada, também a que nasceu no Ganho.

## Decisão central (Renato, 27/nov): o total é fixo

O valor da cobrança é o valor do contrato. Mexer nas parcelas **não** muda o
total: a tela mostra quanto falta ou sobra e só grava quando a soma fecha.
Mudar o total é um gesto separado e explícito.

Rejeitada: o total acompanhar a soma das parcelas — mais livre, mas o total
mudaria sem ninguém perceber, que é o defeito 3 do app antigo (saldos que
divergiam).

## Abordagens

| | O que é | Troca |
|---|---|---|
| **A — funções no banco que gravam o plano inteiro** (nossa escolha) | Duas funções novas, `criar_cobranca` e `reprogramar_cobranca`, recebem a cobrança e **a lista completa de parcelas** e gravam tudo numa transação, conferindo no banco que a soma fecha com o total. A fila sobe um passo `rpc` só, que já existe (`reordenar_irmaos`, `set_default_stage_status`), e a `sobreposicao.ts` aprende a mostrar o efeito enquanto o item espera | Mais trabalho no banco e na sobreposição. Em troca: tudo-ou-nada de verdade (fecha o I20), organização tirada da pessoa (fecha o I24), e a regra "a soma fecha" garantida no servidor, não só na tela |
| B — passos de tabela na fila, como hoje | Editar = vários `update`/`insert`/`delete` de parcelas mais um `update` no total, num item só | Nada de banco novo, mas cada passo é uma requisição separada: um recusado no meio deixa a cobrança com a soma errada — é o I20 de novo, agora também na edição |
| C — gatilho no banco conferindo a soma | Passos de tabela, e um gatilho adiado recusando soma errada | Não funciona com o PostgREST: cada requisição é uma transação, e o gatilho recusaria os estados do meio do caminho |

A: o defeito que o Renato acabou de sofrer é dinheiro errado sem ninguém ver;
B reabriria exatamente isso. C não roda na arquitetura que temos.

## O que o Renato vê

### 1. Nova cobrança — com a tabela das parcelas

```
Nova cobrança
  O que está sendo cobrado  [EB-2 NIW                    ]
  Valor cobrado [31.000,00]  Moeda [R$]   Valor de tabela [        ]
  Parcelas [2x]   Primeiro vencimento [26/11/2026]   Forma [Pix ▾]

  #  Valor          Vencimento     Forma
  1  [16.000,00]    [26/11/2026]   [Pix    ▾]      ×
  2  [15.000,00]    [10/12/2026]   [Cartão ▾]      ×
  + Adicionar parcela

  Soma 31.000,00 de 31.000,00 ✓            [Dividir igual de novo]
                                                   [Criar cobrança]
```

- Os campos de cima (valor, parcelas, 1º vencimento, forma) **geram a tabela**,
  com a mesma conta de hoje (`gerarParcelas`: divisão igual, sobra na 1ª,
  vencimentos mensais) e a forma escolhida em todas.
- Cada linha é editável: **valor, vencimento e forma**.
- Enquanto nenhuma linha foi mexida à mão, mudar um campo de cima refaz a
  tabela. Depois de mexida, os campos de cima não apagam o que foi digitado;
  "Dividir igual de novo" refaz, pedindo confirmação ("As mudanças nas parcelas
  se perdem") (nossa).
- **"+ Adicionar parcela"**: nova linha no fim, vencimento um mês depois da
  última, forma da última, valor = o que falta (ou vazio, se nada falta) (nossa).
- **"×"** remove a linha. Mínimo de uma parcela, máximo 36 (o limite de hoje).
- **A linha da soma**: "Soma X de Y ✓" quando fecha; senão "Faltam R$ 500,00"
  ou "Sobram R$ 500,00", em destaque, com o link **"Ajustar na última
  parcela"**, que põe a diferença na última linha que ainda não foi paga (na
  criação, a última) — o caso típico: digitar 16.000 na 1ª e clicar ali (nossa).
- **"Criar cobrança" fica desabilitado** enquanto a soma não fecha ou alguma
  linha é inválida.
- **O campo "Entrada (opcional)" sai**: a tabela faz o que ele fazia, e melhor
  (nossa). Com ele sai a parcela negativa do I20.
- Regras de cada linha: valor **maior que zero** (zero e negativo recusados,
  com a frase no campo); vencimento obrigatório; forma entre as cinco de
  `METODOS`.
- A numeração segue a **ordem dos vencimentos** ao gravar; empate mantém a ordem
  da tabela (nossa). A tela pode reordenar ao salvar; não precisa reordenar
  enquanto se digita.

### 2. Editar parcelas — depois de criada

Cada cobrança no perfil ganha o botão **"Editar parcelas"**, ao lado de
Excluir. Abre a mesma tabela, preenchida com as parcelas atuais.

```
Editar parcelas — EB-2 NIW
  Total R$ 31.000,00   (Mudar o total)

  #  Valor          Vencimento     Forma
  1  [16.000,00]    26/11/2026     [Pix    ▾]   Paga em 26/11
  2  [15.000,00]    [10/12/2026]   [Cartão ▾]                ×
  + Adicionar parcela

  Soma 31.000,00 de 31.000,00 ✓
  ⚠ A parcela 1 já foi paga. Mudar o valor dela muda o recebido de novembro.
                                                         [Salvar]
```

- **O total aparece fixo.** "Mudar o total" destrava o campo (com o valor
  atual, e "antes: R$ 31.000,00" ao lado); a soma passa a ser conferida contra
  o total novo. O valor de tabela (desconto) **não** se edita aqui — fica para
  depois, se precisar; o banco segue recusando total maior que o valor de
  tabela, e a tela mostra essa frase (nossa).
- **Moeda não muda** (nossa): a cotação gravada nas parcelas pagas perderia o
  sentido. Moeda errada = excluir e criar de novo, como hoje.
- **Parcela em aberto**: valor, vencimento e forma editáveis; pode sair (×).
- **Parcela paga** — o caso do Renato (nossa):
  - **valor e forma editáveis**; o aviso diz qual mês de recebido muda;
  - **vencimento travado** (a regra de hoje: parcela paga não muda de
    vencimento), e data do pagamento e cotação também — para mexer nelas, o
    caminho de hoje: desfazer a baixa;
  - **não sai** (× desabilitado, "Desfaça a baixa antes de remover").
- **Parcela com anexo não sai** (o banco já recusa desde a 0048): × desabilitado
  com "Remova os anexos antes", como no Excluir de hoje. Offline, quando a
  tela não sabe dos anexos, a recusa vem do servidor e vira conflito com a frase.
- **Salvar** desabilitado enquanto a soma não fecha. Nada mudou → fecha sem
  gravar.
- Cobrança **sem parcelas** (o resultado do I20, se acontecer antes da
  correção) abre com a tabela vazia, "Faltam ‹total›" e "+ Adicionar parcela":
  é assim que ela se conserta.
- Vale para **toda** cobrança, inclusive a que nasceu no Ganho. A forma de
  pagamento do lead e o contrato **não** mudam com isso (nossa): a cobrança é o
  que se combinou depois; o histórico registra a mudança.
- O "Mudar vencimento" de cada parcela continua existindo, como atalho.

### 3. Histórico do cliente

Toda edição grava **uma** atividade no histórico do cliente, na mesma
transação: `type = 'parcelas_alteradas'`, com o que mudou, em português, por
parcela (nossa), por exemplo:

> Parcelas de EB-2 NIW alteradas: parcela 1 de R$ 15.500,00 para
> R$ 16.000,00; parcela 2 de R$ 15.500,00 Pix para R$ 15.000,00 Cartão.

Mudança de total entra na mesma frase ("total de R$ 31.000,00 para
R$ 32.000,00"); parcela incluída ou removida também. `occurred_at` é a hora da
edição no aparelho, não a da subida (o mesmo cuidado do `mudarVencimento`).
A criação da cobrança não grava atividade (não grava hoje).

### 4. Quem pode (Renato, 27/nov)

**Quem tem acesso ao Financeiro do cliente** cria e edita tudo, inclusive o
valor de parcela já paga. Não há trava extra só para a gestão.

Hoje não existe permissão separada para o financeiro: todo membro da equipe da
organização vê e grava o Financeiro (RLS da 0033). Então, hoje, é a equipe
toda. Se um dia surgir a permissão do financeiro (perto do USU-1), criar e
editar cobrança seguem ela. As funções novas são `security invoker` e não
acrescentam regra de papel própria.

### 5. Registro de quem alterou (Renato, 27/nov)

**Toda alteração em cobrança e parcela fica gravada com quem fez**, e não só a
edição de parcelas:

| Alteração | Registrada |
|---|---|
| Criar cobrança (manual ou pelo Ganho) | sim |
| Editar parcelas, mudar o total | sim |
| Renomear cobrança | sim |
| Dar baixa, desfazer baixa | sim |
| Mudar vencimento | sim |
| Excluir cobrança | sim — o registro **fica** depois que a cobrança some |

Como (nossa):

- Uma tabela nova, `receivable_changes`, alimentada por **gatilho** em
  `receivables` e `installments` (`insert`, `update`, `delete`). Gatilho, e não
  cada tela gravando a sua, porque assim nenhum caminho escapa: a fila, o Ganho,
  as funções novas, um `update` pela API. Cada linha: `organization_id`,
  `receivable_id`, `installment_id` (nulo na cobrança), `person_id`, a
  operação, **o antes e o depois** (só as colunas que mudaram, **sem
  `updated_at`**), `changed_by = auth.uid()`, `changed_by_email` (o e-mail de login de quem
  fez, copiado na hora; "Sistema" sem `auth.uid()`) e `changed_at = now()`.
- **Sem nenhuma chave estrangeira** (revisão de 27/nov): uma `on delete set
  null` em `changed_by` faria a exclusão de um usuário dar `update` no registro,
  a trava recusaria, e a exclusão inteira cairia — o defeito que a 0060
  consertou na forma de pagamento. Por isso o nome vai copiado: o usuário
  apagado continua aparecendo pelo nome. O registro sobrevive à exclusão da
  cobrança e da pessoa.
- `person_id` **pode ser nulo** na linha de parcela: na exclusão da cobrança,
  as parcelas saem em cascata depois do cabeçalho, e o gatilho da parcela já
  não acha a cobrança para ler a pessoa. A tela lista por `receivable_id`, que
  a parcela tem.
- `auth.uid()` nulo (um caminho sem login, que hoje não existe para cobrança):
  grava assim mesmo, com `changed_by` nulo e nome "Sistema" (nossa).
- **Ninguém altera nem apaga o registro**, nem a gestão, por nenhum caminho;
  só o gatilho escreve. A equipe da organização lê (RLS por organização, com
  teste).
- **Uma linha por mudança de verdade**: a renumeração dentro de
  `reprogramar_cobranca` não pode deixar valores intermediários no registro
  (ver a renumeração, abaixo).
- A suíte de RLS roda contra o banco de produção, nas organizações de teste:
  ela vai deixar linhas de registro nessas organizações. Aceito (nossa): ficam
  isoladas pela RLS, são poucas, e abrir uma exceção para apagar registro
  enfraqueceria a regra principal.
- Quem fez = quem estava logado quando o item subiu. A fila só sobe com a
  sessão da mesma pessoa que gravou (G8), então é a pessoa certa. A hora é a da
  chegada ao servidor; a hora em que a pessoa mexeu, offline, segue na
  atividade `parcelas_alteradas` e na `vencimento_alterado`.
- **Na tela:** cada cobrança no perfil ganha **"Alterações"**, que abre a lista
  — data e hora, quem, e o que mudou em português ("Renato deu baixa na parcela
  1 em 26/11/2026"; "Renato mudou a parcela 2 de R$ 15.500,00 Pix para
  R$ 15.000,00 Cartão"). Lida do servidor, só com internet, como os anexos
  (nossa). As atividades da seção 3 continuam no histórico do cliente.
- Não há registro retroativo: o que mudou antes da migration não tem autor.

## Como funciona por baixo

### Banco — 0074 (e a 0075, depois)

A 0074 traz também a `receivable_changes` e o gatilho da seção 5.

**`criar_cobranca(p_cobranca jsonb, p_parcelas jsonb)`**, `security invoker`:

- `p_cobranca`: `id` (gerado no aparelho), `person_id`, `project_id`, `title`,
  `amount`, `list_amount`, `currency`.
- `p_parcelas`: lista de `{ id, amount, due_on, method }`, ids gerados no
  aparelho.
- `organization_id` **vem da pessoa**, não do argumento (fecha o I24). A RLS
  decide se quem chama enxerga a pessoa.
- Confere: ao menos 1 e no máximo 36 parcelas; métodos válidos; cada valor
  (e o total) **é número no `jsonb`** (`jsonb_typeof = 'number'`, como a 0058 e
  a 0064) e **já tem no máximo dois decimais** (`valor = round(valor, 2)`),
  senão é recusado; cada valor > 0; soma exatamente igual a `amount`. Sem a
  conferência dos decimais, 333,335 + 333,335 + 333,33 somaria 1.000,00 e
  ficaria gravado como 1.000,01, porque a coluna arredonda (revisão de 27/nov).
- Numera pela ordem dos vencimentos (empate: a ordem da lista).
- Grava a cobrança e as parcelas na mesma transação (fecha o I20).
- **Idempotente pelo id**: se a cobrança com esse id já existe e quem chama a
  enxerga, a função devolve sucesso sem gravar nada — mesmo que o conteúdo
  tenha mudado desde então (revisão de 27/nov). A fila reenvia depois de uma
  queda de rede no meio da resposta, e até lá o escritório pode ter renomeado,
  dado baixa ou editado; recusar envenenaria os itens que dependem da criação.
  É o mesmo critério da fila hoje (chave primária repetida conta como gravado,
  `fila.ts`).

**`reprogramar_cobranca(p_id uuid, p_amount numeric, p_parcelas jsonb,
p_ocorrido_em timestamptz)`**, `security invoker`:

- `p_parcelas` é **o plano completo desejado**: `{ id, amount, due_on, method }`.
  Id existente = atualiza; id novo = cria; parcela da cobrança que não está na
  lista = sai.
- Trava a cobrança **e as parcelas dela** (`select … for update` nas duas)
  antes de conferir (revisão de 27/nov). A baixa é um `update` direto na
  parcela, que não passa pela cobrança: travando só o cabeçalho, uma baixa
  feita no meio da função passaria despercebida, e a função removeria ou
  mudaria o vencimento de uma parcela que acabou de ser paga.
- Confere: tudo da cobrança `p_id`; números no `jsonb` com no máximo dois
  decimais (a mesma regra de `criar_cobranca`); soma = `p_amount`; valores > 0;
  1 a 36 parcelas; `p_amount` respeita o `list_amount` (o `check` de hoje).
- **Parcela paga**: aceita valor e forma novos; `due_on` diferente do gravado é
  recusado; sair da lista é recusado ("A parcela N já foi paga — desfaça a baixa
  antes de removê-la"). `paid_on` e `paid_rate` a função nunca toca.
- Parcela com anexo que sai: a recusa da 0048 vem como está.
- Renumera pela ordem dos vencimentos. **O `unique (receivable_id, number)`
  passa a ser `deferrable`** e a função o adia (`set constraints … deferred`)
  (revisão de 27/nov): cada parcela é atualizada **uma vez só**, com o número
  final. Números temporários não servem: o `check (number > 0)` proíbe
  negativos, e um deslocamento (+1000) atualizaria cada linha duas vezes,
  deixando "parcela 1001" no registro de alterações. Nenhum `on conflict` usa
  essa restrição hoje (conferido), então torná-la adiável não quebra nada.
- Grava a atividade `parcelas_alteradas` (texto acima) com `occurred_at =
  p_ocorrido_em`, `created_by = auth.uid()`, e só se algo mudou.
- **Idempotente**: o mesmo plano aplicado duas vezes dá o mesmo estado e não
  grava a segunda atividade.

**Fechar a porta lateral — numa migration à parte, depois** (nossa, revisão
de 27/nov). Hoje o aparelho grava `receivables` e `installments` direto, então
o fechamento não pode ir na 0074: o código no ar e os itens já parados nas
filas dos aparelhos (criações offline do jeito antigo) seriam recusados no meio
— cobrança sem parcelas, o I20 causado pela correção. Ordem:

1. **0074** cria só as duas funções. O código novo passa a usá-las. Tudo o que
   já existia continua funcionando.
2. **0075**, numa entrega seguinte, quando o código novo estiver no ar e a tela
   Sincronização dos aparelhos da equipe não mostrar item antigo pendente:
   passam a ser recusados o `insert` direto de `receivables` e de
   `installments`, o `delete` direto de `installments`, o `update` direto de
   `installments.amount`, `number`, `method`, `receivable_id` e de
   `receivables.amount`, `currency`, e o `update` de `due_on` de parcela **já
   paga** (hoje essa regra só existe no aparelho, `escritas-locais.ts`).
   Continuam diretos: `paid_on`, `paid_rate`, `notes` e o `due_on` da parcela em
   aberto; `title` e `notes` da cobrança; o `delete` da cobrança (em cascata).

**A 0075 reescreve os testes que gravam direto** (revisão de 27/nov): cerca de
nove arquivos da suíte de RLS criam cobrança e parcela por `insert` ou
`update` direto — entre eles `financeiro`, `fila`, `anexos-da-parcela`,
`cliente-de-parceiro`, `estagio-do-cliente` e `forma-de-pagamento`. Eles passam
a criar pelas funções novas. Os testes de NaN em `financeiro.test.ts` esperam o
código `23514` de um `update` direto; com a trava, o erro muda — o teste passa
a exercer o NaN pela função, e a recusa direta ganha teste próprio.

A 0058 fechou tabelas que só as funções gravavam desde o início; aqui o
fechamento vem depois porque o aparelho grava direto hoje. O `ganhar_negocio`
(0059), que insere parcelas, **tem de continuar funcionando** depois da 0075 —
o mecanismo (gatilho que olha uma variável de sessão, ou outro) fica com o
construtor, desde que o mesmo para as três funções.

**Dados existentes**: nenhuma correção automática. Hoje toda cobrança de
cliente tem a soma fechada (conferido em 27/nov); a única que não fecha é a
sobra de teste da "Executora de Teste".

### Aparelho

- `lib/parcelas.ts`: `gerarParcelas` continua (é quem preenche a tabela), sem o
  parâmetro `entrada`. Uma função pura nova, `diferencaDoPlano(total,
  parcelas)`, em centavos, alimenta a linha da soma e o "Ajustar na última".
- `features/financeiro/schema.ts`: o schema da cobrança passa a receber as
  linhas (valor, vencimento, forma) e confere a soma, com as mesmas frases que
  o banco.
- `features/financeiro/escritas-locais.ts`: `criarCobranca` e um novo
  `editarParcelas` enfileiram **um passo `rpc`** cada. O alvo do item é o id da
  cobrança; o `depende` segue o padrão (`dependeDe`), de modo que editar uma
  cobrança ainda não sincronizada espere a criação subir.
- **Dependência das parcelas que só existem na fila** (revisão de 27/nov): o
  `dependeDe` de hoje casa só pelo alvo do item. Dar baixa ou mudar o
  vencimento de uma parcela criada por um `criar_cobranca` ou
  `reprogramar_cobranca` ainda pendente tem de depender **também do id da
  cobrança**. Sem isso, se a função for recusada, a baixa cai com a frase
  genérica, e não com "depende de uma alteração recusada".
- `lib/local/sobreposicao.ts`: as duas RPCs entram na lista curta. Enquanto o
  item espera, `criar_cobranca` aparece como a cobrança e as parcelas inseridas;
  `reprogramar_cobranca` aparece como o plano novo — parcelas da lista por cima,
  as que saíram somem, o total novo na cobrança. Paga continua paga (o
  `paid_on`/`paid_rate` do espelho é mantido).
- **As linhas inventadas pela sobreposição levam `organization_id`** (revisão de
  27/nov), tirado da pessoa no espelho do aparelho, e não da organização de
  quem clicou (senão o I24 volta pela tela). Os argumentos da função não levam
  organização, de propósito, mas o código de hoje lê
  `parcela.organization_id`: o "Mudar vencimento" grava a atividade com ele
  (`escritas-locais.ts`, `mudarVencimento`), e os anexos montam o caminho do
  arquivo com `cobranca.organization_id` (`cobrancas.tsx`). Sem a organização,
  mudar o vencimento de uma parcela criada offline subiria a data, recusaria a
  atividade e deixaria o item em conflito com metade aplicada.
- **O tipo `parcelas_alteradas` é do sistema** (revisão de 27/nov): entra em
  `TIPOS_DO_SISTEMA` (`features/people/montagem.ts`) para ninguém editá-lo nem
  apagá-lo pela linha do tempo, e ganha rótulo e ícone onde os outros tipos têm
  (`components/perfil/timeline.tsx`, `features/people/timeline-queries.ts`),
  com o teste de `timeline-actions` atualizado.
- `clientes/[id]/cobrancas.tsx`: a tabela das parcelas é **um componente só**,
  usado na criação e na edição (regra do `AGENTS.md`: tela nova não reimplementa
  o que outra resolveu).
- Sem internet, vale o que vale hoje (`AGENTS.md`): o perfil do cliente não
  abre sem rede, mas, aberto antes de a rede cair, cria e edita pela fila, e a
  tela mostra o resultado com o selo de pendente. Nenhuma porta offline nova
  no Financeiro.

### O que fica igual

Baixa, desfazer baixa, mudar vencimento, anexos, renomear, excluir; a lista do
Financeiro › A receber; os avisos da Início; o recebido do mês (lê as parcelas,
então reflete o valor novo); a forma de pagamento do lead, o Ganho e o contrato.

## Concorrência

Duas pessoas, ou o aparelho offline e o escritório:

- Editar e, ao mesmo tempo, outra pessoa dar baixa numa parcela que o plano
  remove → a função recusa (parcela paga não sai) e o item fica em conflito com
  a frase; o Renato descarta e edita de novo, já vendo a baixa.
- Outra pessoa editou as parcelas antes → o último plano que sobe vence, porque
  o plano é completo. O histórico mostra as duas edições (nossa: não há trava de
  versão; com uma equipe pequena e a atividade registrada, o custo de uma trava
  não se paga).

## Requisitos para o `docs/spec.md`

- **REC-10** — Na criação, as parcelas aparecem numa tabela editável (valor,
  vencimento e forma por parcela), e a cobrança só grava quando a soma fecha
  com o total. Tudo-ou-nada, com a organização do cliente (fecha I20 e I24 na
  cobrança manual).
- **REC-11** — Depois de criada, "Editar parcelas": muda valor e forma (inclusive
  de parcela paga), vencimento da parcela em aberto, inclui e remove parcelas
  em aberto, e muda o total explicitamente; tudo no histórico do cliente.

- **REC-12** — Toda alteração em cobrança e parcela fica registrada com quem
  fez, quando, o antes e o depois; o registro sobrevive à exclusão e ninguém o
  altera.

E REC-1/REC-2 perdem a pendência do I20/I24.

## Critérios de aceite

1. Criar R$ 31.000 em 2x, mudar a 1ª para 16.000, clicar "Ajustar na última" →
   a 2ª vira 15.000; trocar a forma da 2ª para Cartão; criar. No banco: 2
   parcelas, 16.000 Pix e 15.000 Cartão, soma 31.000.
2. Com a soma em 30.500, "Criar cobrança" e "Salvar" ficam desabilitados e a
   tela diz "Faltam R$ 500,00".
3. Parcela com valor 0 ou negativo é recusada na tela e no banco.
4. A cobrança real `9903cdbb…` se corrige pela tela para 16.000 Pix (paga em
   26/11, data mantida) + 15.000 Cartão; o recebido de novembro passa de 15.500
   para 16.000; o histórico do cliente tem a frase da mudança.
5. Parcela paga não sai e não muda de vencimento — na tela e na função.
6. Parcela com anexo não sai.
7. Com o perfil aberto e a rede caída, a cobrança criada e editada aparece com
   o plano novo e o selo de pendente; ao voltar a rede, sobe e o servidor tem
   exatamente o mesmo.
8. Uma recusa no servidor deixa a cobrança **inteira** como estava (nada pela
   metade) e o item em conflito com a frase.
9. Cliente de parceiro: a cobrança manual nasce com a organização do cliente
   (o I24 deixa de dar erro).
10. Depois da 0075: `insert` direto de cobrança ou de parcela pelo PostgREST é
    recusado, e mudar direto o vencimento de parcela paga também; dar baixa,
    mudar vencimento da parcela em aberto e o Ganho continuam funcionando.
11. Testes de RLS: uma organização não cria, nem reprograma, cobrança de outra
    pelas funções novas, nem lê o registro de alterações da outra.
12. Criar, editar, renomear, dar e desfazer baixa, mudar vencimento e excluir
    deixam, cada um, uma linha em `receivable_changes` com quem fez; a de
    excluir continua lá depois que a cobrança some; ninguém consegue alterar nem
    apagar essas linhas pela API, nem a gestão.
13. Um membro da equipe que não é da gestão (`staff`) consegue editar o valor de
    uma parcela paga.
14. Valor com três decimais (333,335) é recusado pelas duas funções, mesmo
    quando a soma bate.
15. Excluir uma cobrança com parcelas continua funcionando com o registro de
    alterações ligado; excluir um usuário que tem linhas no registro também, e
    o nome dele continua aparecendo nelas.
16. Reenviar o mesmo `criar_cobranca` depois de a cobrança ter sido renomeada
    ou baixada no escritório conta como gravado, sem conflito.
17. Editar parcelas renumeradas (uma parcela nova com vencimento antes das
    outras) grava cada parcela uma vez, e o registro não mostra número
    intermediário.
18. Mudar o vencimento de uma parcela criada sem internet, antes de sincronizar,
    sobe inteiro (data e atividade), com a organização do cliente.

## Fica com o construtor

- O mecanismo que fecha a porta lateral sem quebrar o `ganhar_negocio`.
- O formato exato do `jsonb` e das frases de erro (em português, no estilo das
  de hoje, e as mesmas na tela e no banco).
- Layout da tabela no celular (as três colunas podem empilhar por linha).
- Dividir a entrega em commits; um push só no fim, com a 0074 compatível com o
  código no ar (o costume das entregas 4a/4b). A 0075 é outra entrega.

## Fora deste desenho

- Editar o valor de tabela (desconto) e a moeda.
- Trocar a data do pagamento ou a cotação sem desfazer a baixa.
- A forma de pagamento do lead (já tem partes com valor e forma próprios).
- Trava de versão na edição concorrente.
- O app antigo (Lovable), que não recebe mudança.
