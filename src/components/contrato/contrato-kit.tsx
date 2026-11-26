"use client";

/**
 * O Plate de edição do contrato: o mesmo conjunto de nós do kit estático
 * (`contrato-base-kit.tsx`), com componentes de tela.
 *
 * Pequeno de propósito — parágrafo, títulos, negrito/itálico/sublinhado,
 * listas, alinhamento, tabela e os quatro nós do contrato. Sem menção, mídia,
 * comentário, IA, barra "/", arrastar e Yjs: contrato é texto.
 *
 * A tabela tem componentes próprios, simples: a da `ui/table-node.tsx` arrasta
 * linhas e seleciona blocos, e exigiria os kits de arrastar e de seleção.
 */
import * as React from "react";

import {
  TableCellHeaderPlugin,
  TableCellPlugin,
  TablePlugin,
  TableRowPlugin,
} from "@platejs/table/react";
import { KEYS } from "platejs";
import {
  PlateElement,
  toPlatePlugin,
  useFocused,
  useReadOnly,
  useSelected,
  type PlateElementProps,
} from "platejs/react";

import { AlignKit } from "@/components/editor/plugins/align-kit";
import { BasicBlocksKit } from "@/components/editor/plugins/basic-blocks-kit";
import { BasicMarksKit } from "@/components/editor/plugins/basic-marks-kit";
import { ListKit } from "@/components/editor/plugins/list-kit";
import { PREFIXO_DO_PAGAMENTO } from "@/lib/contrato/montagem";
import { cn } from "@/lib/utils";

import {
  BaseBlocoDoContratoPlugin,
  BaseCampoDoContratoPlugin,
  BaseContratoPlugin,
  BasePecaBlocoPlugin,
  BasePecaCampoPlugin,
  CLASSE_DA_PECA_CAMPO,
  CLASSE_DO_CHIP,
  rotuloDoBloco,
  rotuloDoCampo,
} from "./contrato-base-kit";

const BLOCOS_DO_TEXTO: string[] = [KEYS.p, "h1", "h2", "h3", "h4", "h5", "h6"];
const MARCAS_DO_TEXTO: string[] = [KEYS.bold, KEYS.italic, KEYS.underline];

function anelDeSelecao(selecionado: boolean) {
  return selecionado && "ring-2 ring-ring ring-offset-1";
}

export function CampoDoContratoElement(props: PlateElementProps) {
  const selecionado = useSelected();
  const focado = useFocused();
  return (
    <PlateElement {...props} as="span" className="inline">
      <span
        contentEditable={false}
        className={cn(CLASSE_DO_CHIP, "select-none", anelDeSelecao(selecionado && focado))}
      >
        ‹{rotuloDoCampo(props.element.campo)}›
      </span>
      {props.children}
    </PlateElement>
  );
}

/** O "Cláusula nº" do pagamento: grava `prefixo`, que numera 3.1, 3.2… */
function CampoDaClausula(props: PlateElementProps) {
  const somenteLeitura = useReadOnly();
  const valor = typeof props.element.prefixo === "string" ? props.element.prefixo : PREFIXO_DO_PAGAMENTO;
  const id = React.useId();
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-xs text-muted-foreground">
      Cláusula nº
      <input
        id={id}
        value={valor}
        disabled={somenteLeitura}
        inputMode="numeric"
        className="h-7 w-14 rounded-xl border border-input bg-background px-2 text-sm text-foreground"
        onChange={(e) => {
          const path = props.editor.api.findPath(props.element);
          if (path) props.editor.tf.setNodes({ prefixo: e.target.value }, { at: path });
        }}
      />
    </label>
  );
}

export function BlocoDoContratoElement(props: PlateElementProps) {
  const selecionado = useSelected();
  const focado = useFocused();
  return (
    <PlateElement {...props} className="my-1">
      <div
        contentEditable={false}
        className={cn(
          "flex select-none flex-wrap items-center gap-3 rounded-3xl bg-muted/60 px-4 py-3",
          anelDeSelecao(selecionado && focado),
        )}
      >
        <span className={CLASSE_DO_CHIP}>‹{rotuloDoBloco(props.element.bloco)}›</span>
        {props.element.bloco === "pagamento" && <CampoDaClausula {...props} />}
      </div>
      {props.children}
    </PlateElement>
  );
}

export function PecaCampoElement(props: PlateElementProps) {
  return (
    <PlateElement {...props} as="span" className={CLASSE_DA_PECA_CAMPO}>
      {props.children}
    </PlateElement>
  );
}

export function PecaBlocoElement(props: PlateElementProps) {
  return (
    <PlateElement {...props} className="my-1 rounded-3xl bg-accent/40 px-3 py-1">
      {props.children}
    </PlateElement>
  );
}

function TabelaElement(props: PlateElementProps) {
  return (
    <PlateElement {...props} as="div" className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <tbody>{props.children}</tbody>
      </table>
    </PlateElement>
  );
}

function LinhaElement(props: PlateElementProps) {
  return <PlateElement {...props} as="tr" />;
}

function CelulaElement(props: PlateElementProps) {
  return <PlateElement {...props} as="td" className="border border-border px-2 py-1 align-top" />;
}

function CelulaDeCabecalhoElement(props: PlateElementProps) {
  return (
    <PlateElement
      {...props}
      as="th"
      className="border border-border bg-muted px-2 py-1 text-left align-top font-semibold"
    />
  );
}

export const ContratoKit = [
  ...BasicBlocksKit.filter((p) => BLOCOS_DO_TEXTO.includes(p.key)),
  ...BasicMarksKit.filter((p) => MARCAS_DO_TEXTO.includes(p.key)),
  ...ListKit,
  ...AlignKit,
  TablePlugin.withComponent(TabelaElement),
  TableRowPlugin.withComponent(LinhaElement),
  TableCellPlugin.withComponent(CelulaElement),
  TableCellHeaderPlugin.withComponent(CelulaDeCabecalhoElement),
  toPlatePlugin(BaseCampoDoContratoPlugin).withComponent(CampoDoContratoElement),
  toPlatePlugin(BaseBlocoDoContratoPlugin).withComponent(BlocoDoContratoElement),
  toPlatePlugin(BasePecaCampoPlugin).withComponent(PecaCampoElement),
  toPlatePlugin(BasePecaBlocoPlugin).withComponent(PecaBlocoElement),
  toPlatePlugin(BaseContratoPlugin),
];
