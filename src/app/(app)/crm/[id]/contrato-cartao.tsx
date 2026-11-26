"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Download, FileText } from "lucide-react";

import { FieldError } from "@/components/field-error";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { gerarContrato } from "@/features/contratos/actions";
import type { VersaoDoContrato } from "@/features/contratos/queries";
import { ESTADO_INICIAL } from "@/lib/action-state";
import { formatarData } from "@/lib/formatar";

const SITUACAO: Record<string, string> = {
  rascunho: "em rascunho",
  enviando: "sendo enviado",
  enviada: "enviado",
  assinada: "assinado",
  recusada: "recusado",
  cancelada: "cancelado",
};

/**
 * O cartão "Contrato" do lead (contrato, etapa A): o que falta para gerar,
 * o botão que gera o primeiro rascunho, e, com ele gerado, os caminhos para
 * abrir e baixar.
 *
 * Aparece também com o negócio encerrado, só para leitura. Quem decide é o
 * banco (0072): aqui se decide só o que aparece.
 */
export function ContratoCartao({
  negocioId,
  versao,
  falta,
  problema = null,
  podeMexer,
  aberto,
}: {
  negocioId: string;
  versao: VersaoDoContrato | null;
  /** A primeira coisa que impede o contrato (`oQueFaltaParaOContrato`). */
  falta: string | null;
  /** Um defeito de leitura que só diz respeito ao contrato: aparece no cartão, não derruba a tela. */
  problema?: string | null;
  /** Dono do negócio ou gestão. */
  podeMexer: boolean;
  aberto: boolean;
}) {
  const [estado, gerar] = useActionState(gerarContrato, ESTADO_INICIAL);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Contrato</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {versao ? (
          <>
            <p>
              Contrato {SITUACAO[versao.status] ?? versao.status} — versão {versao.number}, gerado em{" "}
              {formatarData(versao.created_at)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" className="rounded-xl">
                <Link href={`/crm/${negocioId}/contrato`}>
                  <FileText className="mr-1 h-4 w-4" />
                  Abrir contrato
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="rounded-xl">
                <a href={`/api/contratos/${versao.id}/word`}>
                  <Download className="mr-1 h-4 w-4 text-primary" />
                  Baixar Word
                </a>
              </Button>
            </div>
          </>
        ) : !podeMexer ? (
          <p className="text-muted-foreground">Só o dono do negócio ou a gestão mexem no contrato.</p>
        ) : problema ? (
          <p className="text-destructive">Não foi possível preparar o contrato: {problema}</p>
        ) : falta ? (
          <p className="text-muted-foreground">Para gerar o contrato: {falta}</p>
        ) : aberto ? (
          <form action={gerar} className="space-y-2">
            <input type="hidden" name="negocio" value={negocioId} />
            <FieldError mensagem={estado.error} />
            <SubmitButton pendente="Gerando..." size="sm" className="rounded-xl">
              Gerar contrato
            </SubmitButton>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
