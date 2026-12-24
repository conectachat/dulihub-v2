# Nova cobrança em duas moedas — desenho (24/dez)

Requisito: **REC-13** (`docs/spec.md` §7.7). Decidido com o Renato em 24/dez.
"(nossa)" marca o que o Renato não disse e nós propusemos.

## Por que

Um cliente combinou pagar uma parte em dólar e outra em reais. Ao gerar a
cobrança no perfil dele, aba Financeiro, o Renato não achou como dividir: a
"Nova cobrança" aceita uma moeda só. Dá para criar duas cobranças, uma de cada
vez, mas a tela não diz isso.

É o **caso A**: o combinado **já nasce com as duas partes** (exemplo inventado,
usado em todo este documento: US$ 3.000 + R$ 10.000).

## Objetivo

Registrar o combinado inteiro numa janela só, sem converter nada.

**Fora desta entrega**

- **Caso B**: preço todo em dólar, com um pedaço pago em reais (a baixa em
  outra moeda). É outro problema e mexe no banco e no recebido.
- Juntar as duas cobranças num grupo, com um total único ou exclusão conjunta.
- Acrescentar a segunda parte a uma cobrança que já existe: cria-se outra
  cobrança, como hoje.
- Mudar a moeda depois de criada (continua: excluir e criar de novo).
- A forma de pagamento da oportunidade, que já aceita partes por moeda (FIC-7).

**O que seria um fracasso:** somar real com dólar; deixar a cobrança comum, de
uma moeda, mais trabalhosa; ou fechar a janela com só uma das partes guardada
sem ninguém perceber.

## O que existe hoje

| | |
|---|---|
| Moeda | É da cobrança (`receivables.currency`); as parcelas herdam |
| Criação | `NovaCobranca` (`clientes/[id]/cobrancas.tsx`) → `criarCobranca` (`escritas-locais.ts`) → um item na fila → `criar_cobranca` (0076), tudo-ou-nada por cobrança |
| Ganho | Já cria uma cobrança por parte, cada uma na sua moeda (REC-6) |
| Totais do cliente | Já vêm separados por moeda (`totaisPorMoeda`, CLI-5) |

## Abordagens

| | O que é | Troca |
|---|---|---|
| **A — duas cobranças criadas na mesma janela** (escolhida) | A janela aceita uma segunda parte; cada parte vira uma cobrança | Banco, baixa, anexos, edição e histórico não mudam; é a mesma estrutura do Ganho, uma cobrança por parte. Não há vínculo entre as duas além do nome |
| B — uma cobrança com parcelas em moedas diferentes | A moeda desce para a parcela | Total, saldo, desconto, "a soma fecha" e histórico partem de uma moeda por cobrança: tudo mudaria, com risco para as cobranças existentes |
| C — função nova no banco que cria as duas juntas | Como A, mas tudo-ou-nada entre as duas | Migration e sobreposição novas para um caso raro: mesma pessoa, mesma permissão e mesma conferência antes de enviar |

## O que o Renato vê

```
Nova cobrança
O que está sendo cobrado   [EB-1A — honorários        ]

┌ Parte 1 ───────────────────────────────────────────┐
│ Valor [3.000,00]  Moeda [US$]   Valor de tabela [ ]│
│ Parcelas [À vista]  1º vencimento [24/12]  [Cripto]│
│ 1  3.000,00   24/12   Cripto      Soma fecha ✓     │
└────────────────────────────────────────────────────┘
┌ Parte 2 ──────────────────────────────── Remover ──┐
│ Valor [10.000,00] Moeda [R$]    Valor de tabela [ ]│
│ Parcelas [2x]     1º vencimento [24/12]  [Pix]     │
│ 1  5.000,00   24/12   Pix                          │
│ 2  5.000,00   24/01   Pix         Soma fecha ✓     │
└────────────────────────────────────────────────────┘
Total: US$ 3.000 + R$ 10.000
                      [Cancelar]  [Criar cobranças]
```

### Uma moeda (o caso comum)

A janela fica como hoje, sem moldura nem "Parte 1". A única diferença é o botão
**"+ Adicionar parte em outra moeda"** depois da tabela de parcelas.

### Duas moedas

1. O botão abre a Parte 2, na moeda que a Parte 1 não usa, vazia, à vista,
   vencendo hoje, no Pix (nossa). O que já estava na Parte 1 não muda. O botão
   some: são **no máximo duas partes, uma em cada moeda**.
2. Cada parte tem valor, valor de tabela, parcelas, vencimento, forma e tabela
   próprios, com as regras de hoje (REC-10): dividir igual, ajustar na última
   parcela, 1 a 36 parcelas, a soma fecha com o total **da parte**.
3. As duas moedas nunca se repetem: trocar a moeda de uma parte troca a da
   outra (nossa). Os valores digitados ficam onde estão.
4. A Parte 2 tem **"Remover"**, que volta à janela de uma moeda. Se algo nela
   foi preenchido ou mexido, pergunta antes: "O que foi preenchido na parte 2 se
   perde." (nossa). A pergunta é em linha, como em "Dividir igual de novo": um
   `ConfirmAction` tem formulário próprio, e o envio dele subiria ao da janela.
   Um erro da Parte 2 que estava na tela sai junto (hoje o `FormDialog` guarda o
   erro até o próximo envio; precisa de um jeito de dispensá-lo). A Parte 1 não
   se remove.
5. Abaixo das partes, o total: "Total: US$ 3.000 + R$ 10.000", na ordem das
   partes e no formato de `formatarMoeda` (redondo sem ",00"). Nunca um número só, nunca uma cotação. Parte sem valor não
   aparece nele (nossa).
6. O botão de salvar passa a **"Criar cobranças"** e só libera com as **duas**
   partes fechadas. Parte 2 vazia também trava: preenche-se ou remove-se.
7. Recusa de valor, valor de tabela ou parcelas diz de qual parte é: "Parte 2: O
   valor de tabela não pode ser menor que o valor cobrado" (nossa). O que é comum
   às duas (nome, cliente, sessão) aparece sem prefixo.
8. No celular as partes ficam uma embaixo da outra, e a janela rola, como hoje.
9. Fechar e reabrir começa do zero, com uma parte.

### O que é criado

Duas cobranças comuns do mesmo cliente, com a moeda no fim do nome:
**"EB-1A — honorários (US$)"** e **"EB-1A — honorários (R$)"**. Com uma parte só,
o nome é exatamente o digitado.

O nome é conferido **antes** de receber a moeda: em branco é recusado, como hoje.
O limite de 120 caracteres vale para o nome final, com a moeda (nossa); passando,
nada é criado: "O nome da cobrança é longo demais. Use até 114 caracteres."
(com o sufixo " (US$)", de 6, o mais longo dos dois).

Daí em diante cada uma vive sozinha: baixa, cotação opcional no dólar, anexos,
editar parcelas, renomear, alterações e excluir funcionam como hoje, em cada
cobrança. O recebido do mês não muda de regra.

No cliente de parceiro vale o mesmo. O "uma cobrança por cliente" (24/nov) quer
dizer não juntar clientes na mesma cobrança; com duas moedas, são duas.

## Como grava

- As duas partes são conferidas **antes** de guardar qualquer uma. Recusada uma,
  nada é guardado, e a janela continua aberta com o que foi digitado.
- São **dois itens na fila, um por cobrança**, cada um chamando
  `criar_cobranca` como hoje. Um item só com dois passos não serve: o alvo da
  fila é um, e a baixa feita offline na segunda cobrança não saberia que
  depende dela.
- Os dois itens entram na fila deste aparelho **juntos ou nenhum**, numa
  transação só. Se o aparelho não conseguir guardar, vale a frase de hoje.
- Os itens **não dependem um do outro**: são cobranças completas. E a fila
  ordena pela hora de criação; com hora igual a ordem não é garantida, então
  uma dependência poderia ser enviada antes do que ela espera.
- A organização vem da pessoa, nas duas (I24).

**Limite conhecido:** se o servidor recusar uma das duas, a outra é criada, e a
recusada fica pendente com o motivo, para tentar de novo ou descartar em Configurações › Sincronização. Ela não se corrige no lugar: valor errado se
resolve descartando e criando de novo. É raro **depois** da correção 1 abaixo, e
fica à vista. *Difere do que foi
dito ao Renato em 24/dez, que só a segunda poderia ficar pendente: pode ser
qualquer uma.*

## Falhas de hoje que entram nesta entrega

A revisão de 24/dez achou estas falhas no código em que a janela se apoia. Já
existem com uma moeda; com duas, pesam mais.

1. **O aparelho aceita valor que o banco recusa** (reproduzido). Total com três
   casas decimais ("10.000,005") ou acima do teto da coluna (`numeric(14,2)`)
   libera o botão, a janela fecha, e a cobrança vira conflito que "Tentar de
   novo" nunca resolve. Passa a ser recusado antes de guardar, na Nova cobrança e
   no "Editar parcelas": "Valor com mais de dois decimais." e "Valor alto demais.
   Confira."
2. **A cobrança enviada some da tela se a rede cair logo depois** (M19 da revisão
   de novembro; confirmado lendo `fila.ts` e `sincronizador.ts`). O item sai da
   fila ao subir, e a cópia do aparelho só se atualiza no fim da rodada. Se a
   primeira sobe e a rede cai, só a segunda aparece, e recriar a que "sumiu"
   duplica a cobrança. O item enviado passa a continuar visível até uma leitura
   bem-sucedida trazer a linha, sem ser enviado de novo.
3. **Valor de tabela ilegível é ignorado calado** (reproduzido): "abc" vira "sem
   desconto". Preenchido e ilegível passa a ser recusado: "Confira o valor de
   tabela."
4. **Milhar malformado** (reproduzido): "3000,500" é lido como 3.000.500. Na
   cobrança, passa a ser recusado: "Confira o valor: 3000,500." `parseMoney` é
   usado em outras telas e não muda.
5. **Nome com mais de 120 caracteres, com uma moeda** (reproduzido): a frase sai
   em inglês. Passa a ser "O nome da cobrança é longo demais. Use até 120
   caracteres."

## Quem usa, dados, internet

| | |
|---|---|
| Quem | Quem já cria cobrança hoje; nenhuma permissão nova |
| Banco | Sem migration, sem policy, sem tipo novo |
| LGPD | Nenhum dado novo de cliente, nem no aparelho nem fora dele |
| Sem internet | Funciona igual, com o selo de pendente em cada cobrança |
| Sistemas de fora | Nenhum |

## Critérios de aceite

| # | Critério | Prova |
|---|---|---|
| 1 | US$ 3.000 à vista em cripto + R$ 10.000 em 2x no Pix: nascem duas cobranças, "… (US$)" com 1 parcela e "… (R$)" com 2 de R$ 5.000 | Teste da ação e da tela |
| 2 | Com uma parte, a janela, o nome e o que vai para a fila são os de hoje | Os testes atuais de "Nova cobrança" passam sem mudança |
| 3 | "+ Adicionar parte em outra moeda" abre a Parte 2 na outra moeda, mantém a Parte 1 e some | Teste da tela |
| 4 | Trocar a moeda de uma parte troca a da outra; nunca há duas iguais | Teste da tela |
| 5 | Soma aberta, ou valor vazio, em qualquer das partes: "Criar cobranças" desabilitado | Teste da tela |
| 6 | Mexer na tabela de uma parte não muda a da outra | Teste da tela |
| 7 | Remover a Parte 2 preenchida pergunta antes; confirmado, volta à janela de uma moeda e cria uma cobrança só, sem a moeda no nome | Teste da tela |
| 8 | O total mostra os dois valores lado a lado, sem somar | Teste da tela |
| 9 | Parte 2 recusada na conferência: nada entra na fila, e a mensagem começa com "Parte 2:" | Teste da ação |
| 10 | Falha ao guardar no aparelho: nenhum dos dois itens fica na fila | Teste da fila |
| 11 | Duas moedas iguais, ou mais de duas partes, chegando à ação: recusado, sem gravar | Teste da ação |
| 12 | Uma cobrança recusada pelo servidor não impede a outra de subir | Teste da fila |
| 13 | Baixa offline numa parcela de qualquer das duas espera a cobrança dela | Teste da ação |
| 14 | Sem internet, as duas aparecem na hora com o selo, e os totais em US$ e em R$ ficam separados | Teste da ação, lendo com `cobrancasDoContato` as duas pendentes com as parcelas; teste da tela para o selo e os totais |
| 15 | Nome que passa de 120 caracteres com a moeda, ou nome em branco: recusado com a frase, sem prefixo de parte e sem gravar | Teste da ação |
| 16 | "10.000,005", valor acima do teto, "3000,500" e valor de tabela "abc": recusados com a frase, sem gravar, com uma e com duas moedas; os dois primeiros também em "Editar parcelas" | Teste da ação e da tela |
| 17 | A primeira cobrança sobe e a rede cai na segunda: as duas continuam na tela, uma vez cada; voltando a rede, há duas cobranças no servidor, não três | Teste da fila e da leitura |
| 18 | Depois de uma sincronia completa, nada enviado sobra na fila nem com selo de pendente | Teste da fila |
| 19 | Nome com mais de 120 caracteres, com uma moeda: recusado em português | Teste da ação |
| 20 | No celular (375 px) as duas partes cabem sem rolagem para o lado | Navegador, na organização de teste |

## Fica para quem constrói

Como separar a parte num componente próprio, o formato em que as duas partes vão
no formulário e o nome da função que guarda os dois itens. Os rótulos dos campos
precisam distinguir as partes para leitor de tela.
