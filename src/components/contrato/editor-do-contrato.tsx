"use client";

/**
 * O editor do contrato, carregado só no navegador.
 *
 * O Plate vem por `next/dynamic` sem SSR, como as Observações: é pesado e só
 * existe no navegador. A implementação mora em `editor-do-contrato-plate.tsx`.
 */
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

export type { ModoDoEditor } from "./editor-do-contrato-plate";

export const EditorDoContrato = dynamic(() => import("./editor-do-contrato-plate"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-[40vh] items-center justify-center rounded-3xl bg-card">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  ),
});
