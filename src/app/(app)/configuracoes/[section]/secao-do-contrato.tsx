"use client";

import * as React from "react";

import { Loader2 } from "lucide-react";

import { EditorDoContrato } from "@/components/contrato/editor-do-contrato";
import { PreviaDoContrato } from "@/components/contrato/previa-do-contrato";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  lerModeloDoContrato,
  SEM_INTERNET,
  salvarModeloDoContrato,
  type ModeloDoContrato,
  type VistoComTexto,
} from "@/features/settings/contrato";
import { camposDoContrato } from "@/lib/contrato/dados";
import { EXEMPLOS, PESSOA_DE_EXEMPLO } from "@/lib/contrato/exemplos";
import { montarContrato } from "@/lib/contrato/montagem";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { hojeEmSaoPaulo } from "@/lib/formatar";
import { METODOS, ROTULO_DO_METODO, type Metodo } from "@/lib/parcelas";
import { createClient } from "@/lib/supabase/client";

const CORPO_VAZIO: CorpoDoContrato = [{ type: "p", children: [{ text: "" }] }];
const TEXTO_SEM_VISTO: CorpoDoContrato = [{ type: "p", children: [{ text: "[Texto do contrato do visto]" }] }];

type Carga =
  | { estado: "carregando" }
  | { estado: "sem-internet" }
  | { estado: "erro"; mensagem: string }
  | { estado: "pronto"; modelo: ModeloDoContrato | null; vistos: VistoComTexto[] };

/** A data de hoje mais sete dias, só para o "válido até" do exemplo. */
function validoAteDoExemplo(): string {
  const d = new Date(`${hojeEmSaoPaulo()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

/**
 * Configurações → Contrato: o modelo único, quem assina pela Duli e a frase de
 * cada método de pagamento. Só com internet: lê e grava pelo cliente do
 * navegador, e a RLS decide quem grava. "Ver exemplo" desenha o modelo com três
 * planos inventados, sem dado de ninguém.
 */
export function SecaoDoContrato({ organizationId, daGestao }: { organizationId: string; daGestao: boolean }) {
  const [carga, setCarga] = React.useState<Carga>(() =>
    typeof navigator !== "undefined" && navigator.onLine === false
      ? { estado: "sem-internet" }
      : { estado: "carregando" },
  );

  React.useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    let vivo = true;
    lerModeloDoContrato(createClient(), organizationId)
      .then((r) => {
        if (!vivo) return;
        if (r.error === SEM_INTERNET) setCarga({ estado: "sem-internet" });
        else if (r.error) setCarga({ estado: "erro", mensagem: r.error });
        else setCarga({ estado: "pronto", modelo: r.modelo, vistos: r.vistos });
      })
      .catch(() => {
        if (vivo) setCarga({ estado: "erro", mensagem: "Não foi possível abrir o modelo. Tente de novo." });
      });
    return () => {
      vivo = false;
    };
  }, [organizationId]);

  if (carga.estado === "sem-internet") return <p className="text-sm text-muted-foreground">{SEM_INTERNET}</p>;
  if (carga.estado === "erro") return <p className="text-sm text-destructive">{carga.mensagem}</p>;
  if (carga.estado === "carregando") {
    return (
      <div className="flex min-h-[20vh] items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  return (
    <Formulario organizationId={organizationId} daGestao={daGestao} inicial={carga.modelo} vistos={carga.vistos} />
  );
}

function Formulario({
  organizationId,
  daGestao,
  inicial,
  vistos,
}: {
  organizationId: string;
  daGestao: boolean;
  inicial: ModeloDoContrato | null;
  vistos: VistoComTexto[];
}) {
  const [corpo, setCorpo] = React.useState<CorpoDoContrato>(inicial?.corpo?.length ? inicial.corpo : CORPO_VAZIO);
  const [assinante, setAssinante] = React.useState(inicial?.assinante ?? { nome: "", cargo: "", email: "" });
  const [frases, setFrases] = React.useState<Partial<Record<Metodo, string>>>(inicial?.frases ?? {});
  const [versao, setVersao] = React.useState<string | null>(inicial?.versao ?? null);
  const [mensagem, setMensagem] = React.useState<{ texto: string; erro: boolean } | null>(null);
  const [salvando, setSalvando] = React.useState(false);
  const [exemplo, setExemplo] = React.useState(false);

  async function salvar() {
    setSalvando(true);
    setMensagem(null);
    try {
      const r = await salvarModeloDoContrato(createClient(), organizationId, { corpo, assinante, frases, versao });
      if (r.error) setMensagem({ texto: r.error, erro: true });
      else {
        if (r.versao) setVersao(r.versao);
        setMensagem({ texto: "Modelo salvo.", erro: false });
      }
    } catch {
      setMensagem({ texto: "Não foi possível salvar. Tente de novo.", erro: true });
    } finally {
      setSalvando(false);
    }
  }

  const campo = (rotulo: string, chave: keyof typeof assinante, tipo = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={`assinante-${chave}`}>{rotulo}</Label>
      <Input
        id={`assinante-${chave}`}
        type={tipo}
        className="rounded-xl"
        value={assinante[chave]}
        disabled={!daGestao}
        onChange={(e) => setAssinante((a) => ({ ...a, [chave]: e.target.value }))}
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-3xl border bg-card p-4 sm:p-6">
        <div>
          <h3 className="font-semibold">Modelo do contrato</h3>
          <p className="text-sm text-muted-foreground">
            O texto único do contrato, com os campos da ficha e os blocos de serviços e de pagamento.
          </p>
        </div>
        {daGestao ? (
          <EditorDoContrato valorInicial={corpo} aoMudar={setCorpo} modo="modelo" />
        ) : (
          <PreviaDoContrato corpo={corpo} />
        )}
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-4 sm:p-6">
        <h3 className="font-semibold">Quem assina pela Duli</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          {campo("Nome", "nome")}
          {campo("Cargo", "cargo")}
          {campo("E-mail", "email", "email")}
        </div>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-4 sm:p-6">
        <div>
          <h3 className="font-semibold">Frases de pagamento</h3>
          <p className="text-sm text-muted-foreground">
            Entram no fim da cláusula de pagamento, uma vez por método usado.
          </p>
        </div>
        <div className="grid gap-4">
          {METODOS.map((metodo) => (
            <div key={metodo} className="space-y-1.5">
              <Label htmlFor={`frase-${metodo}`}>{ROTULO_DO_METODO[metodo]}</Label>
              <Textarea
                id={`frase-${metodo}`}
                className="rounded-xl"
                value={frases[metodo] ?? ""}
                disabled={!daGestao}
                onChange={(e) => setFrases((f) => ({ ...f, [metodo]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        {daGestao ? (
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? "Salvando…" : "Salvar"}
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => setExemplo((v) => !v)}>
          Ver exemplo
        </Button>
        {mensagem ? (
          <p
            role={mensagem.erro ? "alert" : "status"}
            className={mensagem.erro ? "text-sm text-destructive" : "text-sm text-success"}
          >
            {mensagem.texto}
          </p>
        ) : null}
      </div>

      {exemplo ? <Exemplos corpo={corpo} assinante={assinante} frases={frases} vistos={vistos} /> : null}
    </div>
  );
}

/** O modelo montado com cada um dos três planos de exemplo. */
function Exemplos({
  corpo,
  assinante,
  frases,
  vistos,
}: {
  corpo: CorpoDoContrato;
  assinante: ModeloDoContrato["assinante"];
  frases: Partial<Record<Metodo, string>>;
  vistos: VistoComTexto[];
}) {
  const montados = React.useMemo(() => {
    const textos = vistos.flatMap((v) => (v.contract_text ? [v.contract_text] : [])).slice(0, 2);
    const servicos = textos.length > 0 ? textos : [TEXTO_SEM_VISTO];
    const campos = camposDoContrato(
      PESSOA_DE_EXEMPLO,
      { nome: assinante.nome.trim() || "[Assinante da Duli]", cargo: assinante.cargo.trim() || "[Cargo]" },
      { hoje: hojeEmSaoPaulo(), validoAte: validoAteDoExemplo() },
    );
    return EXEMPLOS.map((e) => montarContrato(corpo, { campos, servicos, forma: e.forma, frases }));
  }, [corpo, assinante, frases, vistos]);

  return (
    <section className="space-y-3 rounded-3xl border bg-card p-4 sm:p-6">
      <Tabs defaultValue="0">
        <TabsList className="h-auto flex-wrap">
          {EXEMPLOS.map((e, i) => (
            <TabsTrigger key={e.titulo} value={String(i)}>
              {e.titulo}
            </TabsTrigger>
          ))}
        </TabsList>
        {montados.map((m, i) => (
          <TabsContent key={EXEMPLOS[i]!.titulo} value={String(i)}>
            <PreviaDoContrato corpo={m} />
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
