"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { FieldError } from "@/components/field-error";
import { FormDialog, useDispensarErro } from "@/components/form-dialog";
import { NativeSelect } from "@/components/native-select";
import { TabelaDeParcelas } from "@/components/tabela-de-parcelas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { criarCobranca } from "@/features/financeiro/escritas-locais";
import { hojeEmSaoPaulo } from "@/lib/formatar";
import { erroDoValorDigitado, parseMoney } from "@/lib/numbers";
import { METODOS, ROTULO_DO_METODO, type Metodo } from "@/lib/parcelas";
import {
  erroDoPlano,
  paraEnvio,
  planoGerado,
  type LinhaDoPlano,
} from "@/lib/plano-de-parcelas";
import { formatarMoeda } from "@/lib/totals";

const PARCELAS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24];

type Moeda = "BRL" | "USD";

/** Os campos de cima: geram a tabela enquanto ninguém mexe nela. */
type Campos = {
  total: string;
  moeda: Moeda;
  tabela: string;
  quantidade: number;
  vencimento: string;
  metodo: Metodo;
};

/** O que se cobra numa moeda. Cada parte vira uma cobrança (REC-13). */
type Parte = {
  campos: Campos;
  linhas: LinhaDoPlano[];
  /** Alguém acertou a tabela à mão: os campos de cima não a refazem mais. */
  mexida: boolean;
};

const camposIniciais = (moeda: Moeda): Campos => ({
  total: "",
  moeda,
  tabela: "",
  quantidade: 1,
  vencimento: hojeEmSaoPaulo(),
  metodo: "pix",
});

const totalDos = (c: Campos) => parseMoney(c.total) ?? 0;

// Data apagada no meio da digitação: divide a partir de hoje até ela voltar.
const planoDos = (c: Campos) =>
  planoGerado(totalDos(c), c.quantidade, c.vencimento || hojeEmSaoPaulo(), c.metodo);

const parteVazia = (moeda: Moeda): Parte => {
  const campos = camposIniciais(moeda);
  return { campos, linhas: planoDos(campos), mexida: false };
};

const outraMoeda = (m: Moeda): Moeda => (m === "BRL" ? "USD" : "BRL");

const parteFechada = ({ campos, linhas }: Parte) =>
  erroDoValorDigitado(campos.total) === null && erroDoPlano(totalDos(campos), linhas) === null;

/** Há algo a perder? A moeda não conta: ela é só a outra da parte 1. */
function preenchida({ campos, mexida }: Parte): boolean {
  const inicial = camposIniciais(campos.moeda);
  return mexida || (Object.keys(inicial) as (keyof Campos)[]).some((c) => campos[c] !== inicial[c]);
}

/**
 * O que está sendo cobrado, numa parte ou em duas — uma em cada moeda, nunca
 * convertidas nem somadas. Com uma parte só, a janela não fala em partes.
 */
export function NovaCobranca({ personId }: { personId: string }) {
  const [partes, setPartes] = useState(() => [parteVazia("BRL")]);
  const duas = partes.length === 2;

  // As duas moedas nunca se repetem: a outra parte fica sempre com a outra.
  function mudarParte(indice: number, nova: Parte) {
    setPartes(
      partes.map((p, i) =>
        i === indice
          ? nova
          : { ...p, campos: { ...p.campos, moeda: outraMoeda(nova.campos.moeda) } },
      ),
    );
  }

  // Só o que a tela aceita: "3000,500" seria lido como três milhões.
  const valores = partes
    .filter((p) => totalDos(p.campos) > 0 && erroDoValorDigitado(p.campos.total) === null)
    .map((p) => formatarMoeda(totalDos(p.campos), p.campos.moeda));

  return (
    <FormDialog
      acao={criarCobranca}
      titulo="Nova cobrança"
      descricao="O valor combinado com o cliente e em quantas vezes ele paga. Cada parcela se acerta na tabela."
      gatilho={
        <Button size="sm">
          <Plus className="mr-1 h-4 w-4" />
          Nova cobrança
        </Button>
      }
      salvar={duas ? "Criar cobranças" : "Criar cobrança"}
      pendente="Criando..."
      podeSalvar={partes.every(parteFechada)}
      larga={duas}
      aoAbrir={() => setPartes([parteVazia("BRL")])}
    >
      {/* A organização quem põe é a ação, tirada da pessoa. */}
      <input type="hidden" name="person_id" value={personId} />

      <div className="space-y-1">
        <Label htmlFor="cobranca-title">O que está sendo cobrado</Label>
        <Input
          id="cobranca-title"
          name="title"
          placeholder="Ex.: EB-1A — honorários"
          required
          className="rounded-xl"
        />
      </div>

      {partes.map((parte, i) => (
        <ParteDaCobranca
          key={i}
          parte={parte}
          numero={duas ? i + 1 : null}
          id={i === 0 ? "cobranca" : `cobranca-${i + 1}`}
          aoMudar={(nova) => mudarParte(i, nova)}
          aoRemover={i === 0 ? undefined : () => setPartes(partes.slice(0, i))}
        />
      ))}

      {duas ? (
        valores.length > 0 ? (
          <p className="text-sm font-medium">{`Total: ${valores.join(" + ")}`}</p>
        ) : null
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setPartes([...partes, parteVazia(outraMoeda(partes[0].campos.moeda))])}
        >
          + Adicionar parte em outra moeda
        </Button>
      )}
    </FormDialog>
  );
}

/**
 * Os campos de cima dividem igual (`planoGerado`) e a tabela deixa acertar
 * cada parcela. Depois de mexida, os de cima não apagam o que foi digitado;
 * só "Dividir igual de novo", avisando.
 *
 * A caixa de fora é sempre a mesma, e só ganha moldura e nome com duas
 * partes: adicionar a segunda não remonta a primeira. Os campos repetem o
 * `name` nas duas, e a ação os lê na ordem da tela.
 */
function ParteDaCobranca({
  parte,
  numero,
  id,
  aoMudar,
  aoRemover,
}: {
  parte: Parte;
  /** Nulo quando há uma parte só. */
  numero: number | null;
  /** Prefixo dos `id` dos campos. */
  id: string;
  aoMudar: (nova: Parte) => void;
  aoRemover?: () => void;
}) {
  const { campos, linhas, mexida } = parte;
  const [confirmandoDivisao, setConfirmandoDivisao] = useState(false);
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);
  const dispensarErro = useDispensarErro();

  const total = totalDos(campos);

  function mudar(parcial: Partial<Campos>) {
    const novos = { ...campos, ...parcial };
    aoMudar({ ...parte, campos: novos, linhas: mexida ? linhas : planoDos(novos) });
  }

  function dividirIgual() {
    aoMudar({ campos, linhas: planoDos(campos), mexida: false });
    setConfirmandoDivisao(false);
  }

  function remover() {
    // O erro na tela pode ser desta parte, que deixa de existir.
    dispensarErro();
    aoRemover?.();
  }

  return (
    <div
      role={numero ? "group" : undefined}
      aria-label={numero ? `Parte ${numero}` : undefined}
      className={numero ? "space-y-4 rounded-2xl border p-3" : "space-y-4"}
    >
      {numero ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{`Parte ${numero}`}</p>
          {aoRemover && !confirmandoRemocao ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-primary/60 hover:text-destructive"
              onClick={() => (preenchida(parte) ? setConfirmandoRemocao(true) : remover())}
            >
              Remover
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Em linha, e não `ConfirmAction`: o formulário dele enviaria o da janela. */}
      {confirmandoRemocao ? (
        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm">O que foi preenchido na parte 2 se perde.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={remover}>
              Remover mesmo assim
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmandoRemocao(false)}>
              Manter a parte 2
            </Button>
          </div>
        </div>
      ) : null}

      <input type="hidden" name="parcelas" value={JSON.stringify(paraEnvio(linhas, ""))} />

      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <div className="space-y-1">
          <Label htmlFor={`${id}-amount`}>Valor cobrado</Label>
          <Input
            id={`${id}-amount`}
            name="amount"
            inputMode="decimal"
            placeholder="0,00"
            required
            value={campos.total}
            onChange={(e) => mudar({ total: e.target.value })}
            className="rounded-xl"
          />
          <FieldError mensagem={erroDoValorDigitado(campos.total)} pequeno />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-currency`}>Moeda</Label>
          <NativeSelect
            id={`${id}-currency`}
            name="currency"
            value={campos.moeda}
            onChange={(e) => mudar({ moeda: e.target.value as Moeda })}
          >
            <option value="BRL">R$</option>
            <option value="USD">US$</option>
          </NativeSelect>
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${id}-list`}>Valor de tabela (opcional)</Label>
        <Input
          id={`${id}-list`}
          name="list_amount"
          inputMode="decimal"
          placeholder="Só se houve desconto"
          value={campos.tabela}
          onChange={(e) => mudar({ tabela: e.target.value })}
          className="rounded-xl"
        />
        <p className="text-xs text-muted-foreground">
          O desconto é a diferença entre este e o valor cobrado.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
        <div className="space-y-1">
          <Label htmlFor={`${id}-qtd`}>Parcelas</Label>
          <NativeSelect
            id={`${id}-qtd`}
            value={campos.quantidade}
            onChange={(e) => mudar({ quantidade: Number(e.target.value) })}
          >
            {PARCELAS.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "À vista" : `${n}x`}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-venc`}>Primeiro vencimento</Label>
          <Input
            id={`${id}-venc`}
            type="date"
            value={campos.vencimento}
            onChange={(e) => mudar({ vencimento: e.target.value })}
            className="rounded-xl"
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${id}-metodo`}>Forma de pagamento</Label>
        <NativeSelect
          id={`${id}-metodo`}
          value={campos.metodo}
          onChange={(e) => mudar({ metodo: e.target.value as Metodo })}
        >
          {METODOS.map((m) => (
            <option key={m} value={m}>
              {ROTULO_DO_METODO[m]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {total > 0 || mexida ? (
        <TabelaDeParcelas
          linhas={linhas}
          total={total}
          moeda={campos.moeda}
          aoMudar={(novas) => aoMudar({ campos, linhas: novas, mexida: true })}
        />
      ) : (
        <p className="text-xs text-muted-foreground">As parcelas aparecem com o valor cobrado.</p>
      )}

      {!mexida ? null : confirmandoDivisao ? (
        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm">As mudanças nas parcelas se perdem.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={dividirIgual}>
              Dividir mesmo assim
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmandoDivisao(false)}>
              Manter as mudanças
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setConfirmandoDivisao(true)}>
          Dividir igual de novo
        </Button>
      )}
    </div>
  );
}
