"use client";

import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, CloudOff, RefreshCw, TriangleAlert } from "lucide-react";

import { ConfirmAction } from "@/components/confirm-action";
import { CopiarTexto } from "@/components/copiar-texto";
import { Button } from "@/components/ui/button";
import { armazemDaFila, type PedacoGuardado } from "@/lib/local/banco-da-fila";
import { esperaServidor, type ItemDaFila } from "@/lib/local/fila";
import { filaDoUsuario, sincronizarAgora } from "@/lib/local/sincronizador";
import { useUsuarioLocal } from "@/lib/local/usuario";
import { formatarDataHora } from "@/lib/formatar";

/**
 * O que este aparelho gravou e o servidor ainda não tem.
 *
 * É a outra metade de "guardar e perguntar", a escolha do Renato em 21/set:
 * recusa não desfaz nada sozinha, e por isso precisa existir um lugar onde
 * decidir. Sem esta tela, um item recusado ficaria para sempre segurando
 * quem depende dele, sem ninguém saber por quê.
 *
 * **Descartar é a única forma de o trabalho da pessoa sumir da tela**, e é
 * explícita. Como o pendente nunca entrou no espelho, descartar é só tirar o
 * item da fila: a linha volta sozinha ao que o servidor diz.
 */

function Linha({ item, userId }: { item: ItemDaFila; userId: string }) {
  const emConflito = item.estado === "conflito";
  const fila = armazemDaFila(filaDoUsuario(userId));

  async function tentarDeNovo() {
    await fila.gravar({ ...item, estado: "pendente", motivo: null });
    void sincronizarAgora(userId);
  }

  async function descartar() {
    await fila.apagar(item.id);
  }

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-2xl border p-3">
      {emConflito ? (
        <TriangleAlert className="h-4 w-4 shrink-0 text-destructive" />
      ) : (
        <CloudOff className="h-4 w-4 shrink-0 text-muted-foreground" />
      )}

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.rotulo}</p>
        <p className="text-xs text-muted-foreground">
          {formatarDataHora(item.criada_em)}
          {emConflito && item.motivo ? (
            <>
              {" · "}
              <span className="text-destructive">{item.motivo}</span>
            </>
          ) : null}
        </p>
      </div>

      {emConflito ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={tentarDeNovo}
          >
            <RefreshCw className="mr-1 h-4 w-4" />
            Tentar de novo
          </Button>

          <ConfirmAction
            action={descartar}
            hidden={{}}
            title={`Descartar “${item.rotulo}”?`}
            consequence="Esta alteração nunca chegou ao servidor. Descartar é perdê-la: a tela volta ao que está no servidor, e não dá para desfazer."
            confirmLabel="Descartar a alteração"
            triggerLabel="Descartar"
          />
        </>
      ) : null}
    </li>
  );
}

/** O que uma página de Observações tem parado neste aparelho. */
type TextoParado = { paginaId: string; recusada?: string; pedacos: PedacoGuardado[] };

/** Junta por página, separando o recusado do que só espera a rede. */
function porPagina(pedacos: PedacoGuardado[]): TextoParado[] {
  const grupos = new Map<string, TextoParado>();
  for (const p of pedacos) {
    const chave = `${p.page_id}:${p.recusada ? "recusada" : "esperando"}`;
    const grupo = grupos.get(chave);
    if (grupo) grupo.pedacos.push(p);
    else grupos.set(chave, { paginaId: p.page_id, recusada: p.recusada, pedacos: [p] });
  }
  return [...grupos.values()];
}

/**
 * Texto das Observações que não subiu. Recusado, mostra o texto: ele não
 * está em nenhum outro lugar, e copiar é o único jeito de aproveitá-lo.
 */
function LinhaDeTexto({ parado, userId }: { parado: TextoParado; userId: string }) {
  const { recusada, pedacos } = parado;
  const [texto, setTexto] = useState("");
  const [ilegivel, setIlegivel] = useState(false);

  useEffect(() => {
    if (!recusada) return;
    let vivo = true;
    // Sob demanda: traz o Yjs, e quase nunca há texto recusado.
    void import("@/lib/local/texto-das-observacoes")
      .then(({ textoDosPedacos }) => {
        if (vivo) setTexto(textoDosPedacos(pedacos.map((p) => p.update)));
      })
      .catch(() => {
        if (vivo) setIlegivel(true);
      });
    return () => {
      vivo = false;
    };
  }, [recusada, pedacos]);

  const ids = pedacos.map((p) => p.id!);
  const tabela = filaDoUsuario(userId).observacoes;

  async function tentarDeNovo() {
    await tabela.where("id").anyOf(ids).modify((p) => {
      delete p.recusada;
    });
    void sincronizarAgora(userId);
  }

  async function descartar() {
    await tabela.bulkDelete(ids);
  }

  return (
    <li className="space-y-2 rounded-2xl border p-3">
      <div className="flex flex-wrap items-center gap-3">
        {recusada ? (
          <TriangleAlert className="h-4 w-4 shrink-0 text-destructive" />
        ) : (
          <CloudOff className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Texto das Observações de um processo</p>
          <p className="text-xs text-muted-foreground">{formatarDataHora(pedacos[0].criada_em)}</p>
          {recusada ? <p className="text-xs text-destructive">{recusada}</p> : null}
        </div>

        {recusada ? (
          <>
            {texto ? (
              <CopiarTexto texto={texto} rotulo="o texto">
                Copiar o texto
              </CopiarTexto>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={tentarDeNovo}
            >
              <RefreshCw className="mr-1 h-4 w-4" />
              Tentar de novo
            </Button>
            <ConfirmAction
              action={descartar}
              hidden={{}}
              title="Descartar este texto?"
              consequence="Ele nunca chegou ao servidor e só existe neste aparelho. Copie antes, se ainda precisar: descartar é perdê-lo, e não dá para desfazer."
              confirmLabel="Descartar o texto"
              triggerLabel="Descartar"
            />
          </>
        ) : null}
      </div>
      {ilegivel ? (
        <p className="text-xs text-destructive">
          Não foi possível mostrar o texto. Recarregue a página antes de decidir.
        </p>
      ) : null}
      {texto ? (
        <p className="max-h-60 overflow-y-auto rounded-xl bg-muted p-3 text-sm whitespace-pre-wrap">
          {texto}
        </p>
      ) : null}
    </li>
  );
}

export function Bandeja({ userId }: { userId?: string }) {
  const { userId: doAparelho } = useUsuarioLocal();
  const dono = userId ?? doAparelho;

  const naFila = useLiveQuery(
    () => (dono ? armazemDaFila(filaDoUsuario(dono)).listar() : Promise.resolve([])),
    [dono],
  );

  const pedacos = useLiveQuery(
    async () => (dono ? filaDoUsuario(dono).observacoes.orderBy("id").toArray() : []),
    [dono],
  );
  const textos = useMemo(() => porPagina(pedacos ?? []), [pedacos]);

  if (!dono || !naFila || !pedacos) return null;

  // O que já subiu e só espera a leitura está salvo no servidor.
  const itens = naFila.filter(esperaServidor);

  if (itens.length === 0 && textos.length === 0) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <CheckCircle2 className="h-4 w-4 text-success" />
        Tudo salvo no servidor. Nada esperando neste aparelho.
      </p>
    );
  }

  const conflitos = itens.filter((i) => i.estado === "conflito");
  const esperando = itens.filter((i) => i.estado === "pendente");
  const textosRecusados = textos.filter((t) => t.recusada);
  const textosEsperando = textos.filter((t) => !t.recusada);

  return (
    <div className="space-y-6">
      {conflitos.length + textosRecusados.length > 0 ? (
        <section className="space-y-2">
          <div>
            <h3 className="text-sm font-semibold text-destructive">
              O servidor não aceitou
            </h3>
            <p className="text-xs text-muted-foreground">
              Continuam aqui até você decidir. Nada foi desfeito sozinho.
            </p>
          </div>
          <ul className="space-y-2">
            {conflitos.map((item) => (
              <Linha key={item.id} item={item} userId={dono} />
            ))}
            {textosRecusados.map((t) => (
              <LinhaDeTexto key={t.paginaId} parado={t} userId={dono} />
            ))}
          </ul>
        </section>
      ) : null}

      {esperando.length + textosEsperando.length > 0 ? (
        <section className="space-y-2">
          <div>
            <h3 className="text-sm font-semibold">Esperando conexão</h3>
            <p className="text-xs text-muted-foreground">
              Sobem sozinhas assim que houver internet, na ordem em que você fez.
            </p>
          </div>
          <ul className="space-y-2">
            {esperando.map((item) => (
              <Linha key={item.id} item={item} userId={dono} />
            ))}
            {textosEsperando.map((t) => (
              <LinhaDeTexto key={t.paginaId} parado={t} userId={dono} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
