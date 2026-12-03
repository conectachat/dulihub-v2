"use client";

import { X } from "lucide-react";

import { FieldError } from "@/components/field-error";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatarDia } from "@/lib/formatar";
import { parseMoney } from "@/lib/numbers";
import { METODOS, ROTULO_DO_METODO, type Metodo } from "@/lib/parcelas";
import {
  ajustadoNaUltima,
  diferencaEmCentavos,
  erroDoPlano,
  linhaNova,
  type LinhaDoPlano,
} from "@/lib/plano-de-parcelas";
import { emCentavos, emMoeda, formatarMoeda } from "@/lib/totals";

/**
 * As parcelas de uma cobrança, uma por linha: valor, vencimento e forma.
 *
 * Controlada: quem usa guarda as linhas e o total (a Nova cobrança, o "Editar
 * parcelas"), e decide com `erroDoPlano` se pode salvar. A conta mora em
 * `lib/plano-de-parcelas.ts`; aqui só o desenho.
 */
export function TabelaDeParcelas({
  linhas,
  total,
  moeda,
  aoMudar,
}: {
  linhas: LinhaDoPlano[];
  total: number;
  moeda: "BRL" | "USD";
  aoMudar: (linhas: LinhaDoPlano[]) => void;
}) {
  const mudar = (chave: string, parte: Partial<LinhaDoPlano>) =>
    aoMudar(linhas.map((l) => (l.chave === chave ? { ...l, ...parte } : l)));

  return (
    <div className="space-y-2">
      <div className="hidden gap-2 px-7 text-xs text-muted-foreground sm:grid sm:grid-cols-[1fr_9.5rem_8rem] sm:pr-10">
        <span>Valor</span>
        <span>Vencimento</span>
        <span>Forma</span>
      </div>

      <ol className="space-y-3 sm:space-y-2">
        {linhas.map((l, i) => (
          <Linha
            key={l.chave}
            linha={l}
            numero={i + 1}
            aoMudar={(parte) => mudar(l.chave, parte)}
            aoRemover={() => aoMudar(linhas.filter((x) => x.chave !== l.chave))}
          />
        ))}
      </ol>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={linhas.length >= 36}
        onClick={() => aoMudar([...linhas, linhaNova(linhas, total)])}
      >
        + Adicionar parcela
      </Button>

      <div aria-live="polite">
        <Soma linhas={linhas} total={total} moeda={moeda} aoMudar={aoMudar} />
      </div>
    </div>
  );
}

function Linha({
  linha,
  numero,
  aoMudar,
  aoRemover,
}: {
  linha: LinhaDoPlano;
  numero: number;
  aoMudar: (parte: Partial<LinhaDoPlano>) => void;
  aoRemover: () => void;
}) {
  // As regras de linha do `erroDoPlano`, sem a da soma: o total é o próprio valor.
  const erro = erroDoPlano(parseMoney(linha.amount) ?? 0, [linha]);
  const travada = linha.paga
    ? "Desfaça a baixa antes de remover."
    : linha.temAnexo
      ? "Remova os anexos antes."
      : null;

  return (
    <li className="flex flex-wrap items-start gap-2">
      <span className="w-5 shrink-0 pt-1.5 text-sm text-muted-foreground">{numero}</span>

      {/* No celular, uma embaixo da outra; na tela larga, em colunas. */}
      <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_9.5rem_8rem]">
        <div>
          <Input
            aria-label={`Valor da parcela ${numero}`}
            aria-invalid={erro ? true : undefined}
            inputMode="decimal"
            placeholder="0,00"
            value={linha.amount}
            onChange={(e) => aoMudar({ amount: e.target.value })}
            className="rounded-xl"
          />
          <FieldError mensagem={erro} pequeno className="mt-1" />
        </div>

        {linha.paga ? (
          <p className="pt-1.5 text-sm">
            {formatarDia(linha.due_on)}{" "}
            <span className="text-xs font-medium text-success">
              {linha.paidOn ? `Paga em ${formatarDia(linha.paidOn).slice(0, 5)}` : "Paga"}
            </span>
          </p>
        ) : (
          <Input
            aria-label={`Vencimento da parcela ${numero}`}
            type="date"
            required
            value={linha.due_on}
            onChange={(e) => aoMudar({ due_on: e.target.value })}
            className="rounded-xl"
          />
        )}

        <NativeSelect
          aria-label={`Forma da parcela ${numero}`}
          value={linha.method}
          onChange={(e) => aoMudar({ method: e.target.value as Metodo })}
        >
          {METODOS.map((m) => (
            <option key={m} value={m}>
              {ROTULO_DO_METODO[m]}
            </option>
          ))}
        </NativeSelect>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="shrink-0 text-primary/60 hover:text-destructive"
        aria-label={`Remover a parcela ${numero}`}
        disabled={travada !== null}
        title={travada ?? undefined}
        onClick={aoRemover}
      >
        <X className="h-4 w-4" />
      </Button>

      {/* O `title` de botão desabilitado não aparece no toque nem no teclado. */}
      {travada ? <p className="basis-full pl-7 text-xs text-muted-foreground">{travada}</p> : null}
    </li>
  );
}

function Soma({
  linhas,
  total,
  moeda,
  aoMudar,
}: {
  linhas: LinhaDoPlano[];
  total: number;
  moeda: "BRL" | "USD";
  aoMudar: (linhas: LinhaDoPlano[]) => void;
}) {
  const diferenca = diferencaEmCentavos(total, linhas);
  const dinheiro = (centavos: number) => formatarMoeda(emMoeda(centavos), moeda);

  // Sem linha nenhuma a conta "fecha" com total zero, mas não há o que gravar.
  if (linhas.length === 0 && diferenca === 0) {
    return (
      <p className="text-sm font-medium text-destructive">
        A cobrança precisa de ao menos uma parcela.
      </p>
    );
  }

  if (diferenca === 0) {
    const t = dinheiro(emCentavos(total));
    return <p className="text-sm text-muted-foreground">{`Soma ${t} de ${t} ✓`}</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="text-sm font-medium text-destructive">
        {diferenca > 0 ? `Faltam ${dinheiro(diferenca)}` : `Sobram ${dinheiro(-diferenca)}`}
      </p>
      {linhas.some((l) => !l.paga) ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => aoMudar(ajustadoNaUltima(total, linhas))}
        >
          Ajustar na última parcela
        </Button>
      ) : null}
    </div>
  );
}
