# Busca e filtro na tela Projetos — desenho curto (23/dez)

Aprovado pelo Renato em 23/dez. Requisito: PRO-6 (`docs/spec.md` §7.6), onde
está o critério de aceite.

## Por que

A tela mostra todos os processos de uma vez. Para achar um cliente, a equipe
percorre a lista inteira.

## Abordagens

| | O que é | Troca |
|---|---|---|
| **A — filtrar no servidor do app** (escolhida) | A lista já é lida inteira, com a RLS; uma função pura filtra antes de desenhar | Sem migration. Serve para dezenas de processos, até o teto de 1.000 linhas da leitura |
| B — função no banco, como `buscar_clientes` | Busca e paginação em SQL | Migration e teste de RLS para um volume que não existe. Fica para quando a lista for paginada |

## O que muda

- Campo de busca (`BuscaNaUrl`, `?q=`): nome do cliente e título do processo,
  sem diferenciar acento nem maiúscula. Cada palavra digitada precisa aparecer
  em um dos dois (nossa).
- Botões de status (`?status=`): Todos, Em andamento, Protocolado, Aprovado,
  Negado, Encerrado; um por vez. Status desconhecido na URL vale como Todos.
- Total acima da lista; vazio próprio com "Limpar filtros".
- `BuscaNaUrl` passa a usar o endereço atual ao gravar: clicar num filtro
  durante a espera da digitação fazia a busca apagar o filtro. Vale também
  para Contatos.

## Fora

Banco, permissões, paginação, uso sem internet (OFF-3), busca por tipo de visto.
