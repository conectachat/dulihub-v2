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
- O filtro mora dentro de `BuscaNaUrl` (prop `filtro`), e cada navegação parte
  do último endereço pedido, não do que está na barra: a URL só muda quando o
  servidor responde, e digitar e clicar antes disso perdia um dos dois
  (achado da revisão).
- Letras digitadas enquanto a página carrega não somem mais. Vale também para
  Contatos, Clientes e CRM › Encerradas, que usam o mesmo campo.
- Ativos/Excluídos em Contatos segue fora do componente: com o servidor lento,
  digitar logo depois de clicar ali ainda pode desfazer o clique.

## Fora

Banco, permissões, paginação, uso sem internet (OFF-3), busca por tipo de visto.
