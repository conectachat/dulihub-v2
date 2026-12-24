"use client";

import { paraBytea } from "@/lib/bytes";
import { createClient } from "@/lib/supabase/client";

import type { BancoDaFila, PedacoGuardado } from "./banco-da-fila";

/**
 * O texto das Observações que ficou no aparelho, subindo sem a página aberta.
 *
 * Com a página aberta, quem sobe é ela (`features/pages/sincronia.ts`).
 * Fechada, o que sobrou no depósito é daqui: o sincronizador chama isto a
 * cada rodada, já com a sessão conferida.
 */

/** Páginas abertas nesta aba, e quantas vezes cada uma. */
const abertas = new Map<string, number>();

/** Marca a página como aberta. Devolve quem a solta, uma vez só. */
export function abrirPagina(paginaId: string): () => void {
  abertas.set(paginaId, (abertas.get(paginaId) ?? 0) + 1);
  let solta = false;
  return () => {
    if (solta) return;
    solta = true;
    const restam = (abertas.get(paginaId) ?? 1) - 1;
    if (restam > 0) abertas.set(paginaId, restam);
    else abertas.delete(paginaId);
  };
}

const SEM_ACESSO = "Você não tem mais acesso às Observações deste processo.";
const SEM_PAGINA = "Este processo não existe mais, ou você perdeu o acesso a ele.";

/** Recusa que repetir não resolve: sem permissão, ou a página não existe. */
export function recusaDefinitiva(erro: unknown): boolean {
  const code = (erro as { code?: unknown } | null)?.code;
  return code === "42501" || code === "23503";
}

export async function subirObservacoes(
  banco: BancoDaFila,
  /** De quem é este aparelho: o texto só sobe em nome de quem o escreveu. */
  userId: string,
  supabase: ReturnType<typeof createClient> = createClient(),
): Promise<void> {
  const porPagina = new Map<string, PedacoGuardado[]>();
  for (const p of await banco.observacoes.orderBy("id").toArray()) {
    if (p.recusada || abertas.has(p.page_id)) continue;
    porPagina.set(p.page_id, [...(porPagina.get(p.page_id) ?? []), p]);
  }

  // Uma página de cada vez: o erro de uma não impede as outras.
  for (const [paginaId, pedacos] of porPagina) {
    try {
      const motivo = await subirPagina(supabase, userId, paginaId, pedacos);
      const ids = pedacos.map((p) => p.id!);
      if (motivo) {
        // Se a conta mudou no meio da rodada, quem foi recusado foi a outra.
        const { data } = await supabase.auth.getSession();
        if (data.session?.user.id !== userId) return;
        await banco.observacoes.where("id").anyOf(ids).modify({ recusada: motivo });
      } else {
        await banco.observacoes.bulkDelete(ids);
      }
    } catch {
      // Continua no aparelho; a próxima rodada tenta de novo.
    }
  }
}

/** Nulo se subiu; o motivo, se o banco nunca vai aceitar. Lança no resto. */
async function subirPagina(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  paginaId: string,
  pedacos: PedacoGuardado[],
): Promise<string | null> {
  // Pedaço guardado antes de dezembro não sabe de que organização é.
  let organizacao = pedacos.find((p) => p.organization_id)?.organization_id;
  if (!organizacao) {
    const { data, error } = await supabase
      .from("project_pages")
      .select("organization_id")
      .eq("id", paginaId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return SEM_PAGINA;
    organizacao = data.organization_id;
  }

  // Numa gravação só: ou sobem todos, ou nenhum sai do aparelho.
  const { error } = await supabase.from("project_page_updates").insert(
    pedacos.map((p) => ({
      page_id: paginaId,
      organization_id: organizacao,
      update: paraBytea(p.update),
      created_by: userId,
    })),
  );
  if (!error) return null;
  if (recusaDefinitiva(error)) return error.code === "42501" ? SEM_ACESSO : SEM_PAGINA;
  throw error;
}
