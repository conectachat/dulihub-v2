"use client";

import { ArrowLeft, Pencil } from "lucide-react";
import { useEffect, useState } from "react";

import { FieldError } from "@/components/field-error";
import { InlineText } from "@/components/inline-text";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ActionState } from "@/lib/action-state";
import { createClient } from "@/lib/supabase/client";
import { useComInternet } from "@/lib/use-com-internet";
import { useFormulario } from "@/lib/use-formulario";
import { cn } from "@/lib/utils";

import {
  andamento,
  type Conversa,
  NA_FILA,
  RESPONDENDO,
  respondendo,
  SEM_INTERNET,
  type Mensagem,
} from "../regras";

import { TextoDoClaude } from "./texto-do-claude";

/** Releitura enquanto o Claude responde: o plano fixa ~1 s. */
const INTERVALO_DA_RELEITURA_MS = 1_000;

export type Reler = (conversaId: string) => Promise<Mensagem[] | null>;

/**
 * A releitura de verdade, no navegador e com a sessão de quem olha — a RLS
 * decide, como no servidor. Falha de leitura devolve nulo: a tela fica com o
 * que já tinha e tenta de novo no próximo segundo.
 */
export const relerDoBanco: Reler = async (conversaId) => {
  const { data, error } = await createClient()
    .from("conversation_messages")
    .select("id, role, text, status, error, created_at")
    .eq("conversation_id", conversaId)
    .order("created_at", { ascending: true });
  return error ? null : data;
};

/**
 * A conversa aberta: as mensagens, a pasta (com lápis, D18) e o campo de
 * enviar.
 *
 * As mensagens chegam do servidor. Enquanto há pergunta na fila ou resposta
 * em andamento, um intervalo relê a cada segundo; o efeito só agenda e limpa,
 * e quem grava estado é o callback do intervalo. A leitura guarda junto a
 * lista do servidor de que partiu: quando o servidor manda outra (a pessoa
 * enviou, ou mudou a pasta), a releitura antiga deixa de valer sozinha, sem
 * `setState` para "zerar".
 */
export function ConversaAberta({
  conversa,
  mensagens,
  enviarMensagem,
  mudarPastaDaConversa,
  reler,
  aoVoltar,
  className,
}: {
  conversa: Conversa;
  mensagens: Mensagem[];
  enviarMensagem: (anterior: ActionState, dados: FormData) => Promise<ActionState>;
  mudarPastaDaConversa: (dados: FormData) => Promise<ActionState>;
  reler: Reler;
  /** "Voltar" do celular: de volta à lista. */
  aoVoltar: () => void;
  className?: string;
}) {
  const [lidas, setLidas] = useState<{ de: Mensagem[]; lista: Mensagem[] } | null>(null);
  const mostradas = lidas && lidas.de === mensagens ? lidas.lista : mensagens;

  const situacao = andamento(mostradas);
  const ocupada = respondendo(mostradas);
  const comInternet = useComInternet();

  useEffect(() => {
    if (!ocupada) return;
    let viva = true;
    let lendo = false;
    const relogio = setInterval(async () => {
      if (lendo) return;
      lendo = true;
      try {
        const novas = await reler(conversa.id);
        if (viva && novas) setLidas({ de: mensagens, lista: novas });
      } finally {
        lendo = false;
      }
    }, INTERVALO_DA_RELEITURA_MS);
    return () => {
      viva = false;
      clearInterval(relogio);
    };
  }, [ocupada, reler, conversa.id, mensagens]);

  const { estado, enviar, enviando, chave } = useFormulario(enviarMensagem);

  return (
    <section className={cn("flex min-w-0 flex-col gap-4 rounded-3xl border p-4", className)}>
      <header className="space-y-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={aoVoltar}
          className="-ml-2 rounded-xl text-primary md:hidden"
        >
          <ArrowLeft className="mr-1 h-4 w-4" />
          Voltar
        </Button>
        <h3 className="font-medium">{conversa.title}</h3>
        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <span className="shrink-0">Pasta:</span>
          <Pencil className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <InlineText
            action={mudarPastaDaConversa}
            name="pasta"
            value={conversa.client_folder}
            hidden={{ id: conversa.id }}
            label="Pasta do cliente desta conversa"
            className="flex-1"
          />
        </div>
      </header>

      {/* `flex-col-reverse`: a rolagem começa embaixo, na mensagem mais nova. */}
      <div className="flex max-h-[60svh] flex-col-reverse overflow-y-auto">
        <ol className="space-y-3">
          {mostradas.map((m) => (
            <MensagemDaConversa key={m.id} mensagem={m} />
          ))}
        </ol>
      </div>

      <form key={chave} onSubmit={enviar} className="space-y-2">
        <input type="hidden" name="conversaId" value={conversa.id} />
        <Textarea
          name="mensagem"
          aria-label="Mensagem"
          required
          rows={3}
          className="rounded-xl"
        />
        <FieldError mensagem={estado.error} />
        <div className="flex flex-wrap items-center justify-end gap-3">
          {comInternet ? null : (
            <p className="mr-auto text-sm text-warning">{SEM_INTERNET}</p>
          )}
          {situacao === "na-fila" ? (
            <p className="mr-auto text-sm text-muted-foreground">{NA_FILA}</p>
          ) : null}
          {situacao === "respondendo" ? (
            <p className="mr-auto text-sm text-muted-foreground">{RESPONDENDO}</p>
          ) : null}
          <SubmitButton
            pendente="Enviando..."
            enviando={enviando}
            desabilitado={!comInternet || ocupada}
            className="rounded-xl"
          >
            Enviar
          </SubmitButton>
        </div>
      </form>
    </section>
  );
}

function MensagemDaConversa({ mensagem }: { mensagem: Mensagem }) {
  const doDono = mensagem.role === "user";
  // A resposta nasce vazia e vai crescendo; vazia e sem erro, não há o que mostrar.
  if (!mensagem.text && !mensagem.error) return null;

  return (
    <li
      data-mensagem={mensagem.role}
      className={cn(
        "max-w-[85%] space-y-2 rounded-2xl px-3 py-2 text-sm",
        doDono ? "ml-auto bg-primary text-primary-foreground" : "mr-auto bg-muted",
      )}
    >
      {mensagem.text ? (
        doDono ? (
          // O que a pessoa digitou fica como digitou, asterisco e tudo.
          <p className="whitespace-pre-wrap break-words">{mensagem.text}</p>
        ) : (
          <TextoDoClaude texto={mensagem.text} />
        )
      ) : null}
      {mensagem.error ? (
        <p className="rounded-xl bg-background px-2 py-1 text-destructive">{mensagem.error}</p>
      ) : null}
    </li>
  );
}
