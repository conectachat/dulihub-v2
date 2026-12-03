"use client";

import { useState } from "react";
import {
  ArrowRightLeft,
  BadgeCheck,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  FileSignature,
  History,
  ListOrdered,
  Mail,
  MessageSquare,
  Phone,
  StickyNote,
  Users,
  Wallet,
} from "lucide-react";

import { useFormulario } from "@/lib/use-formulario";
import { ConfirmAction } from "@/components/confirm-action";
import { EmptyState } from "@/components/empty-state";
import { FieldError } from "@/components/field-error";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import {
  createEntry,
  deleteEntry,
} from "@/features/people/timeline-actions";
import type { TimelineItem } from "@/features/people/timeline-queries";
import { formatarDataHora } from "@/lib/formatar";
import { cn } from "@/lib/utils";

const TYPES = [
  { value: "note", label: "Nota", icon: StickyNote },
  { value: "call", label: "Ligação", icon: Phone },
  { value: "meeting", label: "Reunião", icon: Users },
  { value: "email", label: "Email", icon: Mail },
  { value: "other", label: "Outro", icon: MessageSquare },
] as const;

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  note: StickyNote,
  call: Phone,
  meeting: Users,
  email: Mail,
  other: MessageSquare,
  stage_change: ArrowRightLeft,
  registration_submitted: ClipboardCheck,
  virou_cliente: BadgeCheck,
  forma_de_pagamento: Wallet,
  contrato: FileSignature,
  vencimento_alterado: CalendarClock,
  parcelas_alteradas: ListOrdered,
};

const LABELS: Record<string, string> = {
  note: "Nota",
  call: "Ligação",
  meeting: "Reunião",
  email: "Email",
  other: "Outro",
  stage_change: "Movimento no funil",
  // Gravado pelo banco quando o cliente envia a ficha pelo link (0035).
  registration_submitted: "Ficha de cadastro",
  // Gravado ao virar cliente: pelo Ganho, por processo ou cobrança, ou à mão (0045).
  virou_cliente: "Virou cliente",
  // Gravado pela confirmação e pelo Refazer da forma de pagamento (0058).
  forma_de_pagamento: "Forma de pagamento",
  // Gravado pelo Gerar contrato e pelo Gerar de novo (0072).
  contrato: "Contrato",
  // Gravado pelo Mudar vencimento da parcela (24/nov).
  vencimento_alterado: "Vencimento",
  // Gravado pelo Editar parcelas da cobrança (0077).
  parcelas_alteradas: "Parcelas",
};

/**
 * Campo de escrita.
 *
 * Separado e remontado pela `key` a cada sucesso: texto e tipo voltam ao
 * inicial sem efeito nenhum limpando estado depois do fato.
 */
function Composer({
  personId,
  onSubmit,
  enviando,
}: {
  personId: string;
  onSubmit: (evento: React.FormEvent<HTMLFormElement>) => void;
  enviando: boolean;
}) {
  const [type, setType] = useState<string>("note");
  const isNote = type === "note";

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="type" value={type} />

      <textarea
        name="body"
        required
        rows={3}
        placeholder={
          isNote
            ? "O que vale registrar sobre esta pessoa?"
            : "O que foi conversado?"
        }
        className="w-full resize-y rounded-2xl border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {TYPES.map((t) => {
            const Icon = t.icon;
            const active = type === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setType(t.value)}
                aria-pressed={active}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Nota é sempre do agora. Atividade pode ser lançada depois. */}
        {!isNote ? (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            <span className="sr-only">Quando aconteceu</span>
            <Input
              type="datetime-local"
              name="occurred_at"
              className="h-8 w-auto rounded-xl text-xs"
            />
          </label>
        ) : null}

        <div className="ml-auto">
          <SubmitButton pendente="Salvando..." size="sm" enviando={enviando}>
            Registrar
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}

export function Timeline({
  personId,
  items,
  currentUserId,
}: {
  personId: string;
  items: TimelineItem[];
  currentUserId: string | null;
}) {
  const { estado: state, enviar, enviando, chave } = useFormulario(createEntry);

  return (
    <div className="space-y-6">
      <Composer key={chave} personId={personId} onSubmit={enviar} enviando={enviando} />

      <FieldError mensagem={state.error} />

      {items.length === 0 ? (
        <EmptyState
          icon={History}
          title="Nada registrado ainda"
          hint="Movimentos no funil aparecem aqui automaticamente."
        />
      ) : (
        <ol className="space-y-3">
          {items.map((item) => {
            const Icon = ICONS[item.type] ?? MessageSquare;
            const rotulo = LABELS[item.type] ?? "Registro";
            const canDelete = !item.system && item.authorId === currentUserId;

            return (
              <li key={`${item.kind}-${item.id}`} className="flex gap-3">
                <span
                  className={cn(
                    "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                    item.system
                      ? "bg-muted text-muted-foreground"
                      : "bg-primary/10 text-primary",
                  )}
                  aria-hidden
                >
                  <Icon className="h-4 w-4" />
                </span>

                <div className="min-w-0 flex-1 rounded-2xl border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {rotulo}
                      {item.authorName ? ` · ${item.authorName}` : ""} ·{" "}
                      {formatarDataHora(item.occurredAt)}
                    </p>

                    {canDelete ? (
                      <ConfirmAction
                        action={deleteEntry}
                        hidden={{
                          id: item.id,
                          kind: item.kind,
                          person_id: personId,
                        }}
                        title={`Excluir ${rotulo.toLowerCase()}?`}
                        consequence={
                          item.kind === "note"
                            ? "A nota some com o texto, o autor e a data. Não há lixeira aqui, e não dá para desfazer."
                            : "O registro some com o texto, o autor e a data — o histórico deste contato deixa de mostrar que isso aconteceu. Não dá para desfazer."
                        }
                        triggerLabel={`Excluir ${rotulo.toLowerCase()} de ${formatarDataHora(item.occurredAt)}`}
                      />
                    ) : null}
                  </div>

                  {item.body ? (
                    <p className="mt-1 whitespace-pre-wrap text-sm">{item.body}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
