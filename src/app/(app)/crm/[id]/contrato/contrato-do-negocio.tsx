"use client";

import { startTransition, useActionState, useMemo, useRef, useState } from "react";
import { Download, Pencil, RefreshCw } from "lucide-react";

import { EditorDoContrato } from "@/components/contrato/editor-do-contrato";
import { PreviaDoContrato } from "@/components/contrato/previa-do-contrato";
import { FieldError } from "@/components/field-error";
import { FormDialog } from "@/components/form-dialog";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { gerarDeNovo, salvarContrato } from "@/features/contratos/actions";
import type { VersaoDoContrato } from "@/features/contratos/queries";
import { ESTADO_INICIAL, type ActionState } from "@/lib/action-state";
import { noDiaDoEnvio } from "@/lib/contrato/montagem";
import type { CorpoDoContrato } from "@/lib/contrato/nos";

const LISTA = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/**
 * O contrato de um negócio (contrato, etapa A): a prévia, Editar, Gerar de
 * novo e Baixar Word.
 *
 * A prévia mostra o contrato com a data de hoje e o "válido até" de um envio
 * hoje (`noDiaDoEnvio`) — o mesmo que o Word baixado vai ter. O editor recebe
 * o corpo **gravado**: a data do dia não é edição de ninguém.
 *
 * A versão que a tela viu (`updated_at`, em texto) volta em toda gravação; o
 * banco recusa se ela mudou no meio. Quem decide se pode é o banco (0072):
 * `podeEditar` decide só o que aparece.
 */
export function ContratoDoNegocio({
  negocioId,
  versao,
  validoAte,
  dataDoContrato,
  podeEditar,
  editadas,
}: {
  negocioId: string;
  versao: VersaoDoContrato;
  /** O último dia para assinar se o envio for hoje, DD/MM/AAAA. */
  validoAte: string;
  /** Hoje, por extenso ("26 de novembro de 2026"). */
  dataDoContrato: string;
  /** Dono do negócio ou gestão, com o negócio aberto e a versão em rascunho. */
  podeEditar: boolean;
  /** Os rótulos das peças editadas à mão (`pecasEditadas`). */
  editadas: string[];
}) {
  const [editando, setEditando] = useState(false);

  const previa = useMemo(
    () => noDiaDoEnvio(versao.body, { dataDoContrato, validoAte }),
    [versao.body, dataDoContrato, validoAte],
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Se for enviado hoje, vale até {validoAte}.</p>

      {editando ? (
        <EdicaoDoContrato versao={versao} aoTerminar={() => setEditando(false)} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {podeEditar ? (
              <>
                <Button className="rounded-xl" onClick={() => setEditando(true)}>
                  <Pencil className="mr-1 h-4 w-4" />
                  Editar
                </Button>
                <GerarDeNovo negocioId={negocioId} versao={versao} editadas={editadas} />
              </>
            ) : null}
            <Button asChild variant="outline" className="rounded-xl">
              <a href={`/api/contratos/${versao.id}/word`}>
                <Download className="mr-1 h-4 w-4 text-primary" />
                Baixar Word
              </a>
            </Button>
          </div>

          <PreviaDoContrato corpo={previa} marcarEditados />
        </>
      )}
    </div>
  );
}

/**
 * O editor com Salvar e Cancelar. Monta a cada "Editar": o erro de uma
 * tentativa anterior e o texto não salvo não sobrevivem ao Cancelar.
 */
function EdicaoDoContrato({
  versao,
  aoTerminar,
}: {
  versao: VersaoDoContrato;
  aoTerminar: () => void;
}) {
  // O corpo a cada tecla fica numa ref, lido só no envio: um campo oculto com
  // o JSON do contrato inteiro redesenharia a tela a cada letra.
  const editado = useRef<CorpoDoContrato | null>(null);

  async function salvarEFechar(anterior: ActionState, dados: FormData): Promise<ActionState> {
    const resposta = await salvarContrato(anterior, dados);
    if (resposta.ok) startTransition(() => aoTerminar());
    return resposta;
  }

  const [estado, despachar, enviando] = useActionState(salvarEFechar, ESTADO_INICIAL);

  return (
    <form
      className="space-y-4"
      onSubmit={(evento) => {
        evento.preventDefault();
        const dados = new FormData(evento.currentTarget);
        dados.set("corpo", JSON.stringify(editado.current ?? versao.body));
        startTransition(() => despachar(dados));
      }}
    >
      <input type="hidden" name="versao" value={versao.id} />
      <input type="hidden" name="versao_lida" value={versao.updated_at} />

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pendente="Salvando..." enviando={enviando} className="rounded-xl">
          Salvar
        </SubmitButton>
        <Button type="button" variant="outline" className="rounded-xl" disabled={enviando} onClick={aoTerminar}>
          Cancelar
        </Button>
        <p className="text-xs text-muted-foreground">
          Muda só este contrato; o modelo continua como está.
        </p>
      </div>
      <FieldError mensagem={estado.error} />

      <EditorDoContrato
        valorInicial={versao.body}
        aoMudar={(corpo) => {
          editado.current = corpo;
        }}
        modo="versao"
      />
    </form>
  );
}

function GerarDeNovo({
  negocioId,
  versao,
  editadas,
}: {
  negocioId: string;
  versao: VersaoDoContrato;
  editadas: string[];
}) {
  return (
    <FormDialog
      acao={gerarDeNovo}
      gatilho={
        <Button variant="outline" className="rounded-xl">
          <RefreshCw className="mr-1 h-4 w-4 text-primary" />
          Gerar de novo
        </Button>
      }
      titulo="Gerar de novo"
      descricao="Recalcula com os dados de agora os campos da ficha, os serviços e o pagamento. O texto das outras cláusulas fica como está."
      salvar="Gerar de novo"
      pendente="Gerando..."
    >
      <input type="hidden" name="negocio" value={negocioId} />
      <input type="hidden" name="versao" value={versao.id} />
      <input type="hidden" name="versao_lida" value={versao.updated_at} />
      {editadas.length > 0 ? (
        <p className="rounded-2xl border bg-warning/15 p-3 text-sm">
          Gerar de novo substitui o que foi editado à mão em: {LISTA.format(editadas)}.
        </p>
      ) : null}
    </FormDialog>
  );
}
