# Nova cobrança em duas moedas — Plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development ou superpowers:executing-plans. Passos com checkbox (`- [ ]`). Teste vermelho visto antes do código.

**Objetivo:** a "Nova cobrança" aceita uma segunda parte na outra moeda e cria uma cobrança por parte; e cinco falhas de hoje no mesmo caminho são corrigidas.

**Arquitetura:** nada muda no banco. A conferência dos valores digitados vira uma função pura usada pela tela e pelo schema. A fila ganha o estado `enviada`: o item que subiu continua na sobreposição até uma leitura bem-sucedida. A ação lê uma ou duas partes de campos repetidos do formulário e guarda dois itens numa transação só.

**Tech stack:** Next.js 16, Dexie, Zod, bun, vitest, @testing-library.

**Spec:** `docs/superpowers/specs/2026-12-24-cobranca-em-duas-moedas-design.md` (aprovada pelo Renato em 24/dez, com as cinco correções). Os números "critério N" são os dela.

## Decisões deste plano

| # | Decisão | Por quê |
|---|---|---|
| D1 | As partes vão em **campos repetidos** do mesmo nome (`amount`, `list_amount`, `currency`, `parcelas`), lidos com `getAll`. A quantidade de partes é a de `parcelas` | Com uma parte, o formulário é idêntico ao de hoje (critério 2). Três `parcelas` são detectáveis (critério 11) |
| D2 | O item que subiu passa a `estado: "enviada"`, em **todas** as gravações da fila, não só na cobrança | Um caminho só. A Configuração tem o mesmo defeito (M19) |
| D3 | A linha de item `enviada` aparece **sem** `pendente`: sem selo, e com "Anexar" liberado | Já está no servidor; "Só neste aparelho" seria mentira |
| D4 | A rodada anota os itens `enviada` **antes** de ler, e só apaga esses, depois de leitura sem erro | Um item marcado durante a leitura (outra aba) pode não estar nela |
| D5 | A janela sai de `cobrancas.tsx` (mais de 800 linhas) para `nova-cobranca.tsx` | Ela cresce; o resto do arquivo não muda |
| D6 | `parseMoney` não muda | É usado em outras telas (spec, correção 4) |

## Restrições globais

- `bun`, nunca `npm`. Nunca ler `.env.local`. Nunca `--no-verify`. O push é do Renato.
- Sem migration, sem policy, sem dependência nova.
- Interface e erros em português; tokens de cor e raios do `AGENTS.md`.
- Frases exatas:
  - "+ Adicionar parte em outra moeda" · "Parte 1" · "Parte 2" · "Remover" · "Criar cobrança" · "Criar cobranças"
  - "O que foi preenchido na parte 2 se perde." · "Remover mesmo assim" · "Manter a parte 2"
  - "Total: US$ 3.000 + R$ 10.000" (cada valor por `formatarMoeda`)
  - "Parte N: " antes de erro de valor, valor de tabela ou parcelas, só com duas partes
  - "Valor com mais de dois decimais." · "Valor alto demais. Confira." · "Confira o valor: ‹texto digitado›." · "Confira o valor de tabela."
  - "O nome da cobrança é longo demais. Use até 120 caracteres." (duas partes: "até 114 caracteres.")
- Teto do valor: `999_999_999_999.99` (`numeric(14,2)`).
- A cada tarefa: os testes dela, depois `bun run typecheck`, `bun run lint` e `bun run test` em paralelo.
- **Não há `.env.local` nesta máquina** (visto em 24/dez). Sem ele não rodam a suíte de RLS, a fumaça nem o navegador com login. Eles são provados no CI, que tem as credenciais e roda em pull request para o `main`, **antes** de publicar. Abrir o pull request exige enviar o ramo: só com o sim do Renato. Se ele puser o `.env.local` aqui, rodam aqui; nunca abrir o arquivo.
- Nada se declara provado sem ter rodado: o que faltar entra na entrega como "não rodado".

## Foco da revisão

1. **Item `enviada` reenviado**: uma rodada nova, com a leitura ainda falhando, não pode mandar o item outra vez — T2.
2. **Gravar por cima do que já subiu e ainda não desceu** (criar, subir, cair a rede, dar baixa): a baixa aparece e sobe normalmente — T2.
3. **Sair do app com só itens `enviada`**: não avisa "ainda não subiu" — T2.
4. **Trocar a moeda depois de digitar**: valores, tabela e parcelas mexidas ficam na parte em que estavam — T4.
5. **Remover a Parte 2 com Enter ou clique** não envia o formulário — T4.

---

### Tarefa 1: Valores e nome recusados antes de guardar

Correções 1, 3, 4 e 5 da spec; critérios 16 e 19.

**Arquivos:**
- Modificar: `src/lib/numbers.ts`, `src/lib/plano-de-parcelas.ts`, `src/features/financeiro/schema.ts`, `src/app/(app)/clientes/[id]/cobrancas.tsx`
- Testar: `src/lib/numbers.test.ts`, `src/lib/plano-de-parcelas.test.ts`, `src/features/financeiro/escritas-locais.test.ts`, `src/app/(app)/clientes/[id]/cobrancas.test.tsx`

**Interfaces — produz:**
- `erroDoValorDigitado(texto: string | null | undefined): string | null` em `src/lib/numbers.ts`. Nulo para vazio, para texto sem número e para valor bom.
- `erroDoPlano(total, linhas)`: mesma assinatura; passa a aplicar `erroDoValorDigitado` a cada `linha.amount`.

- [ ] **Passo 1: testes vermelhos da função**

```ts
describe("erroDoValorDigitado", () => {
  it.each(["", "abc", "3000", "3.000", "3,000.00", "10.000,00", "3000,5", "1.234.567,89", "0,01", "999.999.999.999,99"])(
    "aceita %s", (t) => expect(erroDoValorDigitado(t)).toBeNull());
  it.each(["3000,500", "0,500", "1.2.3", "12.34,56"])("milhar malformado: %s", (t) =>
    expect(erroDoValorDigitado(t)).toBe(`Confira o valor: ${t}.`));
  it("três casas", () => expect(erroDoValorDigitado("10.000,005")).toBe("Valor com mais de dois decimais."));
  it("acima do teto", () => expect(erroDoValorDigitado("1.000.000.000.000,00")).toBe("Valor alto demais. Confira."));
});
```

Em `plano-de-parcelas.test.ts`: linha "3000,500" → `erroDoPlano` devolve "Confira o valor: 3000,500."; linha "-5" continua "Informe um valor maior que zero.".

- [ ] **Passo 2: rodar** `bun x vitest run src/lib/numbers.test.ts src/lib/plano-de-parcelas.test.ts`. Esperado: FALHA, função não existe.

- [ ] **Passo 3: implementar.** Milhar bem formado é `[1-9]\d{0,2}` seguido de grupos de três com o **mesmo** separador, conferido só quando `lerNumero` leria aquele separador como milhar. Decimais: `Number(n.toFixed(2)) !== n` (a tolerância `1e-6` de hoje dá falso erro em valor muito alto; sai de `erroDoPlano`). Ordem em `erroDoPlano`: quantidade, maior que zero, `erroDoValorDigitado`, soma.

- [ ] **Passo 4: testes vermelhos da ação**, em `escritas-locais.test.ts`. Cada caso espera a frase e `await fila.fila.count()` igual a 0:

| Ação | Campo | Frase |
|---|---|---|
| `criarCobranca` | `amount: "10.000,005"`, parcela 10000 | "Valor com mais de dois decimais." |
| `criarCobranca` | `amount: "1.000.000.000.000,00"`, parcela igual | "Valor alto demais. Confira." |
| `criarCobranca` | `amount: "3000,500"`, parcela 3000500 | "Confira o valor: 3000,500." |
| `criarCobranca` | `list_amount: "abc"` | "Confira o valor de tabela." |
| `criarCobranca` | `list_amount: "40.000,999"` | "Confira o valor de tabela." |
| `criarCobranca` | `title: "a".repeat(121)` | "O nome da cobrança é longo demais. Use até 120 caracteres." |
| `editarParcelas` | `amount: "31.000,005"` | "Valor com mais de dois decimais." |
| `editarParcelas` | `amount: "1.000.000.000.000,00"`, parcela igual | "Valor alto demais. Confira." |

E `list_amount: ""` continua aceito, gravando `null`.

- [ ] **Passo 5: implementar no `schema.ts`**, em `cobrancaSchema` e `parcelasSchema`. Conferir o texto cru **antes** de `parseMoney`. Valor de tabela preenchido (`trim() !== ""`) que não dá número, ou com qualquer erro de `erroDoValorDigitado`, usa "Confira o valor de tabela.". Os erros mantêm `path` `amount` / `list_amount` / `parcelas` / `title`: a tarefa 3 depende disso.

- [ ] **Passo 6: teste vermelho da tela.** Na Nova cobrança, "Valor cobrado" com "10.000,005" mostra "Valor com mais de dois decimais." e "Criar cobrança" fica desabilitado; idem "Mudar o total" no "Editar parcelas" com "Salvar".

- [ ] **Passo 7: implementar na tela.** `FieldError` (`pequeno`) sob cada um dos dois campos, e `podeSalvar` exige `erroDoValorDigitado(texto) === null`.

- [ ] **Passo 8: verificar e fazer o commit** `fix(financeiro): valor que o banco recusa não sai do aparelho`.

---

### Tarefa 2: O que subiu continua na tela até a leitura

Correção 2; critérios 17 e 18; foco 1, 2 e 3.

**Arquivos:**
- Modificar: `src/lib/local/fila.ts`, `src/lib/local/sobreposicao.ts`, `src/lib/local/sincronizador.ts`, `src/components/sair.tsx`, `src/app/(app)/configuracoes/[section]/bandeja.tsx`
- Testar: os `.test` de cada um, `src/features/financeiro/escritas-locais.test.ts`, `tests/rls/fila.test.ts`

**Interfaces — produz:**
- `ItemDaFila["estado"]: "pendente" | "conflito" | "enviada"`
- `esperaServidor(item: ItemDaFila): boolean` em `fila.ts`: verdadeiro para `pendente` e `conflito`.
- `drenar(...)`: mesma assinatura; o item aceito fica com `estado: "enviada"` e `enviada_em` preenchido, por `gravarSeIgual`. Só envia item `pendente`.

- [ ] **Passo 1: testes vermelhos da fila** (`fila.test.ts`)
  - "o item aceito fica como enviada, com a hora": `[fila.itens[0].estado, fila.itens[0].enviada_em !== null]` igual a `["enviada", true]`.
  - "enviada não sobe de novo": duas `drenar` seguidas, `rede.chamadas` com 1 chamada.
  - "a 1ª sobe, a rede cai na 2ª": `transporte({ erros: [null, QUEDA] })`, estados `["enviada", "pendente"]`; nova `drenar` sem erro chama só a 2ª.
  - "recusa de uma cobrança não segura a outra" (critério 12): dois itens `rpc` sem `depende`, o 1º recusado; estados `["conflito", "enviada"]`.
  - Os testes atuais que esperam a fila vazia depois do sucesso (linhas 156, 171, 241, 316 e 372) passam a esperar o item `enviada`. O mesmo em `tests/rls/fila.test.ts:224`. Os demais não mudam.

- [ ] **Passo 2: testes vermelhos da sobreposição** (`sobreposicao.test.ts`)
  - `criar_cobranca` enviada aparece em `receivables` e `installments`, e `linha.pendente` é `undefined`.
  - Criação `enviada` seguida de `update` `pendente` na mesma linha: vale o patch, e `pendente` é `true`.
  - `delete` enviado: a linha do espelho continua escondida.

- [ ] **Passo 3: testes vermelhos do sincronizador** (`sincronizador.test.ts`; `drenar` e `sincronizar` já são simulados; pôr os itens por `filaDoUsuario("u1").fila`)
  - Leitura sem erro: o item `enviada` sai; `pendente` e `conflito` ficam.
  - Leitura com `error: "Failed to fetch"`: o item `enviada` fica.
  - Item gravado como `enviada` **durante** a leitura: fica até a rodada seguinte.
  - `definirEstado` recebe `pendentes: 0, conflitos: 0` com só `enviada` na fila.

- [ ] **Passo 4: testes vermelhos de quem conta a fila.** Com só um item `enviada`: `Sair` não abre o aviso (`sair.test.tsx`) e a bandeja mostra "Tudo salvo no servidor. Nada esperando neste aparelho." (`bandeja.test.tsx`).

- [ ] **Passo 5: rodar** `bun x vitest run src/lib/local src/components/sair.test.tsx "src/app/(app)/configuracoes"`. Esperado: FALHA só nos testes novos ou mudados.

- [ ] **Passo 6: implementar.** Na sobreposição, a marca de item `enviada` é `{}`. Em `umaRodada`, listar os `enviada` depois de `drenarFila` e antes de `sincronizar`; sem erro, `apagarSeIgual` em cada um **depois** de o espelho estar gravado. `Sair` e bandeja filtram por `esperaServidor`. Atualizar o comentário do topo de `fila.ts` e o de `sobreposicao.ts` com o estado novo.

- [ ] **Passo 7: teste de ponta** (`escritas-locais.test.ts`; critério 17 e foco 2). Dois itens `criar_cobranca`; `drenar` com transporte falso que aceita o 1º e cai no 2º; `cobrancasDoContato` devolve as duas, uma vez cada. `darBaixa` numa parcela da que subiu aparece paga. Nova `drenar` com rede: cada id de cobrança foi aceito uma vez só.

- [ ] **Passo 8: verificar (RLS conforme as restrições) e fazer o commit** `fix(local): o que subiu continua na tela até a leitura trazer`.

---

### Tarefa 3: A ação cria uma ou duas cobranças

Critérios 1, 2, 9, 10, 11, 13, 14 e 15.

**Arquivos:**
- Modificar: `src/lib/local/fila.ts`, `src/lib/local/banco-da-fila.ts`, `src/features/financeiro/schema.ts`, `src/features/financeiro/escritas-locais.ts`
- Testar: `src/lib/local/banco-da-fila.test.ts` (criar), `src/features/financeiro/escritas-locais.test.ts`

**Interfaces:**
- Consome: os `path` de erro da tarefa 1.
- Produz:
  - `ArmazemDaFila.gravarJuntos(itens: ItemDaFila[]): Promise<void>`: todos ou nenhum. No Dexie, `bulkPut` dentro de `transaction("rw", banco.fila, …)`. Os armazéns falsos dos testes (`fila.test.ts`, `tests/rls/fila.test.ts`) ganham o método.
  - `enfileirarJuntos(armazem: ArmazemDaFila, novas: Parameters<typeof enfileirar>[1][]): Promise<ItemDaFila[]>` em `fila.ts`.
  - `criarCobranca(prev, formData)`: mesma assinatura; aceita campos repetidos (D1).

- [ ] **Passo 1: teste vermelho da gravação conjunta** (critério 10), com `fake-indexeddb`: `gravarJuntos([bom, ruim])`, em que `ruim` leva uma função num campo (o IndexedDB recusa clonar), rejeita, e `banco.fila.count()` é 0.

- [ ] **Passo 2: testes vermelhos da ação.** Auxiliar `duasPartes(extra?)`: um `FormData` com `append` repetido, na ordem US$ 3.000 (uma parcela em cripto) e R$ 10.000 (duas de 5.000 no Pix), título "EB-1A — honorários".
  - Critério 1: dois itens; cada `alvo` é o id da própria cobrança; `depende` `[]`; pares título/moeda/valor `["EB-1A — honorários (US$)", "USD", 3000]` e `["EB-1A — honorários (R$)", "BRL", 10000]`; parcelas `[3000]` e `[5000, 5000]`; `organization_id` da pessoa nas duas.
  - Critério 2: com uma parte, título sem sufixo (os testes atuais não mudam).
  - Critério 9: `list_amount` da 2ª menor que o valor → "Parte 2: O valor de tabela não pode ser menor que o valor cobrado", fila vazia. O mesmo defeito na 1ª → "Parte 1: …".
  - Critério 11: duas em BRL → "Cada parte precisa de uma moeda diferente."; três `parcelas` → "A cobrança veio num formato inválido."; quantidades diferentes de `amount` e `parcelas` → a mesma frase. Fila vazia nos três.
  - Critério 13: `darBaixa` numa parcela da 2ª cobrança tem `depende` contendo o id dela, e não o da 1ª.
  - Critério 14: `cobrancasDoContato` devolve as duas com `pendente: true` e as parcelas dentro.
  - Critério 15: título de 115 letras com duas partes → "O nome da cobrança é longo demais. Use até 114 caracteres."; título `"   "` → "Informe o que está sendo cobrado". Sem "Parte", fila vazia. Título de 114 passa.

- [ ] **Passo 3: rodar** `bun x vitest run src/lib/local src/features/financeiro`. Esperado: FALHA nos novos.

- [ ] **Passo 4: implementar.** Ordem na ação: formato e quantidade; nome; moedas diferentes; cada parte por `cobrancaSchema` com o nome já com sufixo; contexto e organização; `enfileirarJuntos`; uma `sincronizarAgora`. O prefixo entra só para `path[0]` em `amount`, `list_amount` e `parcelas`. `list_amount` ausente (não enviado) vale nulo, como hoje. Sufixos: `USD` → " (US$)", `BRL` → " (R$)".

- [ ] **Passo 5: verificar e fazer o commit** `feat(financeiro): criar cobrança com uma parte por moeda`.

---

### Tarefa 4: A janela com a segunda parte

Critérios 1 a 8 e 14; foco 4 e 5.

**Arquivos:**
- Criar: `src/app/(app)/clientes/[id]/nova-cobranca.tsx` (recebe `NovaCobranca`, `Campos` e auxiliares de `cobrancas.tsx`)
- Modificar: `src/app/(app)/clientes/[id]/cobrancas.tsx` (só importa), `src/components/form-dialog.tsx`
- Testar: `cobrancas.test.tsx`, `src/components/form-dialog.test.tsx`

**Interfaces — produz:**
- `NovaCobranca({ personId }: { personId: string })`, exportada.
- `useDispensarErro(): () => void` em `form-dialog.tsx`: esconde o erro da última resposta; a resposta seguinte aparece normalmente. Fora de um `FormDialog`, lança, como `useDispensarAviso`.

- [ ] **Passo 1: mover sem mudar.** Extrair o componente; `bun x vitest run "src/app/(app)/clientes/[id]/cobrancas.test.tsx"` continua verde. Commit `refactor(financeiro): nova cobrança em arquivo próprio`.

- [ ] **Passo 2: teste vermelho do `useDispensarErro`** em `form-dialog.test.tsx`: a ação recusa com "x"; um filho chama o hook; "x" some; novo envio recusado com "x" mostra "x" de novo.

- [ ] **Passo 3: testes vermelhos da janela.** `parte(n)` é `within(screen.getByRole("group", { name: \`Parte ${n}\` }))`.
  - Critério 2: com uma parte, não há `group` "Parte 1", e o `FormData` enviado tem um valor em `getAll` de cada campo.
  - Critério 3: "+ Adicionar parte em outra moeda" abre a Parte 2 em `USD` quando a 1 é `BRL`, e em `BRL` quando a 1 é `USD`; a Parte 1 mantém valor e tabela mexida; o botão some.
  - Critério 4 e foco 4: mudar a moeda da Parte 1 para `USD` deixa a 2 em `BRL`; valores e parcelas mexidas ficam na parte em que estavam.
  - Critério 5: "Criar cobranças" desabilitado com a Parte 2 vazia, com a soma aberta na 1 e com a soma aberta na 2; habilitado com as duas fechadas.
  - Critério 6: "Valor da parcela 1" da Parte 1 não altera a Parte 2.
  - Critério 7 e foco 5: "Remover" com a Parte 2 intocada remove direto. Com valor, com valor de tabela ou com parcela mexida, mostra a frase; "Manter a parte 2" conserva; "Remover mesmo assim" volta a "Criar cobrança" e a um campo de cada. `criarCobranca` não é chamada em nenhum desses cliques. O erro "Parte 2: …" na tela some ao remover.
  - Critério 8: "Total: US$ 3.000 + R$ 10.000", com o espaço duro do `Intl` normalizado, na ordem das partes; parte sem valor não aparece.
  - Critério 1: o envio leva `getAll("amount")`, `getAll("currency")` e `getAll("parcelas")` com dois valores, na ordem da tela.
  - Critério 14: com duas cobranças pendentes na lista, dois selos "Só neste aparelho" e os grupos "Totais em USD" e "Totais em BRL".
  - Reabrir a janela começa com uma parte vazia.

- [ ] **Passo 4: implementar.** Estado: lista de uma ou duas partes `{ campos, linhas, mexida }`, com o valor de tabela dentro de `campos` (hoje é campo solto). Um componente por parte, sempre no mesmo `div`, que só ganha `role="group"`, `aria-label`, título e borda (`rounded-2xl border p-3`) com duas partes: assim adicionar a segunda não remonta a primeira nem tira o foco. `id` de campo distinto por parte. "Dividir igual de novo" e a confirmação ficam por parte. Todo botão novo é `type="button"`; **não** usar `ConfirmAction` aqui. `podeSalvar` exige as duas partes boas.

- [ ] **Passo 5: rodar** os dois arquivos de teste. Esperado: PASSA, com os testes antigos de "Nova cobrança" sem edição.

- [ ] **Passo 6: verificar e fazer o commit** `feat(financeiro): nova cobrança com parte em outra moeda`.

---

### Tarefa 5: Prova no navegador, revisão e documentação

- [ ] **Passo 1: `bun run build`.** Com `.env.local`, também o servidor pelas ferramentas `servers_*` e `bun run test:fumaca`; sem ele, a fumaça fica com o CI do pull request.
- [ ] **Passo 2: navegador.** Sem `.env.local`, a largura se confere numa página provisória, fora do commit, que desenha a `NovaCobranca` sem login; o percurso completo com gravação fica para o Renato, com o roteiro na entrega. Com ele, usar conta e cliente da organização de teste (critério 20). Em 1280 px e em 375 px: criar US$ 3.000 + R$ 10.000 em 2x; conferir as duas cobranças, os totais separados e que `document.documentElement.scrollWidth <= innerWidth` com a janela aberta. Excluir as duas no fim.
- [ ] **Passo 3: documentação.** `docs/spec.md`: REC-13 ✅. `docs/plano.md`: linha do Financeiro, contagem de testes e seção curta da entrega. `docs/revisao-2026-11.md`: M19 resolvido. `AGENTS.md`: na tabela de UI, `erroDoValorDigitado` para valor digitado e `useDispensarErro`; na regra da fila, item que sobe fica `enviada` até a leitura.
- [ ] **Passo 4: verificação final**: tipos, lint e `bun run test` em paralelo; a suíte de RLS sozinha, aqui ou no CI.
- [ ] **Passo 5: revisão de código** (`superpowers:requesting-code-review`) do intervalo inteiro, com a spec como requisito. Crítico e Importante se corrigem, com teste; o recusado fica registrado no `docs/plano.md`.
- [ ] **Passo 6: commit** `docs: nova cobrança em duas moedas entregue (REC-13)` e entregar ao Renato, com o comando de push.

## Cobertura

| Critérios da spec | Tarefa |
|---|---|
| 1, 2, 14 | 3 e 4 |
| 3 a 8 | 4 |
| 9, 10, 11, 13, 15 | 3 |
| 12, 17, 18 | 2 |
| 16, 19 | 1 |
| 20 | 5 |
