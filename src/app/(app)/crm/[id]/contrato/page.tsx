import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import {
  contratoDoNegocio,
  negocioDoContrato,
  ultimoDiaParaAssinar,
} from "@/features/contratos/queries";
import { dataPorExtenso } from "@/lib/contrato/extenso";
import { pecasEditadas } from "@/lib/contrato/montagem";
import { SITUACAO_DO_CONTRATO } from "@/lib/contrato/situacao";
import { formatarData, formatarDia, hojeEmSaoPaulo } from "@/lib/formatar";
import { daGestaoDe } from "@/lib/organizacao";
import { createClient } from "@/lib/supabase/server";

import { ContratoDoNegocio } from "./contrato-do-negocio";

export const metadata = { title: "Contrato — Duli Hub" };

/**
 * O contrato de um negócio (contrato, etapa A): a equipe confere o rascunho,
 * edita este contrato, gera de novo as peças calculadas e baixa o Word.
 *
 * Sem versão ainda, volta para o lead, onde fica o Gerar contrato. Editar e
 * Gerar de novo aparecem para o dono do negócio e a gestão, com o negócio
 * aberto e a versão em rascunho; o banco confere tudo de novo (0072).
 */
export default async function ContratoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const [
    { versao, error: versaoError },
    { negocio, error: negocioError },
    prazo,
    {
      data: { user },
      error: userError,
    },
  ] = await Promise.all([
    contratoDoNegocio(id),
    negocioDoContrato(id),
    ultimoDiaParaAssinar(),
    supabase.auth.getUser(),
  ]);

  // Erro antes de 404: consulta que falha não é "não existe".
  const falha = versaoError ?? negocioError ?? userError?.message ?? null;
  if (falha) return <QueryError detalhe={falha} />;
  if (!negocio) notFound();
  if (!versao) redirect(`/crm/${id}`);
  if (prazo.error || !prazo.dia) return <QueryError detalhe={prazo.error} />;

  const { daGestao, error: papelError } = await daGestaoDe(
    supabase,
    negocio.organization_id,
    user?.id ?? null,
  );
  if (papelError) return <QueryError detalhe={papelError} />;

  const podeMexer = (user !== null && negocio.owner_id === user.id) || daGestao;
  const podeEditar = podeMexer && negocio.status === "open" && versao.status === "rascunho";

  return (
    <main className="space-y-6 p-6">
      <Link
        href={`/crm/${id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Lead
      </Link>

      <PageHeader
        title={negocio.nome ? `Contrato — ${negocio.nome}` : "Contrato"}
        description={`Versão ${versao.number}, ${SITUACAO_DO_CONTRATO[versao.status] ?? versao.status}, gerada em ${formatarData(versao.created_at)}.`}
      />

      <ContratoDoNegocio
        negocioId={id}
        versao={versao}
        validoAte={formatarDia(prazo.dia)}
        dataDoContrato={dataPorExtenso(hojeEmSaoPaulo())}
        podeEditar={podeEditar}
        editadas={pecasEditadas(versao.body)}
      />
    </main>
  );
}
