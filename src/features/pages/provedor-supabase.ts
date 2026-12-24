"use client";

import type { UnifiedProvider } from "@platejs/yjs";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import { createClient } from "@/lib/supabase/client";

import { deBase64, deBytea, paraBase64, paraBytea } from "@/lib/bytes";
import { abrirPagina, recusaDefinitiva } from "@/lib/local/observacoes";
import { falhouPorRede } from "@/lib/local/usuario";

import { depositoLocal } from "./deposito-local";
import { Sincronia, type Estado, type Pedaco, type Transporte } from "./sincronia";

/**
 * Provedor do Plate que sincroniza pelo Supabase — banco + canal privado.
 *
 * A lógica difícil mora em `Sincronia` (testada sem rede). Aqui só se traduz:
 * tabelas `project_page_updates`/`project_pages` da 0024, canal
 * `pagina:<id>` com as policies de `realtime.messages`, e os eventos que o
 * Plate espera de um provedor.
 *
 * Quem o cria é o editor, não o Plate, e quem cria destrói: o Plate desiste
 * de esperar a carga em 5 s e só destrói provedor já conectado.
 */

export type OpcoesDoProvedor = {
  paginaId: string;
  organizationId: string;
  doc: Y.Doc;
  awareness?: Awareness;
  aoMudarEstado?: (e: Estado) => void;
  /** Valor atual do editor, para o conteúdo legível. Indefinido: não grava. */
  conteudo?: () => unknown;
};

/** Origem do parágrafo que a página vazia ganha ao abrir: não é edição. */
export const SEMENTE = Symbol("semente");

/** A sessão deixou de ser de quem abriu a página. */
class OutraPessoa extends Error {}

const snapshotDe = (linha: { snapshot: string | null; snapshot_version: number }) => ({
  snapshot: linha.snapshot ? deBytea(linha.snapshot) : null,
  versao: linha.snapshot_version,
});

/** Quantos pedaços por leitura. O servidor pode devolver menos. */
const POR_LEITURA = 1_000;
/** Acima disto o pedaço não vai pelo canal: os outros o leem do banco. */
const MAIOR_MENSAGEM = 200_000;
/** De quanto em quanto tempo relê o banco, para o que o canal deixar cair. */
const CONFERENCIA_MS = 15_000;
/** Pausa de edição antes de gravar o conteúdo legível ("Editado às..."). */
const PAUSA_CONTEUDO_MS = 2_000;

export class ProvedorSupabase implements UnifiedProvider {
  readonly type = "supabase";
  readonly document: Y.Doc;
  readonly awareness: Awareness;
  isConnected = false;
  isSynced = false;

  private readonly supabase = createClient();
  private readonly sincronia: Sincronia;
  private canal: RealtimeChannel | null = null;
  private conferencia: ReturnType<typeof setInterval> | null = null;
  private pausa: ReturnType<typeof setTimeout> | null = null;
  private abertura: Promise<boolean> | null = null;
  private soltar: () => void = () => {};
  private destruido = false;
  /** Quem abriu a página: nada sobe em nome de outra pessoa. */
  private dono: string | null = null;
  /** Há edição desta pessoa que o conteúdo legível ainda não tem. */
  private conteudoVelho = false;

  constructor(private readonly opcoes: OpcoesDoProvedor) {
    this.document = opcoes.doc;
    const { paginaId, organizationId } = opcoes;
    const supabase = this.supabase;

    const transporte: Transporte = {
      carregar: async () => {
        await this.conferirSessao();
        // Pedaços primeiro, snapshot depois: o que for compactado entre as
        // duas leituras já está no snapshot. Ao contrário, sumiria das duas.
        const pedacos = await this.lerPedacos(0);
        const { data, error } = await supabase
          .from("project_pages")
          .select("snapshot, snapshot_version")
          .eq("id", paginaId)
          .single();
        if (error) throw error;
        return { ...snapshotDe(data), pedacos };
      },
      buscarDepois: (id) => this.lerPedacos(id),
      snapshotSeMudou: async (versao) => {
        const { data, error } = await supabase
          .from("project_pages")
          .select("snapshot, snapshot_version")
          .eq("id", paginaId)
          .neq("snapshot_version", versao)
          .maybeSingle();
        if (error) throw error;
        return data && snapshotDe(data);
      },
      compactar: async (snapshot, ids, versao) => {
        const { data, error } = await supabase.rpc("compactar_pagina", {
          p_page: paginaId,
          p_snapshot: paraBytea(snapshot),
          p_ids: ids,
          p_versao: versao,
        });
        if (error) throw error;
        return data;
      },
      gravar: async (update) => {
        await this.conferirSessao();
        const { data, error } = await supabase
          .from("project_page_updates")
          .insert({
            organization_id: organizationId,
            page_id: paginaId,
            update: paraBytea(update),
            // O banco recusa se a sessão mudou depois da conferência.
            created_by: this.dono,
          })
          .select("id")
          .single();
        if (error) throw error;
        return data.id;
      },
      transmitir: (evento, dados) => {
        if (!this.canal || !this.isConnected || dados.length > MAIOR_MENSAGEM) return;
        void this.canal.send({ type: "broadcast", event: evento, payload: { d: paraBase64(dados) } });
      },
    };

    this.sincronia = new Sincronia(this.document, transporte, {
      awareness: opcoes.awareness,
      // O que for digitado fica no aparelho até o banco confirmar. Sem isto,
      // fechar a aba com a gravação recusada perdia o texto — e a tela
      // dizia só "tentando de novo".
      deposito: depositoLocal(paginaId, organizationId, () => this.dono),
      desistir: (erro) => erro instanceof OutraPessoa || recusaDefinitiva(erro),
      aoEditar: (origem) => {
        if (origem !== SEMENTE) this.conteudoVelho = true;
      },
      aoMudarEstado: (estado) => {
        opcoes.aoMudarEstado?.(estado);
        if (estado === "salvo" && this.conteudoVelho) this.agendarConteudo();
      },
    });
    this.awareness = this.sincronia.awareness;
  }

  /**
   * Abre a página, insistindo enquanto falhar. Verdadeiro quando o texto
   * está no documento; falso se ela foi fechada antes.
   */
  abrir(): Promise<boolean> {
    this.connect();
    return this.abertura!;
  }

  connect(): void {
    if (this.canal || this.destruido) return;
    if (!this.abertura) {
      this.soltar = abrirPagina(this.opcoes.paginaId);
      window.addEventListener("online", this.aoVoltarRede);
    }

    // Banco primeiro: é a fonte. O canal só adianta.
    this.abertura ??= this.sincronia.iniciar().then(() => {
      this.isSynced = this.sincronia.pronto;
      return this.isSynced;
    });

    const canal = this.supabase.channel(`pagina:${this.opcoes.paginaId}`, {
      config: { private: true, broadcast: { self: false } },
    });
    for (const evento of ["update", "awareness"] as const) {
      canal.on("broadcast", { event: evento }, ({ payload }) => {
        const d = (payload as { d?: unknown })?.d;
        if (typeof d === "string") this.sincronia.receber(evento, deBase64(d));
      });
    }
    canal.subscribe(async (status) => {
      if (this.canal !== canal) return;
      if (status === "SUBSCRIBED") {
        this.isConnected = true;
        // O que passou entre ler o banco e o canal abrir, e o que caiu
        // enquanto estava desconectado.
        await this.abertura?.catch(() => {});
        await this.sincronia.reconectar().catch(() => {});
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        this.isConnected = false;
      }
    });
    this.canal = canal;

    this.conferencia ??= setInterval(() => {
      void this.sincronia.reconectar().catch(() => {});
    }, CONFERENCIA_MS);
  }

  disconnect(): void {
    if (this.conferencia) clearInterval(this.conferencia);
    this.conferencia = null;
    const canal = this.canal;
    this.canal = null;
    this.isConnected = false;
    if (canal) void this.supabase.removeChannel(canal);
  }

  destroy(): void {
    if (this.destruido) return;
    this.destruido = true;
    window.removeEventListener("online", this.aoVoltarRede);
    if (this.pausa) clearTimeout(this.pausa);

    // Lido agora: depois o editor já não existe.
    const conteudo = this.conteudoVelho ? this.opcoes.conteudo?.() : undefined;
    // Antes de desligar o canal, que é por onde os outros sabem que saiu.
    void this.sincronia
      .destruir()
      .then(() => this.gravarConteudo(conteudo))
      .finally(this.soltar);
    this.disconnect();
  }

  private aoVoltarRede = () => {
    this.sincronia.tentarAgora();
    void this.sincronia.reconectar().catch(() => {});
  };

  /** Lê até vir uma página vazia: menos que o pedido não quer dizer o fim. */
  private async lerPedacos(depoisDe: number): Promise<Pedaco[]> {
    const pedacos: Pedaco[] = [];
    for (let ultimo = depoisDe; ; ) {
      const { data, error } = await this.supabase
        .from("project_page_updates")
        .select("id, update")
        .eq("page_id", this.opcoes.paginaId)
        .gt("id", ultimo)
        .order("id")
        .limit(POR_LEITURA);
      if (error) throw error;
      if (data.length === 0) return pedacos;
      for (const p of data) pedacos.push({ id: p.id, update: deBytea(p.update) });
      ultimo = data[data.length - 1].id;
    }
  }

  /**
   * A sessão ainda é de quem abriu? Não decide permissão — isso é da RLS —,
   * só impede que o texto de um suba em nome de outro.
   */
  private async conferirSessao(): Promise<void> {
    const { data, error } = await this.supabase.auth.getSession();
    const agora = data.session?.user.id;
    if (!agora && falhouPorRede(error)) throw error;
    if (!agora || (this.dono && agora !== this.dono)) {
      throw new OutraPessoa("A sessão não é mais de quem abriu a página.");
    }
    this.dono = agora;
  }

  /** "Editado às 14:05 por Renato": o texto legível vai ao banco numa pausa. */
  private agendarConteudo() {
    if (this.pausa) clearTimeout(this.pausa);
    if (this.destruido) return;
    this.pausa = setTimeout(() => {
      this.pausa = null;
      void this.gravarConteudo(this.opcoes.conteudo?.());
    }, PAUSA_CONTEUDO_MS);
  }

  private async gravarConteudo(conteudo: unknown): Promise<void> {
    if (conteudo === undefined) return;
    this.conteudoVelho = false;
    try {
      await this.conferirSessao();
      const { error } = await this.supabase
        .from("project_pages")
        .update({
          content: conteudo as never,
          updated_at: new Date().toISOString(),
          updated_by: this.dono,
        })
        .eq("id", this.opcoes.paginaId);
      if (error) throw error;
    } catch (erro) {
      // O texto está salvo nos pedaços; isto é só a cópia legível. Continua
      // velha, e a próxima pausa de edição tenta de novo.
      this.conteudoVelho = true;
      console.warn("Observações: o conteúdo legível não foi gravado", erro);
    }
  }
}
