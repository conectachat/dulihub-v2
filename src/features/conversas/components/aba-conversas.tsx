"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { EmptyState } from "@/components/empty-state";
import type { ActionState } from "@/lib/action-state";
import { useComInternet } from "@/lib/use-com-internet";
import { cn } from "@/lib/utils";

import {
  CLAUDE_DESLIGADO,
  CLAUDE_LIGADO,
  claudeLigado,
  type Conversa,
  type EstadoDaNovaConversa,
  type Mensagem,
} from "../regras";
import { ConversaAberta, relerDoBanco, type Reler } from "./conversa-aberta";
import { NovaConversa } from "./nova-conversa";

/**
 * A aba Conversas do processo: lista à esquerda, conversa à direita; no
 * celular, a lista e, ao tocar, a conversa com "Voltar".
 *
 * A conversa aberta fica na URL (`?conversa=`), ao lado de `?aba=`: o servidor
 * lê as mensagens dela, e o "Voltar" do celular é tirar o parâmetro. Sem
 * parâmetro, o desktop mostra a mais recente e o celular mostra a lista.
 *
 * `agora` vem do servidor junto com o sinal: comparar com o relógio na
 * renderização faria servidor e navegador desenharem coisas diferentes.
 */
export function AbaConversas({
  projetoId,
  conversas,
  selecionada,
  mensagens,
  ultimoSinal,
  agora,
  criarConversa,
  enviarMensagem,
  mudarPastaDaConversa,
  reler = relerDoBanco,
}: {
  projetoId: string;
  /** A mais recente primeiro. */
  conversas: Conversa[];
  /** A conversa pedida na URL, já conferida contra a lista; nula sem pedido. */
  selecionada: string | null;
  /** As mensagens da conversa aberta (a selecionada, ou a mais recente). */
  mensagens: Mensagem[];
  ultimoSinal: string | null;
  agora: string;
  criarConversa: (
    anterior: EstadoDaNovaConversa,
    dados: FormData,
  ) => Promise<EstadoDaNovaConversa>;
  enviarMensagem: (anterior: ActionState, dados: FormData) => Promise<ActionState>;
  mudarPastaDaConversa: (dados: FormData) => Promise<ActionState>;
  reler?: Reler;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [trocando, startTransition] = useTransition();
  const comInternet = useComInternet();

  const aberta = conversas.find((c) => c.id === selecionada) ?? conversas[0] ?? null;
  const ligado = claudeLigado(ultimoSinal, new Date(agora));

  function abrir(conversaId: string | null) {
    const sp = new URLSearchParams(params.toString());
    sp.set("aba", "conversas");
    if (conversaId) sp.set("conversa", conversaId);
    else sp.delete("conversa");
    startTransition(() => router.replace(`?${sp.toString()}`, { scroll: false }));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <NovaConversa
          projetoId={projetoId}
          pastaSugerida={conversas[0]?.client_folder ?? ""}
          comInternet={comInternet}
          criarConversa={criarConversa}
          aoCriar={abrir}
        />
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <span
            aria-hidden
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              ligado ? "bg-success" : "bg-warning",
            )}
          />
          {ligado ? CLAUDE_LIGADO : CLAUDE_DESLIGADO}
        </p>
      </div>

      {aberta ? (
        <div
          className={cn(
            "grid gap-4 md:grid-cols-[18rem_minmax(0,1fr)]",
            trocando && "opacity-60",
          )}
        >
          <ul className={cn("space-y-1", selecionada && "hidden md:block")}>
            {conversas.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => abrir(c.id)}
                  aria-current={c.id === aberta.id ? "true" : undefined}
                  className={cn(
                    "w-full rounded-2xl px-3 py-2 text-left transition-colors hover:bg-muted",
                    c.id === aberta.id && "bg-accent",
                  )}
                >
                  <span className="block truncate text-sm font-medium">{c.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {c.client_folder}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <ConversaAberta
            key={aberta.id}
            conversa={aberta}
            mensagens={mensagens}
            enviarMensagem={enviarMensagem}
            mudarPastaDaConversa={mudarPastaDaConversa}
            reler={reler}
            aoVoltar={() => abrir(null)}
            className={cn(!selecionada && "hidden md:flex")}
          />
        </div>
      ) : (
        <EmptyState
          title="Nenhuma conversa neste processo."
          hint="Comece uma com o Claude: ele lê a pasta do cliente no OneDrive e escreve só na _Claude."
        />
      )}
    </div>
  );
}
