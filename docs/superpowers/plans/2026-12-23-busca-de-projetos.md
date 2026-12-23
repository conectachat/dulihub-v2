# Busca e filtro na tela Projetos — plano

**Spec:** `docs/superpowers/specs/2026-12-23-busca-de-projetos-design.md`
**Execução:** direta, nesta sessão; revisão de código no fim.

- [x] **1. Texto e regra.** `semAcento(texto)` em `src/lib/texto.ts` (as três
  cópias existentes passam a usá-la); `filtroPedido({ q, status })` e
  `filtrarProcessos(processos, filtro)` em `src/features/projects/regras.ts`.
  Provas: `texto.test.ts`, `regras.test.ts`.
- [x] **2. Corrida na busca.** `BuscaNaUrl` preserva o filtro clicado durante a
  espera. Prova: `busca-na-url.test.tsx`.
- [x] **3. Tela.** `FiltroDeStatus` em `partes.tsx`; `page.tsx` lê a URL,
  filtra, mostra total e vazio. Provas: `page.test.tsx`; rota
  `/projetos?q=a&status=filed` na fumaça.
- [x] **4. Documentação.** PRO-6 na spec e `docs/plano.md`.

Atenção: `q` repetido na URL (vira lista), `status=toString` (chave herdada),
busca só com espaços, processo sem cliente visível.
