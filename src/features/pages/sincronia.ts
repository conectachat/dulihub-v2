import * as Y from "yjs";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";

/**
 * Sincronização de uma página editada por várias pessoas ao mesmo tempo.
 *
 * Sem servidor próprio: o **banco** guarda cada pedaço de edição e é a fonte
 * da verdade; o **canal** em tempo real só adianta a entrega. Quem chega
 * atrasado, cai ou perde mensagem relê do banco. O Yjs garante que aplicar os
 * mesmos pedaços em qualquer ordem, até repetidos, dá o mesmo texto.
 *
 * Não conhece Supabase nem o editor: recebe um `Transporte`. Assim os casos
 * difíceis — fora de ordem, repetido, gravação recusada — são testados em
 * `sincronia.test.ts` sem rede.
 */

export type Pedaco = { id: number; update: Uint8Array };

/**
 * Onde o que foi digitado fica **antes** de o banco confirmar.
 *
 * Existe porque a durabilidade dependia de um array em memória: fechar a aba
 * com a gravação recusada perdia o texto, e a tela dizia só "tentando de
 * novo" — a pessoa via o problema acontecer e perdia mesmo assim.
 *
 * É opcional: quem monta a sincronia fora do navegador não tem onde guardar,
 * e isso não pode impedir a edição.
 */
export interface Deposito {
  /** Guarda um update e devolve a chave para apagá-lo depois. */
  guardar(update: Uint8Array): Promise<string>;
  pendentes(): Promise<{ chave: string; update: Uint8Array }[]>;
  limpar(chaves: string[]): Promise<void>;
}

/** Um update esperando o banco. A chave é vazia quando não deu para guardar. */
type Pendente = { update: Uint8Array; chave: Promise<string> };

export type Estado = "carregando" | "falhou-ao-abrir" | "salvando" | "salvo" | "erro" | "recusado";

export interface Transporte {
  carregar(): Promise<{ snapshot: Uint8Array | null; versao: number; pedacos: Pedaco[] }>;
  buscarDepois(id: number): Promise<Pedaco[]>;
  /** O snapshot e a versão dele, lidos juntos; nulo se a versão é a mesma. */
  snapshotSeMudou(versao: number): Promise<{ snapshot: Uint8Array | null; versao: number } | null>;
  /**
   * Troca os pedaços `ids` pelo snapshot, se a versão ainda for `versao`.
   * Devolve a nova; nulo se alguém compactou antes.
   */
  compactar(snapshot: Uint8Array, ids: number[], versao: number): Promise<number | null>;
  /** Grava um pedaço e devolve o id que o banco deu. */
  gravar(update: Uint8Array): Promise<number>;
  transmitir(evento: "update" | "awareness", dados: Uint8Array): void;
}

/**
 * Quantos dos últimos pedaços cada conferência relê. O id sai na hora do insert
 * e a linha só aparece no commit: um de id menor pode surgir depois de um maior.
 */
const RELIDOS = 20;
/** O máximo entre duas tentativas de gravar, em ms. */
const MAIOR_ESPERA = 30_000;

/** Origem das mudanças que vieram de fora — essas não se regravam nem se retransmitem. */
const REMOTO = Symbol("remoto");

function legivel(update: Uint8Array): boolean {
  try {
    Y.decodeUpdate(update);
    return true;
  } catch {
    return false;
  }
}

export class Sincronia {
  readonly awareness: Awareness;
  pronto = false;

  /** Os ids dos últimos pedaços lidos do banco, em ordem. */
  private lidos: number[] = [];
  /** Tentativas de gravar que falharam em seguida. */
  private falhas = 0;
  /** O banco não vai aceitar: não se insiste a cada tecla. */
  private recusada = false;
  /** A versão do snapshot que já está no documento. */
  private versao = 0;
  private pendentes: Pendente[] = [];
  /** A rodada de gravação em andamento; nunca rejeita. */
  private rodada: Promise<void> | null = null;
  private retentativa: ReturnType<typeof setTimeout> | null = null;
  private destruida = false;
  private despedida: Promise<void> | null = null;
  /** Encerra a espera entre duas tentativas de abrir. */
  private acordar: () => void = () => {};
  private readonly limiteCompactacao: number;
  private readonly espera: number;
  private readonly esperaAbertura: (tentativa: number) => number;
  private readonly prazoDeposito: number;
  private readonly avisar: (e: Estado) => void;
  private readonly desistir: (erro: unknown) => boolean;
  private readonly aoEditar: (origem?: unknown) => void;
  /** Presença criada aqui é destruída aqui; a de fora, quem criou destrói. */
  private readonly presencaPropria: boolean;
  private readonly deposito: Deposito | null;

  constructor(
    private readonly doc: Y.Doc,
    private readonly transporte: Transporte,
    opcoes: {
      /** Acima de quantos pedaços a abertura os troca por um snapshot. */
      limiteCompactacao?: number;
      /** Espera antes de tentar gravar de novo, em ms. */
      esperaRetentativa?: number;
      /** Espera antes de tentar abrir de novo, por tentativa, em ms. */
      esperaAbertura?: (tentativa: number) => number;
      /** Quanto a abertura espera pelo depósito, em ms. */
      prazoDeposito?: number;
      aoMudarEstado?: (e: Estado) => void;
      /** Presença já criada por quem monta o editor (o Plate cria a dele). */
      awareness?: Awareness;
      /** Onde guardar o pendente enquanto o banco não confirma. */
      deposito?: Deposito;
      /** Recusa que não adianta repetir. */
      desistir?: (erro: unknown) => boolean;
      /** Entrou no documento algo daqui, que ainda vai subir. */
      aoEditar?: (origem?: unknown) => void;
    } = {},
  ) {
    this.presencaPropria = !opcoes.awareness;
    this.awareness = opcoes.awareness ?? new Awareness(doc);
    this.limiteCompactacao = opcoes.limiteCompactacao ?? 50;
    this.espera = opcoes.esperaRetentativa ?? 3_000;
    this.esperaAbertura =
      opcoes.esperaAbertura ?? ((tentativa) => Math.min(3_000 * 2 ** tentativa, 30_000));
    this.prazoDeposito = opcoes.prazoDeposito ?? 2_000;
    this.avisar = (e) => {
      if (!this.destruida) opcoes.aoMudarEstado?.(e);
    };
    this.desistir = opcoes.desistir ?? (() => false);
    this.aoEditar = opcoes.aoEditar ?? (() => {});
    this.deposito = opcoes.deposito ?? null;
  }

  /**
   * Abre a página, repetindo até conseguir. Termina sem `pronto` só se for
   * destruída no caminho.
   */
  async iniciar(): Promise<void> {
    this.avisar("carregando");

    // Antes da carga: o que entrar no documento enquanto ela não termina
    // também precisa subir. Perder o começo tornaria ilegível, para os
    // outros, tudo o que esta pessoa escrevesse depois.
    this.doc.on("update", this.aoAtualizar);
    // Destruir apaga a presença, e sem ela os campos não se gravam mais.
    if (this.awareness.getLocalState() === null) this.awareness.setLocalState({});
    this.awareness.on("update", this.aoMudarPresenca);

    const carga = await this.carregarAteConseguir();
    if (!carga || this.destruida) return;
    this.aplicarSnapshot(carga);
    this.aplicarDoBanco(carga.pedacos);

    // O que ficou no aparelho da última vez. É o que faz o texto **voltar**
    // depois de um fechamento feio.
    await this.recuperarDoDeposito();
    if (this.destruida) return;

    this.pronto = true;
    if (this.pendentes.length > 0) void this.gravarPendentes();
    else this.avisar("salvo");

    if (carga.pedacos.length > this.limiteCompactacao) void this.compactar(carga.pedacos);

    // Anuncia a presença: quem já está na página responde com a dela.
    this.transmitirPresenca([this.doc.clientID]);
  }

  /** A rede voltou: não espera o relógio da próxima tentativa. */
  tentarAgora(): void {
    this.acordar();
    if (this.pronto) void this.gravarPendentes();
  }

  /** Mensagem vinda do canal. */
  receber(evento: "update" | "awareness", dados: Uint8Array): void {
    if (!this.pronto) return;
    if (evento === "update") {
      Y.applyUpdate(this.doc, dados, REMOTO);
      return;
    }
    const conhecidos = new Set(this.awareness.getStates().keys());
    applyAwarenessUpdate(this.awareness, dados, REMOTO);
    // Alguém novo chegou: manda a própria presença para ele enxergar quem já
    // estava.
    const novos = [...this.awareness.getStates().keys()].some(
      (id) => !conhecidos.has(id),
    );
    if (novos) this.transmitirPresenca([this.doc.clientID]);
  }

  /** Depois de cair: relê do banco o que pode ter passado pelo canal sem chegar. */
  async reconectar(): Promise<void> {
    if (!this.pronto || this.destruida) return;
    void this.gravarPendentes();
    this.aplicarDoBanco(await this.transporte.buscarDepois(this.relerDesde()));
    // Depois dos pedaços: o que foi compactado entre as duas leituras já está
    // no snapshot. Ao contrário, sumiria das duas.
    const novo = await this.transporte.snapshotSeMudou(this.versao);
    if (novo && !this.destruida) this.aplicarSnapshot(novo);
    if (!this.destruida) this.transmitirPresenca([this.doc.clientID]);
  }

  /**
   * Desliga os ouvintes na hora e termina de gravar por trás. A promessa
   * resolve quando esta página não vai mais mandar nada: daí em diante o que
   * sobrou no depósito é do sincronizador geral.
   */
  destruir(): Promise<void> {
    if (this.despedida) return this.despedida;

    this.doc.off("update", this.aoAtualizar);
    // Avisa os outros que saiu, antes de desligar a presença.
    removeAwarenessStates(this.awareness, [this.doc.clientID], "saiu");
    this.awareness.off("update", this.aoMudarPresenca);
    if (this.presencaPropria) this.awareness.destroy();

    this.destruida = true;
    this.pronto = false;
    if (this.retentativa) clearTimeout(this.retentativa);
    this.acordar();
    this.despedida = this.despedir();
    return this.despedida;
  }

  // ------------------------------------------------------------------------

  private async carregarAteConseguir() {
    for (let tentativa = 0; !this.destruida; tentativa++) {
      try {
        return await this.transporte.carregar();
      } catch {
        if (this.destruida) return null;
        this.avisar("falhou-ao-abrir");
        await new Promise<void>((resolve) => {
          const relogio = setTimeout(resolve, this.esperaAbertura(tentativa));
          this.acordar = () => {
            clearTimeout(relogio);
            resolve();
          };
        });
      }
    }
    return null;
  }

  private aplicarSnapshot(s: { snapshot: Uint8Array | null; versao: number }) {
    if (s.snapshot) Y.applyUpdate(this.doc, s.snapshot, REMOTO);
    this.versao = s.versao;
  }

  /** Só apaga o que está no snapshot: os pedaços que esta página leu. */
  private async compactar(lidos: Pedaco[]): Promise<void> {
    try {
      const nova = await this.transporte.compactar(
        Y.encodeStateAsUpdate(this.doc),
        lidos.map((p) => p.id),
        this.versao,
      );
      if (nova !== null) this.versao = nova;
    } catch {
      // Só economia de leitura: os pedaços continuam lá, e a próxima
      // abertura tenta de novo.
    }
  }

  private relerDesde(): number {
    return this.lidos.length > RELIDOS ? this.lidos[0] : 0;
  }

  private aplicarDoBanco(pedacos: Pedaco[]) {
    const novos = pedacos.filter((p) => !this.lidos.includes(p.id));
    if (novos.length === 0) return;
    Y.applyUpdate(this.doc, Y.mergeUpdates(novos.map((p) => p.update)), REMOTO);
    this.lidos = [...this.lidos, ...novos.map((p) => p.id)]
      .sort((a, b) => a - b)
      .slice(-RELIDOS - 1);
  }

  private aoAtualizar = (update: Uint8Array, origem: unknown) => {
    if (origem === REMOTO) return;
    this.aoEditar(origem);
    this.transporte.transmitir("update", update);

    // Vai para o aparelho na hora, e não no fechamento da aba: `pagehide` não
    // espera promessa, e o que se perde ali é exatamente o que importa.
    const chave = this.deposito?.guardar(update).catch(() => "") ?? Promise.resolve("");
    this.pendentes.push({ update, chave });

    if (this.pronto && !this.recusada) void this.gravarPendentes();
  };

  /**
   * Recoloca na fila o que o aparelho guardou e o banco nunca recebeu.
   *
   * Com prazo: IndexedDB bloqueado por outra aba pode não responder nunca, e
   * a página não pode ficar presa nele. Respondendo depois, o texto entra
   * como chegaria o de outra pessoa.
   */
  private async recuperarDoDeposito(): Promise<void> {
    if (!this.deposito) return;

    const leitura = this.deposito.pendentes().catch(() => []);
    const noPrazo = await ate(leitura, this.prazoDeposito);
    if (noPrazo) {
      this.recolocar(noPrazo);
      return;
    }
    void leitura.then((guardados) => {
      if (this.destruida) return;
      this.recolocar(guardados);
      void this.gravarPendentes();
    });
  }

  private recolocar(guardados: { chave: string; update: Uint8Array }[]) {
    if (guardados.length === 0 || this.destruida) return;
    // Um pedaço ilegível no aparelho não pode impedir a página de abrir.
    guardados = guardados.filter((g) => legivel(g.update));
    if (guardados.length === 0) return;
    // Origem remota: aplicar no documento não pode reenfileirar o mesmo
    // update — quem cuida de subi-lo é a fila, logo abaixo.
    Y.applyUpdate(this.doc, Y.mergeUpdates(guardados.map((g) => g.update)), REMOTO);
    this.aoEditar();
    for (const g of guardados) {
      this.pendentes.push({ update: g.update, chave: Promise.resolve(g.chave) });
    }
  }

  private aoMudarPresenca = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origem: unknown,
  ) => {
    if (origem === REMOTO) return;
    this.transmitirPresenca([...added, ...updated, ...removed]);
  };

  private transmitirPresenca(clientes: number[]) {
    this.transporte.transmitir("awareness", encodeAwarenessUpdate(this.awareness, clientes));
  }

  /**
   * Grava o que está pendente, um lote por vez. Recusado, o lote continua na
   * fila e tenta de novo — o texto nunca sai da memória antes de o banco
   * confirmar.
   */
  gravarPendentes(): Promise<void> {
    if (this.rodada) return this.rodada;
    if (this.destruida || this.pendentes.length === 0) return Promise.resolve();

    this.rodada = this.rodar().finally(() => {
      this.rodada = null;
    });
    return this.rodada;
  }

  private async rodar(): Promise<void> {
    if (this.retentativa) clearTimeout(this.retentativa);
    // Recusada, só se confere de vez em quando: o aviso não fica piscando.
    if (!this.recusada) this.avisar("salvando");
    try {
      while (this.pendentes.length > 0 && !this.destruida) await this.gravarLote();
      this.falhas = 0;
      this.recusada = false;
      this.avisar("salvo");
    } catch (erro) {
      const recusada = this.desistir(erro);
      // Uma vez por motivo: a recusa pode vir depois de uma queda de rede.
      if (this.falhas === 0 || (recusada && !this.recusada)) {
        console.warn("Observações: a gravação falhou", erro);
      }
      this.recusada = recusada;
      this.avisar(this.recusada ? "recusado" : "erro");
      // Recusada, quem tenta de novo é a conferência com o banco: o acesso
      // pode voltar.
      if (!this.destruida && !this.recusada) {
        const espera = Math.min(this.espera * 2 ** this.falhas, MAIOR_ESPERA);
        this.retentativa = setTimeout(() => void this.gravarPendentes(), espera);
      }
      this.falhas++;
    }
  }

  private async gravarLote(): Promise<void> {
    // O lote **não** sai da fila antes da resposta. Sair antes era uma janela
    // em que o texto não estava mais na fila nem tinha chegado ao banco:
    // morrer ali perdia o lote sem deixar rastro.
    const lote = [...this.pendentes];
    await this.transporte.gravar(Y.mergeUpdates(lote.map((p) => p.update)));
    this.pendentes = this.pendentes.filter((p) => !lote.includes(p));

    // Fora da fila: esperar a chave aqui pararia a gravação enquanto o
    // aparelho não respondesse.
    for (const { chave } of lote) {
      void chave.then((c) => (c ? this.deposito?.limpar([c]) : undefined)).catch(() => {});
    }
  }

  /**
   * O fim da página fechada: termina o que estava em voo e tenta o resto uma
   * vez. O que está no aparelho fica para o sincronizador geral; só insiste
   * daqui quem não teve onde guardar.
   */
  private async despedir(): Promise<void> {
    await this.rodada;
    while (this.pendentes.length > 0) {
      try {
        await this.gravarLote();
      } catch (erro) {
        if (this.desistir(erro) || (await this.tudoNoDeposito())) return;
        await new Promise((r) => setTimeout(r, this.espera));
      }
    }
  }

  private async tudoNoDeposito(): Promise<boolean> {
    const chaves = await ate(
      Promise.all(this.pendentes.map((p) => p.chave)),
      this.prazoDeposito,
    );
    return chaves?.every(Boolean) ?? false;
  }
}

/** O resultado, ou nulo se não chegar no prazo. */
function ate<T>(promessa: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promessa,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}
