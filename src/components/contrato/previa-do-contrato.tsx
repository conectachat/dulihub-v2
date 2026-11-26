"use client";

/**
 * O contrato como vai ficar, só para ler: o mesmo kit do Word
 * (`contrato-base-kit.tsx`), desenhado sem editor.
 *
 * Com `marcarEditados`, cada peça calculada cujo texto não bate mais com o
 * hash da montagem ganha o selo "editado à mão" — é o aviso de que regerar
 * vai desfazer aquela mudança.
 */
import * as React from "react";

import { createSlateEditor, type Value } from "platejs";

import { EditorStatic } from "@/components/ui/editor-static";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { cn } from "@/lib/utils";

import { BaseContratoPlugin, ContratoBaseKit } from "./contrato-base-kit";

export function PreviaDoContrato({
  corpo,
  marcarEditados = false,
  className,
}: {
  corpo: CorpoDoContrato;
  marcarEditados?: boolean;
  className?: string;
}) {
  const editor = React.useMemo(() => {
    const novo = createSlateEditor({
      plugins: ContratoBaseKit,
      // Cópia: a normalização do kit não pode mexer no corpo de quem chamou.
      value: structuredClone(corpo) as Value,
    });
    novo.setOption(BaseContratoPlugin, "marcarEditados", marcarEditados);
    return novo;
  }, [corpo, marcarEditados]);

  return (
    <EditorStatic
      editor={editor}
      className={cn("rounded-3xl bg-card px-6 py-6 text-sm sm:px-10", className)}
    />
  );
}
