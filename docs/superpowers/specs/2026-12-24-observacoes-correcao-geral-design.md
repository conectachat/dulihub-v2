# Correção geral das Observações — desenho (24/dez)

Estado: **aprovada pelo Renato em 24/dez**, com as quatro decisões abaixo.
Revisada antes do código (11 achados incorporados). Requisito: PRO-4 em
`docs/spec.md` §7.6.

## Por que

O Renato criou dois toggles nas Observações do Guilherme e não conseguiu
escrever dentro do primeiro. A revisão que ele pediu em seguida (dois
revisores, 24/dez) achou quatro defeitos críticos e uma dezena de importantes
na aba inteira. Um já alterou dado real: nas Observações de um cliente,
"26/11/2026" virou "26/1½026".

Requisito PRO-4, por extenso: **o que se digita não se perde nem muda
sozinho; "Salvo" só aparece quando está salvo; e quem conhece o Notion usa os
blocos sem travar.**

## O que o banco mostra (24/dez, só leitura)

- 17 páginas; 9 com texto; uma pessoa por página; nenhum arquivo anexado.
- Nenhuma sessão gravada começa com pedaço faltando: S2 não aparece no banco.
  S1 não deixa rastro, então não se sabe se ocorreu.
- 7 páginas têm mais de 50 pedaços e vão compactar na próxima abertura.
- A última migration na `main` é a 0081. A daqui é a **0082** (conferir de
  novo ao começar).

## Fora do escopo

Guardar aberto/fechado do toggle entre visitas; IA, comentários e sugestões;
ler as Observações offline (OFF-3); validar no servidor o conteúdo do Yjs
(um membro ainda pode, pela API, gravar um snapshot falso na própria
organização); limpar arquivo órfão do depósito.

---

## Decisões do Renato (24/dez)

| | Pergunta | Decidido |
|---|---|---|
| D1 | Shift+Tab numa linha no meio de um toggle | Só ela sai, indo para logo abaixo do toggle; as outras continuam dentro |
| D2 | Texto que o banco nunca vai aceitar (processo apagado, acesso retirado) | Avisar e deixar copiar; só descarta com confirmação |
| D3 | Sessão vencida e **outra conta** entra no mesmo computador: o texto que não subiu | Continuar apagando, pela privacidade do cliente. É a única perda aceita aqui |
| D4 | Aspas retas viram curvas ao digitar | Manter |

---

## Parte 1 — Salvamento (sem migration)

**S0. Parar de compactar até a 0082.** A função atual é a única operação que
apaga texto do banco. Com S3, página com muitos pedaços abre inteira sem ela.
A Parte 2 religa.

**S1. Falha ao abrir não vira página editável.** Se a carga falha, o editor
não aparece e **o provedor** repete a carga com espera (3 s, 6 s, 12 s, até
30 s) e na hora em que a rede volta. Estado próprio, "falhou-ao-abrir": "Não
foi possível abrir. Tentando de novo...". O "erro" de hoje continua sendo só o
de gravação.

**S2. O editor só se liga ao documento depois de o texto chegar.** Ordem:
carregar → ler o depósito → semear, se vazia →
`init({ value: null, autoConnect: false })` → mostrar.

- O provedor é criado por nós, com o documento e a presença do plugin, e
  entregue como instância. O prazo de 5 s do Plate deixa de participar: com o
  documento vazio, ele põe na tela um parágrafo que não existe no Yjs, e o que
  se digita ali não é salvo (provado).
- `init` roda **uma vez** por editor; a segunda chamada lança erro. Por isso a
  repetição do S1 mora no provedor.
- O ouvinte do documento é ligado antes da carga, como segunda defesa.
- A semente usa o guid (`paginaId`) e o valor de hoje, para coincidir com a de
  abas antigas e a de quem abre junto. Se a página continuar sem blocos —
  alguém apagou todos, e o Yjs ignora semente repetida —, cria-se um parágrafo
  comum. Excluir o último bloco deixa um parágrafo vazio no lugar.

**S3. Leitura completa.** `carregar` e `buscarDepois` paginam por `id` até vir
página **vazia** (o servidor pode devolver menos que o pedido). Os pedaços são
lidos **primeiro** e o snapshot **depois**: o que for compactado entre as duas
leituras já está no snapshot.

**S4. O texto do aparelho sobe sozinho, uma vez e em nome de quem escreveu.**

- Fechada, a página termina a gravação em andamento e faz **uma** tentativa
  com o resto. Falhou, não reagenda: o depósito passa a ser do sincronizador.
- O sincronizador geral sobe a tabela local `observacoes` logo após a fila e
  antes do espelho, com `try` próprio e só com a sessão da mesma pessoa. Pula
  página aberta nesta aba; trata cada página à parte; só apaga o pedaço depois
  da confirmação.
- Sem depósito (aba anônima), a página fechada continua tentando apenas
  enquanto a sessão for da mesma pessoa.
- Recusa definitiva (42501, 23503, página inexistente) não é repetida a cada
  minuto nem trava as outras páginas. Ver D2.
- O pedaço guardado leva `organization_id`, sem índice e sem mudar
  `VERSAO_DA_FILA`; pedaço antigo tem a organização lida da página.
- Texto que sobe assim não muda "Editado por" até a página ser aberta. Aceito.

**S5. Quem cria o provedor o destrói**, conectado ou não, e destruir duas
vezes é inofensivo. `destruir()` (que transmite a saída) vem antes de
`disconnect()`. `iniciar` confere se foi destruído depois de cada espera. No
StrictMode, reabrir restaura a presença.

**S6. A limpeza do depósito corre fora da fila.** Confirmado o banco, a fila
segue; o pedaço sai do depósito quando a chave chegar. Esperar a chave na fila
pararia a gravação por até 25 s com rede ruim. Ler o depósito ao abrir tem
prazo de 2 s; estourado, a página abre e a recuperação continua por trás.

### Aceite

| | Dado / quando | Então |
|---|---|---|
| S0 | Abro página com 60 pedaços | `compactar_pagina` não é chamada |
| S1 | A leitura falha uma vez e volta | O editor não aparece antes; depois abre com o texto, sem recarregar |
| S2 | A leitura leva 6 s, com texto no banco | Não há onde digitar antes; a tela tem exatamente os blocos do banco; o que digito no último está no **Y.Doc** e é lido por quem abre depois |
| S2 | O mesmo, em página vazia, e em página de que apagaram tudo | Um parágrafo só, e o que digito está no Y.Doc |
| S2 | Duas pessoas abrem página vazia juntas | Um parágrafo só |
| S2 | Abro página com texto | Nenhum pedaço é gravado só por abrir |
| S3 | 2.500 pedaços, com o banco falso limitado a 1.000 por leitura | Abre inteira |
| S4 | Digito com uma gravação em voo e troco de aba | Quem abre depois lê tudo |
| S4 | Digito offline, saio da página, a rede volta | O texto sobe em até 1 min e o aviso de Sair some |
| S4 | Há pedaço de página inexistente | Os das outras páginas sobem |
| S4 | Saio da conta e outra pessoa entra | Nada meu sobe em nome dela |
| S5 | Entro e saio antes de o canal conectar, e volto | O tempo real funciona; ninguém me vê "editando" depois de sair |
| S6 | O banco confirma antes de o depósito responder | O depósito termina vazio |
| S6 | O depósito nunca responde | A página abre e o texto sobe |

## Parte 2 — Banco (migration 0082)

**B1. Compactar não apaga o que não viu.** `project_pages.snapshot_version
bigint not null default 0`. A função passa a ser
`compactar_pagina(p_page uuid, p_snapshot bytea, p_ids bigint[], p_versao bigint)
returns bigint`:

1. Grava o snapshot e soma 1 à versão **só se** a versão for `p_versao`. Zero
   linhas: devolve nulo e não apaga nada.
2. Apaga só `id = any(p_ids)` daquela página.
3. Devolve a versão nova, que o cliente guarda.

Continua `security invoker`, com a marca `app.compactando`. A assinatura
antiga é apagada; aba com o app velho recebe erro, que ela já ignora.

**Abrir não é editar.** A função não toca `content` nem `updated_by`, e o
gatilho `project_pages_set_updated_at` (0028), que carimba a data em qualquer
update, é recriado para não disparar quando a versão do snapshot muda.

**B2. Quem dormiu recebe o que foi compactado.** Snapshot e versão vêm **no
mesmo select**. `reconectar` lê os pedaços novos e depois a versão; se ela
mudou, relê o snapshot. A versão guardada é a do snapshot aplicado.

**B3. A página não se apaga.** A policy `for all` de `project_pages` vira
select, insert e update. A cascata do processo continua valendo.

**B4.** Pedaço só entra com `created_by = auth.uid()`.

Publicação: migration primeiro, app depois.

### Aceite

| | Dado / quando | Então |
|---|---|---|
| B1 | Duas compactações com a mesma versão | A segunda devolve nulo; nada é gravado nem apagado |
| B1 | Um pedaço de id menor aparece depois da leitura | Sobrevive à compactação |
| B1 | Compacto página de outra pessoa | `updated_at`, `updated_by` e `content` iguais aos de antes |
| B1 | A Duli compacta página do parceiro | Devolve nulo; a página continua igual (hoje o teste espera erro: muda junto) |
| B2 | Fico offline, outro escreve e um terceiro compacta; volto | Vejo tudo sem recarregar |
| B3 | Membro manda apagar a página pela API | A linha e os pedaços continuam lá (a API responde zero linhas, não erro) |
| B4 | Insiro pedaço em nome de outro | Recusado |

## Parte 3 — Editor (sem migration)

O conteúdo de um toggle são os **blocos seguintes com recuo maior**. Uma
função pura só, `blocosDoToggle`, ao lado de `toggleVazio`, responde quem está
dentro. E uma regra geral: **nenhuma ação local esconde texto que estava
visível; se fosse esconder, o toggle abre.**

**T0.** Toggle aberto e vazio convida a escrever. *Pronto.*

**T1. Apagar encostado num toggle fechado não apaga o escondido.** Backspace
no começo do bloco seguinte, ou Delete no fim do título: se o bloco a remover
está vazio, só ele sai; senão, o toggle abre e nada é apagado naquele toque.
"Vazio" é sem texto **e** sem `blocosDoToggle`. No Delete, "seguinte" é o
próximo bloco **visível**.

**T2. O toggle anda inteiro.** A regra mora na **seleção**: mover, excluir,
duplicar, copiar, recortar e mudar o recuo ampliam a seleção com
`blocosDoToggle`, por menu, teclado ou alça. "Transformar em" e "Alinhar" não
ampliam.

**T3. O "/" respeita o recuo** do bloco em que foi chamado; lista soma 1. O
Plate apaga o recuo de tipo não listado, então `IndentKit` **e** `ListKit`
passam a aceitar destaque, tabela, colunas, divisor, sumário, arquivo, áudio,
vídeo e incorporado. Tab dentro da tabela continua sendo da tabela. Aba com o
app velho ainda tira esse recuo: publicada a Parte 3, todos recarregam.

**T4. Nada some.** Vale a regra geral para Tab, para transformar em toggle e
para soltar um bloco embaixo de um toggle fechado.

**T5. Sair pelo teclado.** Enter em título vazio **sem conteúdo** vira
parágrafo. Enter em linha vazia sai do toggle **só se ela é a última** dele; no
meio, cria outra linha igual. Em item de lista vazio, o primeiro Enter tira o
marcador e continua dentro. Shift+Tab no meio: D1.

**T6.** Toggle não é oferecido dentro de coluna nem de tabela, onde o Plate
não sabe recolher.

**E1. "Transformar em" só onde faz sentido.** Tabela, colunas, mídia, divisor
e sumário não são transformados e o menu não aparece neles; em seleção mista,
ficam como estão e o resto muda. Citação e código são desembrulhados antes,
linha a linha, de trás para frente, porque desembrulhar desloca os seguintes.
A regra mora em `setBlockType` e vale para o menu do bloco e a barra.

**E2. O editor não reescreve o que se digita.** Saem frações, ©/®/™,
sobrescrito, subscrito, igualdades, comparações, operadores e a seta de `<=`.
Ficam as outras setas, aspas (D4) e pontuação. Texto já alterado não é
corrigido sozinho.

**E3. Sempre dá para escrever no fim**, sem `TrailingBlockPlugin`: ele grava só
por abrir, quebra o desfazer e duplica com duas pessoas (provado).

- Inserir divisor, tabela, código, colunas, sumário ou arquivo no fim cria o
  parágrafo seguinte **na mesma operação**.
- Página que já termina assim mostra uma área clicável abaixo; o parágrafo
  nasce no clique, como em T0.

**E4.** `/imagem` abre o envio de arquivo, como `/arquivo` já faz.

### Aceite

| | Dado / quando | Então |
|---|---|---|
| T1 | Toggle fechado com 2 linhas; Backspace no início do parágrafo de baixo; e Delete no fim do título | As 2 linhas continuam dentro do toggle |
| T1 | Toggle A fechado e, abaixo, B de título vazio com conteúdo; Backspace em B | O conteúdo de B não vai para A |
| T2 | Arrasto, excluo, duplico e faço Ctrl+X/Ctrl+V de um toggle fechado | O conteúdo vai junto e nada muda de dono |
| T2 | Tab no título | O conteúdo recua junto |
| T3 | `/destaque`, `/tabela` e `/divisor` entre duas linhas de um toggle; fecho | O bloco e as duas linhas somem juntos |
| T4 | Tab no parágrafo abaixo de toggle fechado | O toggle abre e o cursor fica no texto |
| T5 | Dois Enter no fim do conteúdo | O cursor está fora do toggle |
| T5 | Enter em linha vazia no meio | Os blocos de baixo continuam dentro |
| T6 | "/" dentro de coluna | Toggle não aparece |
| E1 | Botão direito numa tabela | Não há "Transformar em"; a página não quebra |
| E1 | Código de 3 linhas + parágrafo selecionados → Título | 4 títulos, na ordem |
| E2 | Digito "26/11/2026", "1/2/2026", "203(b)(1)(C)", "R$ 1/3", "~5 mil", "renda <= 5" | Fica exatamente isso |
| E3 | `/divisor` em página vazia | Continuo digitando abaixo; Ctrl+Z volta ao que era |
| E3 | Abro página que termina em divisor | Nada é gravado; clicando abaixo, escrevo |
| E4 | `/imagem` | Escolho um arquivo; nada em inglês |

## Parte 4 — Ajustes menores

| | Então |
|---|---|
| M1 | O menu "Transformar em" da barra mostra "Lista numerada" inteiro |
| M2 | `/2 colunas` e `/3 colunas` deixam o cursor na primeira |
| M3 | Tabela inserida em linha vazia não deixa linha sobrando acima |
| M4 | Tab na última célula cria uma linha |
| M5 | `---` vira divisor sem texto dentro |
| M6 | Botões de tabela, colunas e barra têm nome acessível |
| M7 | Sem "Bytes", "Notion Formula" e "ASCII Art" na tela |
| M8 | Cor por token em `toc-node`, `media-preview-dialog`, `code-block-node`, `media-embed-node` e `media-video-node`; a paleta que a pessoa escolhe em `font-color-toolbar-button` é conteúdo e fica |
| M9 | Falha de `gravarConteudo` é registrada e repetida na próxima pausa |

## Como se prova

- Cada linha de aceite tem um teste vermelho antes. Sincronia em
  `src/features/pages/*.test.ts(x)`, conferindo o Y.Doc e não só a tela;
  `supabase-falso.ts` ganha teto de linhas, atraso e falha. Editor com os
  plugins reais **e o Yjs**. Banco em `tests/rls/paginas.test.ts`, na
  organização de teste.
- T1, T4, arrastar e recortar se conferem também em navegador: o jsdom não
  reproduziu T1.
- Com duas sessões da conta de teste, no banco real: S5, B1 e B2.
- `bun run verify`, build, fumaça e revisão de código no fim.

## Ordem

Trazer a `main` → Parte 1 → Parte 2 → Parte 3 → Parte 4. O banco vem antes do
editor porque aba com o app velho ainda compacta do jeito perigoso até a 0082
entrar. Cada parte é publicável sozinha. A migration só é aplicada com o OK do
Renato.

A documentação muda no mesmo trabalho: PRO-4 em `docs/spec.md`, I22, M14 e
M23 em `docs/revisao-2026-11.md`, `docs/banco.md` e `docs/plano.md`.

## Revisão final (24/12/2026)

Dois revisores, um no salvamento e no banco, outro no editor. Corrigidos, cada
um com o teste que o reproduz: troca de conta na mesma aba (S4); Shift+Tab em
toggle na margem; "Transformar em" sobre citação com imagem ou tabela, e com
vários parágrafos da mesma citação; cursor que ia para o fim ao virar citação
ou código; soltar, colar e Ctrl+Enter no meio de um toggle (T2); pedaço
ilegível no aparelho que impedia abrir; convite "Toggle vazio" em toggle com
conteúdo depois de mover um bloco para cima dele.

O teste com duas pessoas no banco real foi feito pelo Renato em 24/12, depois
de publicado, e passou.

## Pendências da revisão, resolvidas depois

- **Recusa definitiva com a página aberta** (acesso perdido, conta trocada): a
  tela diz que não está salvando e para de prometer nova tentativa; confere de
  novo a cada 15 s, caso o acesso volte. Falha comum espera cada vez mais entre
  as tentativas, até 30 s, e o motivo vai para o console.
- **Pedaço de id menor que aparece depois:** cada conferência relê os últimos 20
  pedaços da página e aplica só os que ainda não tinha.
- **Abrir página vazia não é editar:** o parágrafo criado ao abrir não muda
  autor nem data.
- **Backspace no começo do título** de um toggle com conteúdo, logo abaixo de
  outro toggle: o cursor sobe, e nada muda de dono.
- **Enter no começo do título** de um toggle com conteúdo: a linha nova entra
  acima dele.
- **Vídeo incorporado** saiu de `insertBlock`: nenhuma tela o oferecia.
- **Cores do realce de sintaxe:** exceção registrada no AGENTS.md.

A revisão de código dessas pendências achou quatro pontos, corrigidos junto:
Backspace também não junta o título com o **título** de cima; Enter no começo
de um toggle com marcador não põe a linha no toggle de cima; o motivo da recusa
vai ao console mesmo depois de uma queda de rede; e lista (`- `, `1. `, `[] ` ou
os botões da barra) no título de um toggle leva o conteúdo junto.

**Registrado, sem correção:** se a aba morre logo depois de abrir uma página
vazia, antes de o banco confirmar, reabrir marca a pessoa em "Editado por" sem
ela ter digitado. É raro e só afeta autor e data.
