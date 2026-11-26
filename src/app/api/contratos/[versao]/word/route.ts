import type { NextRequest } from "next/server";
import { z } from "zod";

import { ultimoDiaParaAssinar, versaoParaOWord } from "@/features/contratos/queries";
import { cabecalhoDeDownload } from "@/lib/contrato/arquivo";
import { dataPorExtenso } from "@/lib/contrato/extenso";
import { noDiaDoEnvio } from "@/lib/contrato/montagem";
import { wordDoContrato } from "@/lib/contrato/word";
import { formatarDia, hojeEmSaoPaulo } from "@/lib/formatar";
import { createClient } from "@/lib/supabase/server";

/**
 * O Word de uma versão do contrato (contrato, etapa A), gerado no servidor.
 *
 * Sessão de quem pede (`getUser()`, que revalida no servidor), versão lida
 * **com a RLS dele**: de outra organização dá 404, igual à que não existe.
 * Com a data de hoje e o "válido até" de um envio hoje (`noDiaDoEnvio`), como
 * a prévia da página do contrato — o Word baixado tem o mesmo texto dela.
 */
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function texto(status: number, mensagem: string) {
  return new Response(mensagem, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/contratos/[versao]/word">) {
  const { versao: id } = await ctx.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return texto(401, "Entre no Duli Hub para baixar o contrato.");

  if (!z.string().uuid().safeParse(id).success) return texto(404, "Contrato não encontrado.");

  const [{ versao, error }, prazo] = await Promise.all([versaoParaOWord(id), ultimoDiaParaAssinar()]);
  if (error) return texto(500, error);
  if (!versao) return texto(404, "Contrato não encontrado.");
  if (prazo.error || !prazo.dia) return texto(500, prazo.error ?? "O prazo para assinar não veio do banco.");

  const corpo = noDiaDoEnvio(versao.body, {
    dataDoContrato: dataPorExtenso(hojeEmSaoPaulo()),
    validoAte: formatarDia(prazo.dia),
  });
  const arquivo = await wordDoContrato(corpo);

  return new Response(new Uint8Array(arquivo), {
    headers: {
      "Content-Type": DOCX,
      "Content-Disposition": cabecalhoDeDownload(versao.nome),
      // Contrato de cliente: nem o navegador nem um proxy guardam.
      "Cache-Control": "private, no-store",
    },
  });
}
