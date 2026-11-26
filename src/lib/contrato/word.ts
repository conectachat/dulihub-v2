import "server-only";

import { exportToDocx } from "@platejs/docx-io";
import type { SlatePlugin, Value } from "platejs";

import { ContratoWordKit } from "@/components/contrato/contrato-base-kit";
import { DocxExportKit } from "@/components/editor/plugins/docx-export-kit";

import type { CorpoDoContrato } from "./nos";

/**
 * O contrato em Word (.docx), gerado no servidor.
 *
 * O mesmo `exportToDocx` do botão "Exportar como Word" das Observações, mas
 * com o kit do contrato: o Plate desenha o HTML estático (React no servidor),
 * o `juice` embute o CSS e o `html-to-docx` monta o arquivo — nada disso
 * precisa de DOM (provado em `word.test.ts`, no ambiente `node`).
 */
export async function wordDoContrato(corpo: CorpoDoContrato): Promise<Buffer> {
  const blob = await exportToDocx(corpo as Value, {
    editorPlugins: [...ContratoWordKit, ...DocxExportKit] as SlatePlugin[],
  });
  return Buffer.from(await blob.arrayBuffer());
}
