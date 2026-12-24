import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BancoLocal } from "@/lib/local/banco";
import { armazemDaFila, BancoDaFila } from "@/lib/local/banco-da-fila";
import { drenar, type ItemDaFila, type TransporteDaFila } from "@/lib/local/fila";
import { esquecerUsuarioLocal } from "@/lib/local/usuario";

/**
 * Criar cobrança no aparelho.
 *
 * O que mais importa aqui é a cobrança e as parcelas subirem **como um item
 * só**: se o cabeçalho for recusado, as parcelas não podem subir sozinhas —
 * ficariam penduradas numa cobrança que nunca existiu, e a fila as contaria
 * como aplicadas.
 */

const USUARIO = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const ERICK = "44444444-4444-4444-8444-444444444444";
const OUTRA_ORG = "33333333-3333-4333-8333-333333333333";
const P1 = "88888888-8888-4888-8888-888888888881";
const P2 = "88888888-8888-4888-8888-888888888882";
const P3 = "88888888-8888-4888-8888-888888888883";
const COBRANCA = "99999999-9999-4999-8999-999999999999";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: USUARIO } } } }) },
  }),
}));

vi.mock("@/lib/local/sincronizador", async (original) => ({
  ...(await original<typeof import("@/lib/local/sincronizador")>()),
  sincronizarAgora: vi.fn(),
}));

const { filaDoUsuario } = await import("@/lib/local/sincronizador");
const { MARCA_DA_SINCRONIA } = await import("@/lib/local/sessao");
const {
  criarCobranca,
  darBaixa,
  desfazerBaixa,
  editarParcelas,
  excluirCobranca,
  mudarVencimento,
} = await import("./escritas-locais");
const { cobrancasDoContato, parcelasDoAparelho } = await import("./consultas-locais");

let banco: BancoLocal;
let fila: BancoDaFila;

function formulario(campos: Record<string, string>) {
  const dados = new FormData();
  for (const [k, v] of Object.entries(campos)) dados.set(k, v);
  return dados;
}

/** O plano como a tela manda: o texto de `paraEnvio`. */
function plano(...parcelas: [string, number, string, string?][]) {
  return JSON.stringify(
    parcelas.map(([id, amount, due_on, method = "pix"]) => ({
      id,
      amount,
      due_on,
      method,
      organization_id: ORG,
    })),
  );
}

const base = {
  person_id: ERICK,
  title: "EB-1A — honorários",
  amount: "31.000,00",
  currency: "USD",
  parcelas: plano([P1, 16000, "2026-11-26"], [P2, 15000, "2026-12-10", "cartao"]),
};

/** O item de um passo só, e o passo, que tem de ser rpc. */
async function unicoRpc() {
  const itens = await fila.fila.toArray();
  expect(itens).toHaveLength(1);
  const [item] = itens;
  expect(item.passos).toHaveLength(1);
  const passo = item.passos[0];
  if (passo.tipo !== "rpc") throw new Error("O passo devia ser rpc.");
  return { item, passo };
}

beforeEach(async () => {
  esquecerUsuarioLocal();
  banco = new BancoLocal(USUARIO);
  await banco.open();
  fila = new BancoDaFila(USUARIO);
  await fila.open();

  await banco.tabela("organizations").put({
    id: ORG,
    name: "Duli",
    slug: "duli",
    type: "root",
    updated_at: "2026-10-01T10:00:00Z",
  });
  await banco.tabela("organization_members").put({
    id: "m1",
    user_id: USUARIO,
    organization_id: ORG,
    role: "admin",
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2026-10-01T10:00:00Z",
  });
  // O Erick é de outra organização (cliente de parceiro): a cobrança nasce
  // com a dele, não com a de quem clicou.
  await banco.tabela("people").put({
    id: ERICK,
    organization_id: OUTRA_ORG,
    full_name: "Erick",
    updated_at: "2026-10-01T10:00:00Z",
  });
  await banco.marcas.put({ tabela: MARCA_DA_SINCRONIA, valor: new Date().toISOString() });
});

afterEach(async () => {
  banco.close();
  fila.close();
  await BancoLocal.delete(`dulihub-${USUARIO}`);
  await BancoDaFila.delete(`dulihub-fila-${USUARIO}`);
});

describe("criarCobranca", () => {
  it("sobe como um passo só, a criar_cobranca, com a organização da pessoa", async () => {
    // A organização de quem clicou é a ORG; a do Erick, no espelho, é outra.
    const estado = await criarCobranca({ error: null }, formulario(base));

    expect(estado.error).toBeNull();
    const { item, passo } = await unicoRpc();
    expect(passo.nome).toBe("criar_cobranca");
    const cobranca = passo.args.p_cobranca as Record<string, unknown>;
    expect(item.alvo).toBe(cobranca.id);
    expect(item.depende).toEqual([]);
    expect(cobranca).toMatchObject({
      organization_id: OUTRA_ORG,
      person_id: ERICK,
      title: "EB-1A — honorários",
      amount: 31000,
      currency: "USD",
    });
    expect(passo.args.p_parcelas).toEqual([
      { id: P1, amount: 16000, due_on: "2026-11-26", method: "pix", organization_id: OUTRA_ORG },
      { id: P2, amount: 15000, due_on: "2026-12-10", method: "cartao", organization_id: OUTRA_ORG },
    ]);
  });

  it("o valor em português não vira cem vezes ele mesmo", async () => {
    const estado = await criarCobranca(
      { error: null },
      formulario({ ...base, amount: "2.000,00", parcelas: plano([P1, 2000, "2026-11-26"]) }),
    );

    expect(estado.error).toBeNull();
    const { passo } = await unicoRpc();
    expect((passo.args.p_cobranca as { amount: number }).amount).toBe(2000);
  });

  it("soma aberta é recusada com a frase do banco, e nada entra na fila", async () => {
    const estado = await criarCobranca({ error: null }, formulario({ ...base, amount: "30.500,00" }));

    expect(estado.error).toBe("A soma das parcelas precisa fechar com o total.");
    expect(await fila.fila.count()).toBe(0);
  });

  it("valor com três decimais é recusado como decimal, não lido como milhar", async () => {
    const estado = await criarCobranca(
      { error: null },
      formulario({
        ...base,
        amount: "1.000,00",
        parcelas: plano([P1, 333.335, "2026-11-26"], [P2, 666.665, "2026-12-26"]),
      }),
    );

    expect(estado.error).toBe("Valor com mais de dois decimais.");
    expect(await fila.fila.count()).toBe(0);
  });

  // O que o `numeric(14,2)` recusaria não entra na fila (REC-13).
  it.each([
    [
      "três casas",
      { amount: "10.000,005", parcelas: plano([P1, 10000, "2026-11-26"]) },
      "Valor com mais de dois decimais.",
    ],
    [
      "acima do teto",
      { amount: "1.000.000.000.000,00", parcelas: plano([P1, 1_000_000_000_000, "2026-11-26"]) },
      "Valor alto demais. Confira.",
    ],
    [
      "milhar malformado",
      { amount: "3000,500", parcelas: plano([P1, 3000500, "2026-11-26"]) },
      "Confira o valor: 3000,500.",
    ],
    ["valor de tabela sem número", { list_amount: "abc" }, "Confira o valor de tabela."],
    ["valor de tabela com três casas", { list_amount: "40.000,999" }, "Confira o valor de tabela."],
    [
      "nome comprido",
      { title: "a".repeat(121) },
      "O nome da cobrança é longo demais. Use até 120 caracteres.",
    ],
  ])("%s: recusado, e nada entra na fila", async (_caso, campos, frase) => {
    const estado = await criarCobranca({ error: null }, formulario({ ...base, ...campos }));

    expect(estado.error).toBe(frase);
    expect(await fila.fila.count()).toBe(0);
  });

  it("valor de tabela vazio continua aceito, como nulo", async () => {
    const estado = await criarCobranca({ error: null }, formulario({ ...base, list_amount: "" }));

    expect(estado.error).toBeNull();
    const { passo } = await unicoRpc();
    expect((passo.args.p_cobranca as { list_amount: number | null }).list_amount).toBeNull();
  });

  it("pessoa que o aparelho não tem é recusada", async () => {
    await banco.tabela("people").clear();

    const estado = await criarCobranca({ error: null }, formulario(base));

    expect(estado.error).toBe("Cliente não encontrado neste aparelho.");
    expect(await fila.fila.count()).toBe(0);
  });

  it("valor de tabela menor que o cobrado é recusado", async () => {
    const estado = await criarCobranca(
      { error: null },
      formulario({ ...base, list_amount: "1.000,00" }),
    );

    expect(estado.error).toMatch(/tabela/i);
    expect(await fila.fila.count()).toBe(0);
  });

  it("sem valor, não enfileira nada", async () => {
    const estado = await criarCobranca({ error: null }, formulario({ ...base, amount: "" }));

    expect(estado.error).toBeTruthy();
    expect(await fila.fila.count()).toBe(0);
  });

  it("aparelho parado há mais de sete dias não grava cobrança", async () => {
    const oito = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    await banco.marcas.put({ tabela: MARCA_DA_SINCRONIA, valor: oito });

    const estado = await criarCobranca({ error: null }, formulario(base));

    expect(estado.error).toMatch(/sem sincronizar/i);
    expect(await fila.fila.count()).toBe(0);
  });
});

/** As duas partes como a janela manda: campos repetidos, na ordem da tela. */
function duasPartes(extra: Record<string, string[]> = {}) {
  const campos: Record<string, string[]> = {
    person_id: [ERICK],
    title: ["EB-1A — honorários"],
    amount: ["3.000,00", "10.000,00"],
    list_amount: ["", ""],
    currency: ["USD", "BRL"],
    parcelas: [
      plano([P1, 3000, "2026-12-28", "cripto"]),
      plano([P2, 5000, "2026-12-28"], [P3, 5000, "2027-01-28"]),
    ],
    ...extra,
  };
  const dados = new FormData();
  for (const [k, valores] of Object.entries(campos)) {
    for (const v of valores) dados.append(k, v);
  }
  return dados;
}

/** Os dois itens da fila, o da parte em dólar primeiro. */
async function doisRpcs() {
  const itens = await fila.fila.toArray();
  expect(itens).toHaveLength(2);
  const lidos = itens.map((item) => {
    expect(item.passos).toHaveLength(1);
    const passo = item.passos[0];
    if (passo.tipo !== "rpc") throw new Error("O passo devia ser rpc.");
    return {
      item,
      nome: passo.nome,
      cobranca: passo.args.p_cobranca as Record<string, unknown>,
      parcelas: passo.args.p_parcelas as Record<string, unknown>[],
    };
  });
  const peso = (l: (typeof lidos)[number]) => (l.cobranca.currency === "USD" ? 0 : 1);
  return lidos.sort((a, b) => peso(a) - peso(b));
}

describe("criarCobranca em duas moedas (REC-13)", () => {
  it("duas partes viram duas cobranças, cada uma no seu item", async () => {
    const estado = await criarCobranca({ error: null }, duasPartes());

    expect(estado.error).toBeNull();
    const lidos = await doisRpcs();
    for (const { item, nome, cobranca } of lidos) {
      expect(nome).toBe("criar_cobranca");
      expect(item.alvo).toBe(cobranca.id);
      expect(item.depende).toEqual([]);
      expect(item.rotulo).toBe(`Criar a cobrança ${cobranca.title}`);
      expect(cobranca.organization_id).toBe(OUTRA_ORG);
    }
    expect(lidos.map((l) => [l.cobranca.title, l.cobranca.currency, l.cobranca.amount])).toEqual([
      ["EB-1A — honorários (US$)", "USD", 3000],
      ["EB-1A — honorários (R$)", "BRL", 10000],
    ]);
    expect(lidos.map((l) => l.parcelas.map((p) => p.amount))).toEqual([[3000], [5000, 5000]]);
  });

  it.each([
    ["1ª", ["2.000,00", ""], "Parte 1: O valor de tabela não pode ser menor que o valor cobrado"],
    ["2ª", ["", "9.000,00"], "Parte 2: O valor de tabela não pode ser menor que o valor cobrado"],
  ])("erro na %s parte diz qual é, e nada entra na fila", async (_nome, list_amount, frase) => {
    const estado = await criarCobranca({ error: null }, duasPartes({ list_amount }));

    expect(estado.error).toBe(frase);
    expect(await fila.fila.count()).toBe(0);
  });

  it.each<[string, Record<string, string[]>, string]>([
    ["amount", { amount: ["3.000,00", "10.000,005"] }, "Parte 2: Valor com mais de dois decimais."],
    [
      "parcelas",
      {
        parcelas: [
          plano([P1, 2000, "2026-12-28"]),
          plano([P2, 5000, "2026-12-28"], [P3, 5000, "2027-01-28"]),
        ],
      },
      "Parte 1: A soma das parcelas precisa fechar com o total.",
    ],
  ])("erro de %s também diz de qual parte é", async (_campo, extra, frase) => {
    const estado = await criarCobranca({ error: null }, duasPartes(extra));

    expect(estado.error).toBe(frase);
    expect(await fila.fila.count()).toBe(0);
  });

  it("o aparelho falha ao guardar a segunda: nenhuma das duas fica na fila", async () => {
    const recusar = (_id: unknown, item: ItemDaFila) => {
      if (item.rotulo.endsWith("(R$)")) throw new Error("disco cheio");
    };
    const { fila: tabela } = filaDoUsuario(USUARIO);
    tabela.hook("creating", recusar);
    try {
      const estado = await criarCobranca({ error: null }, duasPartes());

      expect(estado.ok).toBeFalsy();
      expect(estado.error).toMatch(/^Não foi possível guardar a alteração neste aparelho\./);
      expect(await fila.fila.count()).toBe(0);
    } finally {
      tabela.hook("creating").unsubscribe(recusar);
    }
  });

  it.each([
    ["duas na mesma moeda", { currency: ["BRL", "BRL"] }, "Cada parte precisa de uma moeda diferente."],
    ["três planos", { parcelas: ["[]", "[]", "[]"] }, "A cobrança veio num formato inválido."],
    ["um valor para dois planos", { amount: ["3.000,00"] }, "A cobrança veio num formato inválido."],
    ["dois valores para um plano", { parcelas: ["[]"] }, "A cobrança veio num formato inválido."],
    ["uma moeda para duas partes", { currency: ["USD"] }, "A cobrança veio num formato inválido."],
  ])("%s: recusa e fila vazia", async (_nome, extra, frase) => {
    const estado = await criarCobranca({ error: null }, duasPartes(extra));

    expect(estado.error).toBe(frase);
    expect(await fila.fila.count()).toBe(0);
  });

  it.each([
    ["x".repeat(115), "O nome da cobrança é longo demais. Use até 114 caracteres."],
    ["   ", "Informe o que está sendo cobrado"],
  ])("nome que não serve (%#): sem \"Parte\", fila vazia", async (title, frase) => {
    const estado = await criarCobranca({ error: null }, duasPartes({ title: [title] }));

    expect(estado.error).toBe(frase);
    expect(await fila.fila.count()).toBe(0);
  });

  it("nome de 114 caracteres passa, com o sufixo nas duas", async () => {
    const title = "x".repeat(114);

    const estado = await criarCobranca({ error: null }, duasPartes({ title: [title] }));

    expect(estado.error).toBeNull();
    expect((await doisRpcs()).map((l) => l.cobranca.title)).toEqual([`${title} (US$)`, `${title} (R$)`]);
  });

  it("a baixa numa parcela da 2ª cobrança depende dela, não da 1ª", async () => {
    await criarCobranca({ error: null }, duasPartes());
    const [dolar, real] = await doisRpcs();

    await darBaixa(
      { error: null },
      formulario({
        id: P2,
        receivable_id: String(real.cobranca.id),
        paid_on: "2026-12-28",
        moeda: "BRL",
      }),
    );

    const baixa = (await fila.fila.toArray()).find((i) => i.alvo === P2)!;
    expect(baixa.depende).toContain(real.cobranca.id);
    expect(baixa.depende).not.toContain(dolar.cobranca.id);
  });

  it("as duas aparecem na hora, pendentes e com as parcelas", async () => {
    await criarCobranca({ error: null }, duasPartes());

    const lidas = await cobrancasDoContato(banco, fila, ERICK, "2026-12-24");

    expect(lidas.map((c) => [c.title, c.pendente, c.parcelas.length])).toEqual([
      ["EB-1A — honorários (R$)", true, 2],
      ["EB-1A — honorários (US$)", true, 1],
    ]);
  });
});

describe("excluirCobranca", () => {
  async function cobrancaComDuasParcelas() {
    await banco.tabela("receivables").put({
      id: "c1",
      organization_id: ORG,
      person_id: ERICK,
      title: "Antiga",
      amount: 1000,
      currency: "BRL",
      updated_at: "2026-10-01T10:00:00Z",
    });
    await banco.tabela("installments").bulkPut([
      { id: "p1", organization_id: ORG, receivable_id: "c1", number: 1, amount: 500, due_on: "2026-10-01", paid_on: null, method: "pix", updated_at: "2026-10-01T10:00:00Z" },
      { id: "p2", organization_id: ORG, receivable_id: "c1", number: 2, amount: 500, due_on: "2026-11-01", paid_on: null, method: "pix", updated_at: "2026-10-01T10:00:00Z" },
    ]);
  }

  it("manda só o delete da cobrança: as parcelas vão em cascata no servidor", async () => {
    // Desde a 0048, apagar direto uma parcela com anexo é recusado. Com um
    // delete por parcela, a recusa da segunda deixaria a cobrança pela
    // metade; com um delete só, a recusa vem inteira, como um conflito.
    await cobrancaComDuasParcelas();

    await excluirCobranca(formulario({ id: "c1", person_id: ERICK }));

    const [item] = await fila.fila.toArray();
    expect(item.passos).toEqual([{ tipo: "delete", tabela: "receivables", id: "c1" }]);
  });

  it("enquanto o delete não sobe, a cobrança e as parcelas somem da tela", async () => {
    // O Dexie não apaga as filhas sozinho: quem as esconde é a leitura, que
    // descarta parcela sem cobrança.
    await cobrancaComDuasParcelas();

    await excluirCobranca(formulario({ id: "c1", person_id: ERICK }));

    expect(await cobrancasDoContato(banco, fila, ERICK, "2026-11-18")).toEqual([]);
    expect(await parcelasDoAparelho(banco, fila)).toEqual([]);
  });
});

describe("dar baixa", () => {
  // Id de verdade: os ids da fila são gerados por `novoId()`, e o schema
  // recusa qualquer coisa que não seja um uuid.
  const PARCELA = "55555555-5555-4555-8555-555555555555";

  beforeEach(async () => {
    await banco.tabela("receivables").put({
      id: "c1",
      organization_id: ORG,
      person_id: ERICK,
      title: "EB-1A",
      amount: 1000,
      currency: "USD",
      updated_at: "2026-10-01T10:00:00Z",
    });
    await banco.tabela("installments").put({
      id: PARCELA,
      organization_id: ORG,
      receivable_id: "c1",
      number: 1,
      amount: 1000,
      due_on: "2026-10-01",
      paid_on: null,
      paid_rate: null,
      method: "pix",
      updated_at: "2026-10-01T10:00:00Z",
    });
  });

  it("grava a data e a cotação daquele dia", async () => {
    await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", paid_rate: "5,42", moeda: "USD" }),
    );

    const [item] = await fila.fila.toArray();
    expect(item.passos[0]).toMatchObject({
      tipo: "update",
      tabela: "installments",
      id: PARCELA,
      patch: { paid_on: "2026-10-03", paid_rate: 5.42 },
    });
  });

  it("cotação com três casas é lida como cotação, não como milhar", async () => {
    // "5,425" pela regra do dinheiro virava 5425, e US$ 1.000 entrava no
    // fechamento do mês como R$ 5.425.000.
    await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", paid_rate: "5,425", moeda: "USD" }),
    );

    const [item] = await fila.fila.toArray();
    expect(item.passos[0]).toMatchObject({ patch: { paid_rate: 5.425 } });
  });

  it("cotação fora do normal é recusada", async () => {
    const estado = await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", paid_rate: "5425", moeda: "USD" }),
    );

    expect(estado.error).toMatch(/fora do normal/i);
    expect(await fila.fila.count()).toBe(0);
  });

  it("em dólar sem cotação, grava a baixa só com a data", async () => {
    // O dinheiro fica em dólar (Nomad, C6 Global, Binance) e é convertido
    // depois, juntando vários: não há cotação do dia (Renato, 24/nov). A
    // parcela fica paga em US$ e fora do recebido em reais.
    const estado = await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", paid_rate: "", moeda: "USD" }),
    );

    expect(estado.error).toBeNull();
    const [item] = await fila.fila.toArray();
    expect(item.passos[0]).toMatchObject({ patch: { paid_on: "2026-10-03", paid_rate: null } });
  });

  it("cotação digitada que não é número é recusada, em vez de virar baixa sem cotação", async () => {
    // Revisão final: "R$" ou "abc" eram lidos como vazio, e a parcela saía do
    // recebido em reais sem ninguém saber.
    const estado = await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", paid_rate: "abc", moeda: "USD" }),
    );

    expect(estado.error).toBe("Cotação fora do normal — confira (ex.: 5,42)");
    expect(await fila.fila.count()).toBe(0);
  });

  it("cotação zero é recusada — o banco também recusa", async () => {
    const estado = await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", paid_rate: "0", moeda: "USD" }),
    );

    expect(estado.error).toBe("Cotação fora do normal — confira (ex.: 5,42)");
    expect(await fila.fila.count()).toBe(0);
  });

  it("em real, a cotação vai nula — o banco recusa cotação sem sentido", async () => {
    const estado = await darBaixa(
      { error: null },
      formulario({ id: PARCELA, receivable_id: "c1", paid_on: "2026-10-03", moeda: "BRL" }),
    );

    expect(estado.error).toBeNull();
    const [item] = await fila.fila.toArray();
    expect(item.passos[0]).toMatchObject({ patch: { paid_on: "2026-10-03", paid_rate: null } });
  });

  it("desfazer a baixa limpa data e cotação juntas", async () => {
    await desfazerBaixa(formulario({ id: PARCELA, receivable_id: "c1" }));

    const [item] = await fila.fila.toArray();
    expect(item.passos[0]).toMatchObject({
      patch: { paid_on: null, paid_rate: null },
    });
  });
});

describe("mudar o vencimento", () => {
  // O cliente combina pagar depois (Renato, 24/nov): a parcela não pode ficar
  // atrasada, e o histórico guarda a data de antes.
  const PARCELA = "66666666-6666-4666-8666-666666666666";

  beforeEach(async () => {
    await banco.tabela("receivables").put({
      id: "c1",
      organization_id: ORG,
      person_id: ERICK,
      title: "EB-1A",
      amount: 1000,
      currency: "USD",
      updated_at: "2026-10-01T10:00:00Z",
    });
    await banco.tabela("installments").put({
      id: PARCELA,
      organization_id: ORG,
      receivable_id: "c1",
      number: 1,
      amount: 1000,
      due_on: "2026-10-01",
      paid_on: null,
      paid_rate: null,
      method: "pix",
      updated_at: "2026-10-01T10:00:00Z",
    });
  });

  it("muda a data e escreve o histórico, no mesmo item da fila", async () => {
    const estado = await mudarVencimento({ error: null }, formulario({ id: PARCELA, due_on: "2026-10-08" }));

    expect(estado.error).toBeNull();
    const [item] = await fila.fila.toArray();
    expect(item.alvo).toBe(PARCELA);
    expect(item.rotulo).toBe("Mudar o vencimento da parcela 1 para 08/10/2026");
    expect(item.passos).toHaveLength(2);
    expect(item.passos[0]).toEqual({
      tipo: "update",
      tabela: "installments",
      id: PARCELA,
      patch: { due_on: "2026-10-08" },
    });
    expect(item.passos[1]).toMatchObject({
      tipo: "insert",
      tabela: "activities",
      linha: {
        organization_id: ORG,
        person_id: ERICK,
        type: "vencimento_alterado",
        description: "Vencimento da parcela 1 de EB-1A mudado de 01/10/2026 para 08/10/2026",
        created_by: USUARIO,
      },
    });
  });

  it("o histórico leva a hora da mudança, não a da subida", async () => {
    // Revisão final: sem a hora, o banco carimbava a da sincronia — a mudança
    // feita offline na segunda aparecia na quinta, depois das notas do meio.
    const antes = Date.now();
    await mudarVencimento({ error: null }, formulario({ id: PARCELA, due_on: "2026-10-08" }));

    const [item] = await fila.fila.toArray();
    const linha = (item.passos[1] as { linha: { occurred_at?: string } }).linha;
    expect(linha.occurred_at).toBeDefined();
    expect(Date.parse(linha.occurred_at!)).toBeGreaterThanOrEqual(antes);
  });

  it("parcela paga não muda de vencimento", async () => {
    await banco.tabela("installments").put({
      id: PARCELA,
      organization_id: ORG,
      receivable_id: "c1",
      number: 1,
      amount: 1000,
      due_on: "2026-10-01",
      paid_on: "2026-10-01",
      paid_rate: null,
      method: "pix",
      updated_at: "2026-10-02T10:00:00Z",
    });

    const estado = await mudarVencimento({ error: null }, formulario({ id: PARCELA, due_on: "2026-10-08" }));

    expect(estado.error).toBe("Parcela paga não muda de vencimento.");
    expect(await fila.fila.count()).toBe(0);
  });

  it("a mesma data não grava nada nem escreve histórico", async () => {
    const estado = await mudarVencimento({ error: null }, formulario({ id: PARCELA, due_on: "2026-10-01" }));

    expect(estado.error).toBeNull();
    expect(await fila.fila.count()).toBe(0);
  });

  it("parcela que o aparelho não tem é recusada", async () => {
    const estado = await mudarVencimento(
      { error: null },
      formulario({ id: "77777777-7777-4777-8777-777777777777", due_on: "2026-10-08" }),
    );

    expect(estado.error).toBe("Parcela não encontrada neste aparelho.");
    expect(await fila.fila.count()).toBe(0);
  });
});

describe("editarParcelas", () => {
  // A cobrança do Renato: 31.000 em 15.500 pago em 26/11 + 15.500 em aberto.
  beforeEach(async () => {
    await banco.tabela("receivables").put({
      id: COBRANCA,
      organization_id: OUTRA_ORG,
      person_id: ERICK,
      title: "EB-2 NIW",
      amount: 31000,
      list_amount: null,
      currency: "BRL",
      updated_at: "2026-11-26T10:00:00Z",
    });
    await banco.tabela("installments").bulkPut([
      { id: P1, organization_id: OUTRA_ORG, receivable_id: COBRANCA, number: 1, amount: 15500, due_on: "2026-11-26", paid_on: "2026-11-26", paid_rate: null, method: "pix", updated_at: "2026-11-26T10:00:00Z" },
      { id: P2, organization_id: OUTRA_ORG, receivable_id: COBRANCA, number: 2, amount: 15500, due_on: "2026-12-10", paid_on: null, paid_rate: null, method: "pix", updated_at: "2026-11-26T10:00:00Z" },
    ]);
  });

  const renato = plano([P1, 16000, "2026-11-26"], [P2, 15000, "2026-12-10", "cartao"]);

  it.each([
    ["três casas", "31.000,005", renato, "Valor com mais de dois decimais."],
    [
      "acima do teto",
      "1.000.000.000.000,00",
      plano([P1, 1_000_000_000_000, "2026-11-26"]),
      "Valor alto demais. Confira.",
    ],
  ])("%s: recusado, e nada entra na fila", async (_caso, amount, parcelas, frase) => {
    const estado = await editarParcelas(
      { error: null },
      formulario({ id: COBRANCA, amount, parcelas }),
    );

    expect(estado.error).toBe(frase);
    expect(await fila.fila.count()).toBe(0);
  });

  it("sobe o plano inteiro num passo reprogramar_cobranca, com a hora da edição", async () => {
    const antes = Date.now();
    const estado = await editarParcelas(
      { error: null },
      formulario({ id: COBRANCA, amount: "31.000,00", parcelas: renato }),
    );

    expect(estado.error).toBeNull();
    const { item, passo } = await unicoRpc();
    expect(item.alvo).toBe(COBRANCA);
    expect(item.depende).toEqual([]);
    expect(passo.nome).toBe("reprogramar_cobranca");
    expect(passo.args).toMatchObject({
      p_id: COBRANCA,
      p_amount: 31000,
      p_parcelas: [
        { id: P1, amount: 16000, due_on: "2026-11-26", method: "pix", organization_id: OUTRA_ORG },
        { id: P2, amount: 15000, due_on: "2026-12-10", method: "cartao", organization_id: OUTRA_ORG },
      ],
    });
    expect(Date.parse(passo.args.p_ocorrido_em as string)).toBeGreaterThanOrEqual(antes);
  });

  it("o mesmo plano não grava nada", async () => {
    const estado = await editarParcelas(
      { error: null },
      formulario({
        id: COBRANCA,
        amount: "31.000,00",
        parcelas: plano([P1, 15500, "2026-11-26"], [P2, 15500, "2026-12-10"]),
      }),
    );

    expect(estado.error).toBeNull();
    expect(await fila.fila.count()).toBe(0);
  });

  it("mudar só o total, com a soma fechando, grava", async () => {
    const estado = await editarParcelas(
      { error: null },
      formulario({
        id: COBRANCA,
        amount: "32.000,00",
        parcelas: plano([P1, 15500, "2026-11-26"], [P2, 16500, "2026-12-10"]),
      }),
    );

    expect(estado.error).toBeNull();
    const { passo } = await unicoRpc();
    expect(passo.args.p_amount).toBe(32000);
  });

  it("soma aberta é recusada com a frase do banco", async () => {
    const estado = await editarParcelas(
      { error: null },
      formulario({ id: COBRANCA, amount: "31.000,00", parcelas: plano([P1, 15500, "2026-11-26"]) }),
    );

    expect(estado.error).toBe("A soma das parcelas precisa fechar com o total.");
    expect(await fila.fila.count()).toBe(0);
  });

  it("cobrança que o aparelho não tem é recusada", async () => {
    const estado = await editarParcelas(
      { error: null },
      formulario({ id: "77777777-7777-4777-8777-777777777777", amount: "31.000,00", parcelas: renato }),
    );

    expect(estado.error).toBe("Cobrança não encontrada neste aparelho.");
    expect(await fila.fila.count()).toBe(0);
  });
});

describe("cobrança que ainda não subiu", () => {
  // Criada offline: a cobrança e as parcelas só existem na fila. Quem mexe
  // nelas tem de esperar a criação — e, se ela for recusada, cair com
  // "depende de uma alteração recusada", não com a frase genérica.
  async function criadaPelaFila() {
    await criarCobranca({ error: null }, formulario(base));
    const [item] = await fila.fila.toArray();
    return item.alvo;
  }

  /** O item que a ação acrescentou à fila (a hora de criação pode empatar). */
  async function itemNovo(acao: () => Promise<unknown>) {
    const antes = new Set((await fila.fila.toArray()).map((i) => i.id));
    await acao();
    const novos = (await fila.fila.toArray()).filter((i) => !antes.has(i.id));
    expect(novos).toHaveLength(1);
    return novos[0];
  }

  it("editar depende da criação", async () => {
    const id = await criadaPelaFila();

    const item = await itemNovo(() =>
      editarParcelas(
        { error: null },
        formulario({
          id,
          amount: "31.000,00",
          parcelas: plano([P1, 15500, "2026-11-26"], [P2, 15500, "2026-12-10"]),
        }),
      ),
    );

    expect(item.depende).toEqual([id]);
  });

  it("dar baixa e desfazer dependem da cobrança, não só da parcela", async () => {
    const id = await criadaPelaFila();

    const baixa = await itemNovo(() =>
      darBaixa(
        { error: null },
        formulario({ id: P1, receivable_id: id, paid_on: "2026-11-26", moeda: "BRL" }),
      ),
    );
    expect(baixa.depende).toEqual([id]);

    // A baixa ainda está na fila: o desfazer depende dela e da cobrança.
    const desfazer = await itemNovo(() => desfazerBaixa(formulario({ id: P1, receivable_id: id })));
    expect(desfazer.depende).toEqual([P1, id]);
  });

  it("mudar o vencimento depende da cobrança, e a atividade leva a organização", async () => {
    const id = await criadaPelaFila();

    const item = await itemNovo(() =>
      mudarVencimento({ error: null }, formulario({ id: P2, due_on: "2026-12-20" })),
    );

    expect(item.depende).toEqual([id]);
    expect(item.passos[1]).toMatchObject({
      tipo: "insert",
      tabela: "activities",
      linha: { organization_id: OUTRA_ORG, person_id: ERICK },
    });
  });
});

describe("a rede cai entre duas cobranças (REC-13)", () => {
  // As duas foram criadas; a primeira subiu, a segunda não, e nenhuma leitura
  // trouxe nada. Antes, a que subiu saía da fila e sumia da tela.
  const Q1 = "88888888-8888-4888-8888-888888888883";

  /** Aceita tudo até a chamada `caiNa` (a partir de 1); dali em diante, sem rede. */
  function rede(caiNa = Infinity) {
    const aceitos: string[] = [];
    let chamadas = 0;
    const responder = (id: string) => {
      chamadas += 1;
      if (chamadas >= caiNa) return { error: { code: "", message: "TypeError: Failed to fetch", status: 0 } };
      aceitos.push(id);
      return { error: null };
    };
    const transporte: TransporteDaFila = {
      inserir: async (_tabela, linha) => responder(String(linha.id)),
      atualizar: async (_tabela, id) => ({ ...responder(id), linhas: 1 }),
      apagar: async (_tabela, id) => ({ ...responder(id), linhas: 1 }),
      existe: async () => ({ existe: true, error: null }),
      rpc: async (_nome, args) => responder((args.p_cobranca as { id: string }).id),
    };
    return { transporte, aceitos };
  }

  it("as duas continuam na tela, a baixa na que subiu aparece, e nada sobe duas vezes", async () => {
    await criarCobranca({ error: null }, formulario({ ...base, title: "Parte em dólar" }));
    const [{ alvo: primeira }] = await fila.fila.toArray();
    // A ordem de envio é a hora de criação: não pode empatar.
    await new Promise((r) => setTimeout(r, 5));
    await criarCobranca(
      { error: null },
      formulario({
        ...base,
        title: "Parte em real",
        amount: "10.000,00",
        currency: "BRL",
        parcelas: plano([Q1, 10000, "2026-11-26"]),
      }),
    );
    const segunda = (await fila.fila.toArray()).find((i) => i.alvo !== primeira)!.alvo;
    const naTela = () => cobrancasDoContato(banco, fila, ERICK, "2026-11-26");

    const caiu = rede(2);
    await drenar(caiu.transporte, armazemDaFila(fila));

    expect(caiu.aceitos).toEqual([primeira]);
    expect((await naTela()).map((c) => [c.id, c.pendente])).toEqual([
      [primeira, undefined],
      [segunda, true],
    ]);

    await new Promise((r) => setTimeout(r, 5));
    await darBaixa(
      { error: null },
      formulario({ id: P1, receivable_id: primeira, paid_on: "2026-11-26", moeda: "USD" }),
    );
    const paga = (await naTela())[0].parcelas.find((p) => p.id === P1);
    expect(paga).toMatchObject({ paid_on: "2026-11-26", pendente: true });

    const voltou = rede();
    await drenar(voltou.transporte, armazemDaFila(fila));

    expect(voltou.aceitos).toEqual([segunda, P1]);
    expect((await naTela()).map((c) => c.id)).toEqual([primeira, segunda]);
    expect((await naTela())[0].parcelas.find((p) => p.id === P1)?.paid_on).toBe("2026-11-26");
    expect((await fila.fila.toArray()).every((i) => i.estado === "enviada")).toBe(true);
  });
});
