import type { Linha } from "./espelho";
import { esperaServidor, type ItemDaFila } from "./fila";

/**
 * O que a tela mostra = o espelho **mais** o que ele ainda não tem.
 *
 * A linha gravada offline não entra na tabela espelhada, e isso é o centro do
 * desenho. O espelho é a cópia do que o servidor devolveu — nada mais. Se uma
 * criação local entrasse ali, a conferência do manifesto (`espelho.ts`) veria
 * a contagem local maior que a do servidor, recarregaria a tabela e **apagaria
 * a criação pendente**. Com um item parado em conflito, isso viraria
 * permanente: a linha pisca e some a cada minuto.
 *
 * Então o pendente vive só na fila, e a leitura o põe por cima — aqui, numa
 * função pura. Consequência boa: o pull não precisa saber de nada disso, e a
 * ordem entre sincronizar e gravar deixa de ser um problema de corrida.
 *
 * O item `enviada` entra por cima do mesmo jeito, mas **sem marca**: já está no
 * servidor, e "Só neste aparelho" seria mentira. Fica até a leitura trazer.
 */

export type Pendencia = {
  /** Feita neste aparelho e ainda não confirmada pelo servidor. */
  pendente?: boolean;
  /** Recusada pelo servidor, com o motivo — some só quando alguém decidir. */
  conflito?: string | null;
};

export type LinhaLocal = Linha & Pendencia;

/**
 * As RPCs que mudam o que a tela mostra, e o que cada uma faz no aparelho.
 *
 * Uma RPC não diz à tela o que mudou — ela roda no servidor. Enquanto o item
 * está na fila, quem tem de saber é este arquivo. A lista é curta de
 * propósito: só entra aqui a RPC que existe **porque** a operação não cabe em
 * um update só (reordenar, trocar o padrão, e criar e reprogramar a cobrança
 * com o plano inteiro — todas atômicas por necessidade).
 */
const REORDENAR = "reordenar_irmaos";
const PADRAO = "set_default_stage_status";
const CRIAR_COBRANCA = "criar_cobranca";
const REPROGRAMAR = "reprogramar_cobranca";

type ParcelaDoPlano = Linha & { id: string; due_on: string };

/**
 * As parcelas do plano com o número que a função dará: pela data, e o empate
 * na ordem da lista. `organization_id` vem no passo (D3) — a função o ignora,
 * mas a linha inventada aqui não pode sair sem ele.
 */
function numeradas(plano: ParcelaDoPlano[], receivableId: unknown): ParcelaDoPlano[] {
  return plano
    .map((p, ordem) => ({ p, ordem }))
    .sort((a, b) => a.p.due_on.localeCompare(b.p.due_on) || a.ordem - b.ordem)
    .map(({ p }, i) => ({ ...p, receivable_id: receivableId, number: i + 1 }));
}

export function sobrepor(
  tabela: string,
  linhas: Linha[],
  itens: ItemDaFila[],
): LinhaLocal[] {
  if (itens.length === 0) return linhas as LinhaLocal[];

  // Tabela de chave dupla (`person_tags`) não tem `id`, e a fila só mexe por
  // `id`: essas linhas passam direto, em vez de virarem uma só no mapa.
  const semId = linhas.filter((l) => l.id == null) as LinhaLocal[];
  const porId = new Map<string, LinhaLocal>(
    linhas.filter((l) => l.id != null).map((l) => [String(l.id), { ...l } as LinhaLocal]),
  );
  // A ordem importa: criar e depois renomear tem de terminar com o nome novo.
  const ordenados = [...itens].sort((a, b) => a.criada_em.localeCompare(b.criada_em));

  for (const item of ordenados) {
    const marca: Pendencia = esperaServidor(item)
      ? { pendente: true, conflito: item.estado === "conflito" ? item.motivo : null }
      : {};

    for (const passo of item.passos) {
      if (passo.tipo === "rpc") {
        if (passo.nome === REORDENAR && passo.args.p_tabela === tabela) {
          const ids = (passo.args.p_ids as string[]) ?? [];
          ids.forEach((id, ordem) => {
            const linha = porId.get(id);
            if (linha) porId.set(id, { ...linha, position: ordem, ...marca });
          });
        }

        if (passo.nome === PADRAO && tabela === "stage_statuses") {
          // Um padrão só: é o que o índice único garante no servidor, e a
          // tela não pode mostrar dois enquanto o item espera.
          const escolhido = passo.args.p_id;
          for (const [id, linha] of porId) {
            const vira = id === escolhido;
            if (linha.is_default === vira) continue;
            porId.set(id, { ...linha, is_default: vira, ...(vira ? marca : {}) });
          }
        }

        if (passo.nome === CRIAR_COBRANCA) {
          const cobranca = passo.args.p_cobranca as Linha;
          if (tabela === "receivables") porId.set(String(cobranca.id), { ...cobranca, ...marca });
          if (tabela === "installments") {
            for (const p of numeradas(passo.args.p_parcelas as ParcelaDoPlano[], cobranca.id)) {
              porId.set(p.id, { ...p, paid_on: null, paid_rate: null, ...marca });
            }
          }
        }

        if (passo.nome === REPROGRAMAR) {
          const cobrancaId = passo.args.p_id;
          if (tabela === "receivables") {
            const linha = porId.get(String(cobrancaId));
            if (linha) porId.set(String(cobrancaId), { ...linha, amount: passo.args.p_amount, ...marca });
          }
          if (tabela === "installments") {
            // O plano é completo: a parcela da cobrança que não está nele sai.
            const havia = new Map<string, LinhaLocal>();
            for (const [id, linha] of porId) {
              if (linha.receivable_id !== cobrancaId) continue;
              havia.set(id, linha);
              porId.delete(id);
            }
            for (const p of numeradas(passo.args.p_parcelas as ParcelaDoPlano[], cobrancaId)) {
              // Paga continua paga: `paid_on`/`paid_rate` vêm do que já havia.
              const anterior = havia.get(p.id) ?? { paid_on: null, paid_rate: null };
              porId.set(p.id, { ...anterior, ...p, ...marca });
            }
          }
        }

        continue;
      }

      if (passo.tabela !== tabela) continue;

      if (passo.tipo === "insert") {
        porId.set(String(passo.linha.id), { ...passo.linha, ...marca });
      } else if (passo.tipo === "update") {
        const linha = porId.get(passo.id);
        // Linha que não está aqui: apagada por outra pessoa, ou nunca vista
        // por este aparelho. Inventá-la seria mostrar dado que não existe.
        if (linha) porId.set(passo.id, { ...linha, ...passo.patch, ...marca });
      } else {
        porId.delete(passo.id);
      }
    }
  }

  return [...semId, ...porId.values()];
}
