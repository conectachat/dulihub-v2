"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { FieldError } from "@/components/field-error";
import { FormDialog } from "@/components/form-dialog";
import { NativeSelect } from "@/components/native-select";
import { TabelaDeParcelas } from "@/components/tabela-de-parcelas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { criarCobranca } from "@/features/financeiro/escritas-locais";
import { hojeEmSaoPaulo } from "@/lib/formatar";
import { erroDoValorDigitado, parseMoney } from "@/lib/numbers";
import { METODOS, ROTULO_DO_METODO, type Metodo } from "@/lib/parcelas";
import { erroDoPlano, paraEnvio, planoGerado } from "@/lib/plano-de-parcelas";

const PARCELAS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24];

/** Os campos de cima: geram a tabela enquanto ninguém mexe nela. */
type Campos = {
  total: string;
  moeda: "BRL" | "USD";
  quantidade: number;
  vencimento: string;
  metodo: Metodo;
};

const camposIniciais = (): Campos => ({
  total: "",
  moeda: "BRL",
  quantidade: 1,
  vencimento: hojeEmSaoPaulo(),
  metodo: "pix",
});

const totalDos = (c: Campos) => parseMoney(c.total) ?? 0;

// Data apagada no meio da digitação: divide a partir de hoje até ela voltar.
const planoDos = (c: Campos) =>
  planoGerado(totalDos(c), c.quantidade, c.vencimento || hojeEmSaoPaulo(), c.metodo);

/**
 * Os campos de cima dividem igual (`planoGerado`) e a tabela deixa acertar
 * cada parcela. Depois de mexida, os de cima não apagam o que foi digitado;
 * só "Dividir igual de novo", avisando.
 */
export function NovaCobranca({ personId }: { personId: string }) {
  const [campos, setCampos] = useState(camposIniciais);
  const [linhas, setLinhas] = useState(() => planoDos(camposIniciais()));
  const [mexida, setMexida] = useState(false);
  const [confirmandoDivisao, setConfirmandoDivisao] = useState(false);

  const total = totalDos(campos);
  const erroDoTotal = erroDoValorDigitado(campos.total);

  function mudar(parte: Partial<Campos>) {
    const novos = { ...campos, ...parte };
    setCampos(novos);
    if (!mexida) setLinhas(planoDos(novos));
  }

  function dividirIgual(c: Campos) {
    setLinhas(planoDos(c));
    setMexida(false);
    setConfirmandoDivisao(false);
  }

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
      salvar="Criar cobrança"
      pendente="Criando..."
      podeSalvar={erroDoTotal === null && erroDoPlano(total, linhas) === null}
      aoAbrir={() => {
        setCampos(camposIniciais());
        dividirIgual(camposIniciais());
      }}
    >
      <input type="hidden" name="person_id" value={personId} />
      {/* A organização quem põe é a ação, tirada da pessoa. */}
      <input type="hidden" name="parcelas" value={JSON.stringify(paraEnvio(linhas, ""))} />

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

      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <div className="space-y-1">
          <Label htmlFor="cobranca-amount">Valor cobrado</Label>
          <Input
            id="cobranca-amount"
            name="amount"
            inputMode="decimal"
            placeholder="0,00"
            required
            value={campos.total}
            onChange={(e) => mudar({ total: e.target.value })}
            className="rounded-xl"
          />
          <FieldError mensagem={erroDoTotal} pequeno />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cobranca-currency">Moeda</Label>
          <NativeSelect
            id="cobranca-currency"
            name="currency"
            value={campos.moeda}
            onChange={(e) => mudar({ moeda: e.target.value as Campos["moeda"] })}
          >
            <option value="BRL">R$</option>
            <option value="USD">US$</option>
          </NativeSelect>
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="cobranca-list">Valor de tabela (opcional)</Label>
        <Input
          id="cobranca-list"
          name="list_amount"
          inputMode="decimal"
          placeholder="Só se houve desconto"
          className="rounded-xl"
        />
        <p className="text-xs text-muted-foreground">
          O desconto é a diferença entre este e o valor cobrado.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
        <div className="space-y-1">
          <Label htmlFor="cobranca-qtd">Parcelas</Label>
          <NativeSelect
            id="cobranca-qtd"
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
          <Label htmlFor="cobranca-venc">Primeiro vencimento</Label>
          <Input
            id="cobranca-venc"
            type="date"
            value={campos.vencimento}
            onChange={(e) => mudar({ vencimento: e.target.value })}
            className="rounded-xl"
          />
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor="cobranca-metodo">Forma de pagamento</Label>
        <NativeSelect
          id="cobranca-metodo"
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
          aoMudar={(novas) => {
            setLinhas(novas);
            setMexida(true);
          }}
        />
      ) : (
        <p className="text-xs text-muted-foreground">As parcelas aparecem com o valor cobrado.</p>
      )}

      {!mexida ? null : confirmandoDivisao ? (
        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm">As mudanças nas parcelas se perdem.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => dividirIgual(campos)}>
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
    </FormDialog>
  );
}
