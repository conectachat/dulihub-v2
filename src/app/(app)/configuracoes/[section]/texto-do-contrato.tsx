"use client";

import * as React from "react";

import { FileText, Pencil } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { EditorDoContrato } from "@/components/contrato/editor-do-contrato";
import { PreviaDoContrato } from "@/components/contrato/previa-do-contrato";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { salvarTextoDoContrato } from "@/features/settings/escritas-locais";
import { falhou, type ActionState } from "@/lib/action-state";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import type { Tables } from "@/lib/supabase/database.types";

/** O corpo guardado no visto, ou `null` quando não há texto. */
function corpoDoVisto(visto: Tables<"visa_types">): CorpoDoContrato | null {
  return Array.isArray(visto.contract_text) && visto.contract_text.length > 0
    ? (visto.contract_text as unknown as CorpoDoContrato)
    : null;
}

/**
 * O texto que entra na cláusula 1.1 do contrato deste visto.
 * Lê do visto que já vem do espelho; grava pela fila, como o resto.
 */
export function TextoDoContrato({
  visto,
  podeEditar,
}: {
  visto: Tables<"visa_types">;
  /** Só a gestão edita (o banco recusa o resto: `visa_types_write`). */
  podeEditar: boolean;
}) {
  const corpo = corpoDoVisto(visto);

  return (
    <section className="space-y-3 rounded-3xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="font-semibold">Texto do contrato</h4>
          <p className="text-sm text-muted-foreground">
            Entra na cláusula 1.1 do contrato dos processos deste visto.
          </p>
        </div>
        {podeEditar ? (
        <FormDialog
          acao={async (_anterior: ActionState, dados: FormData) => {
            const bruto = dados.get("corpo");
            let novo: CorpoDoContrato | null = null;
            try {
              if (typeof bruto === "string" && bruto) novo = JSON.parse(bruto) as CorpoDoContrato;
            } catch {
              return falhou("Não foi possível ler o texto. Tente de novo.");
            }
            return salvarTextoDoContrato(visto.id, novo);
          }}
          titulo="Texto do contrato"
          descricao={`O que o contrato diz sobre o serviço de ${visto.name}.`}
          gatilho={
            <Button variant="outline">
              <Pencil className="mr-1 h-4 w-4" />
              Editar texto
            </Button>
          }
        >
          <CampoDoTexto inicial={corpo} />
        </FormDialog>
        ) : null}
      </div>

      {corpo ? (
        <PreviaDoContrato corpo={corpo} />
      ) : (
        <EmptyState
          icon={FileText}
          size="compact"
          title="Sem texto do contrato"
          hint="Escreva o texto deste visto para que ele entre no contrato."
        />
      )}
    </section>
  );
}

/** O editor dentro do diálogo; o corpo vai ao formulário num campo escondido. */
function CampoDoTexto({ inicial }: { inicial: CorpoDoContrato | null }) {
  const [corpo, setCorpo] = React.useState<CorpoDoContrato | null>(inicial);

  return (
    <>
      <input type="hidden" name="corpo" value={corpo ? JSON.stringify(corpo) : ""} />
      <EditorDoContrato
        valorInicial={inicial ?? [{ type: "p", children: [{ text: "" }] }]}
        aoMudar={setCorpo}
        modo="texto"
      />
    </>
  );
}
