"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  alteracoesDaCobranca,
  fraseDaAlteracao,
  numerosNaHora,
  type Alteracao,
} from "@/features/financeiro/alteracoes";
import type { Cobranca } from "@/features/financeiro/consultas-locais";
import { formatarDataHora } from "@/lib/formatar";
import { createClient } from "@/lib/supabase/client";

/**
 * "Alterações" da cobrança (spec §5, D8): quem mexeu e o quê, lido do
 * servidor ao abrir. Só com internet, como os anexos: o registro não entra
 * no espelho.
 */
export function AlteracoesDaCobranca({
  cobranca,
  online,
}: {
  cobranca: Cobranca;
  online: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [lido, setLido] = useState<{ alteracoes: Alteracao[]; error: string | null } | null>(
    null,
  );

  useEffect(() => {
    if (!aberto || !online) return;
    let vivo = true;
    void alteracoesDaCobranca(createClient(), cobranca.id).then((r) => {
      if (vivo) setLido(r);
    });
    return () => {
      vivo = false;
    };
  }, [aberto, online, cobranca.id]);

  const moeda = cobranca.currency as "BRL" | "USD";
  const numeros = numerosNaHora(
    lido?.alteracoes ?? [],
    new Map(cobranca.parcelas.map((p) => [p.id, p.number])),
  );

  return (
    <Dialog
      open={aberto}
      onOpenChange={(a) => {
        setAberto(a);
        setLido(null);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="rounded-xl"
          aria-label={`Alterações de ${cobranca.title}`}
        >
          <History className="mr-1 h-4 w-4 text-primary" />
          Alterações
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{`Alterações — ${cobranca.title}`}</DialogTitle>
          <DialogDescription>Quem mexeu na cobrança e nas parcelas, e o quê.</DialogDescription>
        </DialogHeader>

        {!online ? (
          <p className="text-sm text-muted-foreground">Alterações precisam de internet.</p>
        ) : !lido ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : lido.error ? (
          <p className="text-sm text-destructive">{lido.error}</p>
        ) : lido.alteracoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma alteração registrada.</p>
        ) : (
          <ul className="divide-y">
            {lido.alteracoes.map((a) => (
              <li key={a.id} className="space-y-0.5 py-2">
                <p className="text-xs text-muted-foreground">{formatarDataHora(a.changed_at)}</p>
                <p className="text-sm">{fraseDaAlteracao(a, moeda, a.quem, numeros.get(a.id))}</p>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
