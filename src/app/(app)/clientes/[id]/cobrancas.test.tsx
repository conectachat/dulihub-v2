import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Cobranca } from "@/features/financeiro/consultas-locais";
import { criarCobranca, editarParcelas } from "@/features/financeiro/escritas-locais";
import { falhou, gravou } from "@/lib/action-state";
import { hojeEmSaoPaulo } from "@/lib/formatar";
import { parseMoney } from "@/lib/numbers";
import { formatarMoeda } from "@/lib/totals";

/**
 * A aba Financeiro do cliente (CLI-5, D5).
 *
 * Com rede, ela espera uma sincronia antes de mostrar a lista: logo depois do
 * Ganho, as cobranças ainda não desceram, e "Nenhuma cobrança" levaria alguém
 * a criar de novo (I26). Mas não espera para sempre — passados 5 s, ou se a
 * sincronia falhar, mostra o que já está no aparelho. Sem rede, mostra direto.
 */

const sincronizarAgora = vi.fn<(userId: string) => Promise<void>>();
let cobrancas: Cobranca[] = [];
let naRede = true;
let anexosNoBanco: { id: string; installment_id: string; kind: string; filename: string; storage_path: string; created_at: string }[] = [];

vi.mock("@/lib/local/usuario", () => ({
  useUsuarioLocal: () => ({ userId: "u1", email: null, carregado: true }),
}));
vi.mock("@/lib/local/sincronizador", () => ({
  sincronizarAgora: (id: string) => sincronizarAgora(id),
  bancoDoUsuario: () => ({}),
  filaDoUsuario: () => ({}),
}));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: () => cobrancas }));
vi.mock("@/lib/local/estado", () => ({ useSincronia: () => ({ online: naRede }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/features/financeiro/anexos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/financeiro/anexos")>()),
  anexosDasParcelas: async () => ({ anexos: anexosNoBanco, error: null }),
}));
const alteracoesDaCobranca = vi.fn();
vi.mock("@/features/financeiro/alteracoes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/financeiro/alteracoes")>()),
  alteracoesDaCobranca: (...a: unknown[]) => alteracoesDaCobranca(...a),
}));
vi.mock("@/features/financeiro/consultas-locais", () => ({ cobrancasDoContato: vi.fn() }));
vi.mock("@/features/financeiro/escritas-locais", () => ({
  criarCobranca: vi.fn(),
  editarParcelas: vi.fn(),
  darBaixa: vi.fn(),
  desfazerBaixa: vi.fn(),
  mudarVencimento: vi.fn(),
  excluirCobranca: vi.fn(),
  renomearCobranca: vi.fn(),
}));

const { Cobrancas } = await import("./cobrancas");

function cobranca(
  id: string,
  currency: string,
  parcelas: [number, string, string | null][],
): Cobranca {
  const ps = parcelas.map(([amount, due_on, paid_on], i) => ({
    id: `${id}-${i}`,
    receivable_id: id,
    number: i + 1,
    amount,
    due_on,
    paid_on,
    paid_rate: paid_on && currency !== "BRL" ? 5 : null,
    method: "pix",
    notes: null,
  }));
  const total = parcelas.reduce((s, [a]) => s + a, 0);
  return {
    id,
    organization_id: "o1",
    person_id: "p1",
    project_id: null,
    title: `Cobrança ${id}`,
    amount: total,
    list_amount: null,
    currency,
    notes: null,
    parcelas: ps,
    resumo: { total, pago: 0, aberto: total, vencido: 0, parcelas: ps.length, pagas: 0 },
  };
}

function online(valor: boolean) {
  naRede = valor;
  Object.defineProperty(navigator, "onLine", { value: valor, configurable: true });
}

beforeEach(() => {
  vi.useFakeTimers();
  sincronizarAgora.mockReset();
  alteracoesDaCobranca.mockReset();
  sincronizarAgora.mockResolvedValue();
  anexosNoBanco = [];
  cobrancas = [cobranca("a", "BRL", [[1000, "2000-01-10", null]])];
  online(true);
});
afterEach(() => vi.useRealTimers());

describe("aba Financeiro do cliente", () => {
  it("com rede, mostra sincronizando até a sincronia acabar, e só então a lista", async () => {
    let terminar = () => {};
    sincronizarAgora.mockReturnValue(new Promise<void>((r) => (terminar = r)));

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByText("Sincronizando…")).toBeTruthy();
    expect(screen.queryByText("1 cobrança")).toBeNull();
    expect(sincronizarAgora).toHaveBeenCalledWith("u1");

    await act(async () => terminar());

    expect(screen.queryByText("Sincronizando…")).toBeNull();
    expect(screen.getByText("1 cobrança")).toBeTruthy();
  });

  it("sincronia que não responde: em 5 s mostra o que está no aparelho", async () => {
    sincronizarAgora.mockReturnValue(new Promise<void>(() => {}));

    render(<Cobrancas personId="p1" />);
    await act(async () => {});
    await act(async () => vi.advanceTimersByTimeAsync(4999));
    expect(screen.getByText("Sincronizando…")).toBeTruthy();

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText("1 cobrança")).toBeTruthy();
  });

  it("sincronia que falha: mostra o que está no aparelho", async () => {
    sincronizarAgora.mockRejectedValue(new Error("rede"));

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByText("1 cobrança")).toBeTruthy();
  });

  it("sem rede, mostra a lista direto, sem tentar sincronizar", async () => {
    online(false);

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByText("1 cobrança")).toBeTruthy();
    expect(sincronizarAgora).not.toHaveBeenCalled();
  });

  it("a baixa em dólar abre com a cotação vazia e opcional, mesmo com cotação usada antes", async () => {
    // Renato, 24/nov: o campo vem sempre vazio, independentemente da cotação
    // usada antes, e não é obrigatório.
    online(false);
    cobrancas = [
      cobranca("b", "USD", [
        [100, "2000-01-10", "2000-01-10"],
        [100, "2999-01-10", null],
      ]),
    ];

    render(<Cobrancas personId="p1" />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Dar baixa" }));

    const campo = screen.getByLabelText("Cotação do dólar (opcional)") as HTMLInputElement;
    expect(campo.value).toBe("");
    expect(campo.required).toBe(false);
    expect(
      screen.getByText(
        "Deixe em branco se o dinheiro ficou em dólar. Com a cotação, a parcela entra no recebido em reais.",
      ),
    ).toBeTruthy();
  });

  it("só a parcela em aberto muda de vencimento, e o diálogo abre com a data atual", async () => {
    online(false);
    cobrancas = [
      cobranca("b", "BRL", [
        [100, "2000-01-10", "2000-01-10"],
        [100, "2999-01-10", null],
      ]),
    ];

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.queryByRole("button", { name: "Mudar vencimento da parcela 1" })).toBeNull();
    // Revisão final: com o texto à vista, não só o ícone — ao lado de "Dar baixa".
    const botao = screen.getByRole("button", { name: "Mudar vencimento da parcela 2" });
    expect(botao.textContent).toContain("Mudar vencimento");
    fireEvent.click(botao);
    expect((screen.getByLabelText("Novo vencimento") as HTMLInputElement).value).toBe("2999-01-10");
  });

  it("os totais vêm por moeda, real e dólar separados", async () => {
    online(false);
    cobrancas = [
      cobranca("a", "BRL", [
        [1000, "2000-01-10", null],
        [500, "2000-02-10", "2000-02-10"],
      ]),
      cobranca("b", "USD", [[12000, "2999-01-10", null]]),
    ];

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    const brl = screen.getByRole("group", { name: "Totais em BRL" });
    expect(brl.textContent).toContain(`Contratado${formatarMoeda(1500, "BRL")}`);
    expect(brl.textContent).toContain(`Pago${formatarMoeda(500, "BRL")}`);
    expect(brl.textContent).toContain(`Saldo devedor${formatarMoeda(1000, "BRL")}`);
    expect(brl.textContent).toContain(`Vencido${formatarMoeda(1000, "BRL")}`);

    const usd = screen.getByRole("group", { name: "Totais em USD" });
    expect(usd.textContent).toContain(`Contratado${formatarMoeda(12000, "USD")}`);
    expect(usd.textContent).toContain(`Vencido${formatarMoeda(0, "USD")}`);
  });

  it("sem rede, os anexos avisam que precisam de internet, e não há como anexar", async () => {
    online(false);

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByText("Anexos precisam de internet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Anexar/ })).toBeNull();
  });

  it("com rede, cada parcela pode receber anexo; sem anexo, a cobrança se exclui", async () => {
    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByRole("button", { name: "Anexar à parcela 1" })).toBeTruthy();
    const excluir = screen.getByRole("button", { name: "Excluir Cobrança a" }) as HTMLButtonElement;
    expect(excluir.disabled).toBe(false);
  });

  it("parcela com anexo mostra o arquivo, e a cobrança não se exclui antes de removê-lo", async () => {
    anexosNoBanco = [
      {
        id: "x1",
        installment_id: "a-0",
        kind: "boleto",
        filename: "boleto.pdf",
        storage_path: "o1/p1/a/a-0/x1/boleto.pdf",
        created_at: "2026-11-10T12:00:00Z",
      },
    ];

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByText("boleto.pdf")).toBeTruthy();
    const excluir = screen.getByRole("button", { name: "Excluir Cobrança a" }) as HTMLButtonElement;
    expect(excluir.disabled).toBe(true);
    expect(excluir.title).toBe("Remova os anexos antes.");
  });

  it("cobrança que ainda não subiu: sem Anexar, aguardando sincronizar", async () => {
    cobrancas = [{ ...cobranca("a", "BRL", [[1000, "2000-01-10", null]]), pendente: true }];

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.queryByRole("button", { name: /^Anexar/ })).toBeNull();
    expect(screen.getByText("Anexos depois de sincronizar.")).toBeTruthy();
  });

  it("com anexo, a cobrança diz por que não se exclui, à vista e não só no mouse", async () => {
    anexosNoBanco = [
      {
        id: "x1",
        installment_id: "a-0",
        kind: "boleto",
        filename: "boleto.pdf",
        storage_path: "o1/p1/a/a-0/x1/boleto.pdf",
        created_at: "2026-11-10T12:00:00Z",
      },
    ];

    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getByText("Remova os anexos antes de excluir.")).toBeTruthy();
  });
});

/**
 * Nova cobrança com a tabela das parcelas (spec §1, critérios 1 a 3): os
 * campos de cima geram a tabela até alguém mexer nela; depois, só "Dividir
 * igual de novo" refaz, avisando o que se perde.
 */
describe("Nova cobrança", () => {
  async function abrir() {
    online(false);
    render(<Cobrancas personId="p1" />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Nova cobrança" }));
  }
  const mudar = (rotulo: string, value: string) =>
    fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
  const valores = () =>
    screen
      .getAllByLabelText(/^Valor da parcela \d+$/)
      .map((campo) => parseMoney((campo as HTMLInputElement).value));
  // Espaço duro do `Intl` vira comum, como o `getByText` faz com a tela.
  const faltam = (v: number) => `Faltam ${formatarMoeda(v, "BRL").replace(/\s/g, " ")}`;
  const criar = () => screen.getByRole("button", { name: "Criar cobrança" }) as HTMLButtonElement;

  it("31000 em 2x preenche 15.500 e 15.500; mudar Parcelas refaz enquanto nada foi mexido", async () => {
    await abrir();
    mudar("Valor cobrado", "31000");
    mudar("Parcelas", "2");
    expect(valores()).toEqual([15500, 15500]);

    mudar("Parcelas", "3");
    expect(valores()).toEqual([10333.34, 10333.33, 10333.33]);
  });

  it("depois de mexer, Parcelas não refaz; Dividir igual de novo avisa e refaz", async () => {
    await abrir();
    mudar("Valor cobrado", "31000");
    mudar("Parcelas", "2");
    mudar("Valor da parcela 1", "16000");

    mudar("Parcelas", "3");
    expect(valores()).toEqual([16000, 15500]);

    fireEvent.click(screen.getByRole("button", { name: "Dividir igual de novo" }));
    expect(screen.getByText("As mudanças nas parcelas se perdem.")).toBeTruthy();
    expect(valores()).toEqual([16000, 15500]);

    fireEvent.click(screen.getByRole("button", { name: "Dividir mesmo assim" }));
    expect(valores()).toEqual([10333.34, 10333.33, 10333.33]);
  });

  it("com a soma aberta, Criar cobrança fica desabilitado (critério 2)", async () => {
    await abrir();
    mudar("Valor cobrado", "31000");
    mudar("Parcelas", "2");
    expect(criar().disabled).toBe(false);

    mudar("Valor da parcela 2", "15000");
    expect(screen.getByText(faltam(500))).toBeTruthy();
    expect(criar().disabled).toBe(true);
  });

  it("sem nenhuma parcela: Faltam ‹total› e Criar cobrança desabilitado (Foco 5)", async () => {
    await abrir();
    mudar("Valor cobrado", "31000");
    fireEvent.click(screen.getByRole("button", { name: "Remover a parcela 1" }));

    expect(screen.getByText(faltam(31000))).toBeTruthy();
    expect(criar().disabled).toBe(true);
  });

  it("valor com três casas avisa embaixo do campo e trava Criar cobrança", async () => {
    await abrir();

    mudar("Valor cobrado", "10.000,005");

    expect(screen.getByText("Valor com mais de dois decimais.")).toBeTruthy();
    expect(criar().disabled).toBe(true);
  });

  it("o campo Entrada não existe mais", async () => {
    await abrir();
    expect(screen.queryByLabelText(/Entrada/)).toBeNull();
  });

  it("16.000 Pix + 15.000 Cartão vão para a ação como o plano da tabela (critério 1)", async () => {
    vi.mocked(criarCobranca).mockResolvedValue(gravou());
    await abrir();
    mudar("O que está sendo cobrado", "EB-2 NIW");
    mudar("Valor cobrado", "31000");
    mudar("Parcelas", "2");
    mudar("Valor da parcela 1", "16.000");
    fireEvent.click(screen.getByRole("button", { name: "Ajustar na última parcela" }));
    mudar("Forma da parcela 2", "cartao");

    fireEvent.click(criar());
    await vi.waitFor(() => expect(criarCobranca).toHaveBeenCalledTimes(1));

    const dados = vi.mocked(criarCobranca).mock.calls[0][1];
    const parcelas = JSON.parse(dados.get("parcelas") as string);
    expect(parcelas.map((p: { amount: number; method: string }) => [p.amount, p.method])).toEqual([
      [16000, "pix"],
      [15000, "cartao"],
    ]);
  });
});

/**
 * Nova cobrança com uma parte em cada moeda (REC-13): US$ 3.000 + R$ 10.000
 * numa janela só. Com uma parte, nada muda; com duas, cada uma tem os campos
 * e a tabela dela, e as moedas nunca se repetem.
 */
describe("Nova cobrança em duas moedas", () => {
  beforeEach(() => {
    vi.mocked(criarCobranca).mockReset();
    vi.mocked(criarCobranca).mockResolvedValue(gravou());
  });

  const ADICIONAR = "+ Adicionar parte em outra moeda";
  const PERGUNTA = "O que foi preenchido na parte 2 se perde.";
  type Escopo = Pick<typeof screen, "getByLabelText" | "getByRole">;

  const parte = (n: number) => within(screen.getByRole("group", { name: `Parte ${n}` }));
  const campo = (onde: Escopo, rotulo: string) =>
    onde.getByLabelText(rotulo) as HTMLInputElement | HTMLSelectElement;
  const mudar = (onde: Escopo, rotulo: string, value: string) =>
    fireEvent.change(campo(onde, rotulo), { target: { value } });
  const clicar = (onde: Escopo, name: string) =>
    fireEvent.click(onde.getByRole("button", { name }));
  const criarAsDuas = () =>
    screen.getByRole("button", { name: "Criar cobranças" }) as HTMLButtonElement;
  const umaParteSo = () => {
    expect(screen.queryByRole("group", { name: /^Parte/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Criar cobrança" })).toBeTruthy();
    expect(screen.getByRole("button", { name: ADICIONAR })).toBeTruthy();
    for (const rotulo of ["Valor cobrado", "Moeda", "Valor de tabela (opcional)", "Parcelas"]) {
      expect(screen.getAllByLabelText(rotulo)).toHaveLength(1);
    }
  };

  async function abrir() {
    online(false);
    render(<Cobrancas personId="p1" />);
    await act(async () => {});
    clicar(screen, "Nova cobrança");
  }
  /** O combinado da spec: US$ 3.000 à vista em cripto + R$ 10.000 em 2x no Pix. */
  async function preencherAsDuas() {
    await abrir();
    mudar(screen, "O que está sendo cobrado", "EB-1A — honorários");
    mudar(screen, "Moeda", "USD");
    mudar(screen, "Valor cobrado", "3000");
    mudar(screen, "Forma de pagamento", "cripto");
    clicar(screen, ADICIONAR);
    mudar(parte(2), "Valor cobrado", "10000");
    mudar(parte(2), "Parcelas", "2");
  }

  it("com uma parte: sem moldura, e um valor de cada campo no envio (critério 2)", async () => {
    await abrir();
    umaParteSo();
    expect(screen.queryByText(/^Total: /)).toBeNull();

    mudar(screen, "O que está sendo cobrado", "EB-1A");
    mudar(screen, "Valor cobrado", "1000");
    mudar(screen, "Valor de tabela (opcional)", "1200");
    clicar(screen, "Criar cobrança");
    await vi.waitFor(() => expect(criarCobranca).toHaveBeenCalledTimes(1));

    const dados = vi.mocked(criarCobranca).mock.calls[0][1];
    expect(dados.getAll("title")).toEqual(["EB-1A"]);
    expect(dados.getAll("amount")).toEqual(["1000"]);
    expect(dados.getAll("list_amount")).toEqual(["1200"]);
    expect(dados.getAll("currency")).toEqual(["BRL"]);
    expect(dados.getAll("parcelas")).toHaveLength(1);
  });

  it.each([
    ["BRL", "USD"],
    ["USD", "BRL"],
  ])("parte 1 em %s: a parte 2 abre em %s, vazia, e o botão some (critério 3)", async (de, outra) => {
    await abrir();
    mudar(screen, "Moeda", de);
    mudar(screen, "Valor cobrado", "31000");
    mudar(screen, "Parcelas", "2");
    mudar(screen, "Valor da parcela 1", "16000");
    const antes = campo(screen, "Valor cobrado");

    clicar(screen, ADICIONAR);

    // O mesmo campo, não uma cópia: a parte 1 não é remontada.
    expect(campo(parte(1), "Valor cobrado")).toBe(antes);
    expect(campo(parte(1), "Valor cobrado").value).toBe("31000");
    expect(campo(parte(1), "Valor da parcela 1").value).toBe("16000");
    expect(campo(parte(1), "Moeda").value).toBe(de);
    expect(campo(parte(2), "Moeda").value).toBe(outra);
    expect(campo(parte(2), "Valor cobrado").value).toBe("");
    expect(campo(parte(2), "Valor de tabela (opcional)").value).toBe("");
    expect(campo(parte(2), "Parcelas").value).toBe("1");
    expect(campo(parte(2), "Primeiro vencimento").value).toBe(hojeEmSaoPaulo());
    expect(campo(parte(2), "Forma de pagamento").value).toBe("pix");
    expect(screen.queryByRole("button", { name: ADICIONAR })).toBeNull();
    expect(parte(1).queryByRole("button", { name: "Remover" })).toBeNull();
  });

  it("trocar a moeda de uma parte troca a da outra, e só ela (critério 4)", async () => {
    await abrir();
    mudar(screen, "Valor cobrado", "31000");
    mudar(screen, "Parcelas", "2");
    mudar(screen, "Valor da parcela 1", "16000");
    clicar(screen, ADICIONAR);
    mudar(parte(2), "Valor cobrado", "500");
    mudar(parte(2), "Valor da parcela 1", "400");
    const moedas = () => [1, 2].map((n) => campo(parte(n), "Moeda").value);

    mudar(parte(1), "Moeda", "USD");
    expect(moedas()).toEqual(["USD", "BRL"]);
    mudar(parte(2), "Moeda", "USD");
    expect(moedas()).toEqual(["BRL", "USD"]);

    expect(campo(parte(1), "Valor cobrado").value).toBe("31000");
    expect(campo(parte(1), "Valor da parcela 1").value).toBe("16000");
    expect(campo(parte(2), "Valor cobrado").value).toBe("500");
    expect(campo(parte(2), "Valor da parcela 1").value).toBe("400");
  });

  it("Criar cobranças só libera com as duas partes fechadas (critério 5)", async () => {
    await abrir();
    mudar(screen, "Valor cobrado", "3000");
    clicar(screen, ADICIONAR);
    expect(criarAsDuas().disabled).toBe(true);

    mudar(parte(2), "Valor cobrado", "10000");
    expect(criarAsDuas().disabled).toBe(false);

    mudar(parte(1), "Valor da parcela 1", "2000");
    expect(criarAsDuas().disabled).toBe(true);
    mudar(parte(1), "Valor da parcela 1", "3000");
    expect(criarAsDuas().disabled).toBe(false);

    mudar(parte(2), "Valor da parcela 1", "9000");
    expect(criarAsDuas().disabled).toBe(true);
    mudar(parte(2), "Valor da parcela 1", "10000");
    expect(criarAsDuas().disabled).toBe(false);

    mudar(parte(2), "Valor cobrado", "10.000,005");
    expect(parte(2).getByText("Valor com mais de dois decimais.")).toBeTruthy();
    expect(criarAsDuas().disabled).toBe(true);
  });

  it("mexer na tabela de uma parte não muda a da outra (critério 6)", async () => {
    await preencherAsDuas();

    mudar(parte(1), "Valor da parcela 1", "2500");

    expect(campo(parte(2), "Valor da parcela 1").value).toBe("5000");
    expect(parte(1).getByRole("button", { name: "Dividir igual de novo" })).toBeTruthy();
    expect(parte(2).queryByRole("button", { name: "Dividir igual de novo" })).toBeNull();

    // E a parte 2, que ninguém mexeu, continua se dividindo sozinha.
    mudar(parte(2), "Parcelas", "4");
    expect(campo(parte(2), "Valor da parcela 4").value).toBe("2500");
    expect(campo(parte(1), "Valor da parcela 1").value).toBe("2500");
  });

  it("Remover a parte 2 intocada não pergunta, mesmo com a moeda trocada (critério 7)", async () => {
    await abrir();
    mudar(screen, "Valor cobrado", "3000");
    clicar(screen, ADICIONAR);
    mudar(parte(2), "Moeda", "BRL");

    clicar(parte(2), "Remover");

    umaParteSo();
    expect(screen.queryByText(PERGUNTA)).toBeNull();
    expect(campo(screen, "Valor cobrado").value).toBe("3000");
    // A parte 1 fica como está, inclusive a moeda.
    expect(campo(screen, "Moeda").value).toBe("USD");
    expect(criarCobranca).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    ["valor", () => mudar(parte(2), "Valor cobrado", "10000")],
    ["valor de tabela", () => mudar(parte(2), "Valor de tabela (opcional)", "12000")],
    ["quantidade de parcelas", () => mudar(parte(2), "Parcelas", "2")],
    ["vencimento", () => mudar(parte(2), "Primeiro vencimento", "2999-01-10")],
    ["forma", () => mudar(parte(2), "Forma de pagamento", "cripto")],
    [
      "parcela mexida",
      () => {
        mudar(parte(2), "Valor cobrado", "10000");
        mudar(parte(2), "Forma da parcela 1", "cripto");
        mudar(parte(2), "Valor cobrado", "");
      },
    ],
  ])("Remover a parte 2 com %s pergunta antes (critério 7)", async (_o, mexer) => {
    await abrir();
    clicar(screen, ADICIONAR);
    mexer();
    const valor = campo(parte(2), "Valor cobrado").value;

    clicar(parte(2), "Remover");
    expect(parte(2).getByText(PERGUNTA)).toBeTruthy();

    clicar(parte(2), "Manter a parte 2");
    expect(screen.queryByText(PERGUNTA)).toBeNull();
    expect(campo(parte(2), "Valor cobrado").value).toBe(valor);

    clicar(parte(2), "Remover");
    clicar(parte(2), "Remover mesmo assim");
    umaParteSo();

    // Adicionada de novo, começa vazia e sem a pergunta aberta.
    clicar(screen, ADICIONAR);
    expect(campo(parte(2), "Valor cobrado").value).toBe("");
    expect(screen.queryByText(PERGUNTA)).toBeNull();
    expect(criarCobranca).not.toHaveBeenCalled();
  });

  it("os botões novos não enviam o formulário, nem com Enter (foco 5)", async () => {
    await abrir();
    const tipo = (name: string) =>
      (screen.getByRole("button", { name }) as HTMLButtonElement).type;

    expect(tipo(ADICIONAR)).toBe("button");
    clicar(screen, ADICIONAR);
    mudar(parte(2), "Valor cobrado", "10000");
    expect(tipo("Remover")).toBe("button");
    clicar(parte(2), "Remover");
    expect(tipo("Remover mesmo assim")).toBe("button");
    expect(tipo("Manter a parte 2")).toBe("button");
  });

  it("o erro da parte 2 sai da tela com ela, e sobra uma cobrança só (critério 7)", async () => {
    vi.mocked(criarCobranca).mockResolvedValueOnce(falhou("Parte 2: Confira o valor de tabela."));
    await preencherAsDuas();
    fireEvent.click(criarAsDuas());
    await vi.waitFor(() =>
      expect(screen.getByText("Parte 2: Confira o valor de tabela.")).toBeTruthy(),
    );

    clicar(parte(2), "Remover");
    expect(screen.getByText("Parte 2: Confira o valor de tabela.")).toBeTruthy();
    clicar(parte(2), "Remover mesmo assim");
    expect(screen.queryByText(/^Parte 2: /)).toBeNull();
    expect(criarCobranca).toHaveBeenCalledTimes(1);

    clicar(screen, "Criar cobrança");
    await vi.waitFor(() => expect(criarCobranca).toHaveBeenCalledTimes(2));
    const dados = vi.mocked(criarCobranca).mock.calls[1][1];
    expect(dados.getAll("title")).toEqual(["EB-1A — honorários"]);
    expect(dados.getAll("amount")).toEqual(["3000"]);
    expect(dados.getAll("list_amount")).toEqual([""]);
    expect(dados.getAll("currency")).toEqual(["USD"]);
    expect(dados.getAll("parcelas")).toHaveLength(1);
  });

  it("o total mostra os dois valores lado a lado, na ordem das partes (critério 8)", async () => {
    // O `getByText` troca o espaço duro do `Intl` pelo comum.
    await abrir();
    mudar(screen, "Moeda", "USD");
    clicar(screen, ADICIONAR);
    expect(screen.queryByText(/^Total: /)).toBeNull();

    mudar(parte(2), "Valor cobrado", "10000");
    expect(screen.getByText("Total: R$ 10.000")).toBeTruthy();
    mudar(parte(1), "Valor cobrado", "3000");
    expect(screen.getByText("Total: US$ 3.000 + R$ 10.000")).toBeTruthy();

    // Valor que a própria tela recusa não vira três milhões no total.
    mudar(parte(1), "Valor cobrado", "3000,500");
    expect(parte(1).getByText("Confira o valor: 3000,500.")).toBeTruthy();
    expect(screen.getByText("Total: R$ 10.000")).toBeTruthy();
  });

  it("a janela alarga com duas partes, e volta com uma", async () => {
    // Dentro da moldura, valor de seis dígitos era cortado na largura comum.
    await abrir();
    expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-lg");

    clicar(screen, ADICIONAR);
    expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-xl");
    expect(screen.getByRole("dialog")).not.toHaveClass("sm:max-w-lg");

    clicar(parte(2), "Remover");
    expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-lg");
  });

  it("US$ 3.000 em cripto + R$ 10.000 em 2x vão para a ação na ordem da tela (critério 1)", async () => {
    await preencherAsDuas();
    mudar(parte(2), "Valor de tabela (opcional)", "12000");

    fireEvent.click(criarAsDuas());
    await vi.waitFor(() => expect(criarCobranca).toHaveBeenCalledTimes(1));

    const dados = vi.mocked(criarCobranca).mock.calls[0][1];
    expect(dados.getAll("title")).toEqual(["EB-1A — honorários"]);
    expect(dados.getAll("person_id")).toEqual(["p1"]);
    expect(dados.getAll("amount")).toEqual(["3000", "10000"]);
    expect(dados.getAll("list_amount")).toEqual(["", "12000"]);
    expect(dados.getAll("currency")).toEqual(["USD", "BRL"]);
    const planos = dados
      .getAll("parcelas")
      .map((p) =>
        JSON.parse(p as string).map((x: { amount: number; method: string }) => [x.amount, x.method]),
      );
    expect(planos).toEqual([
      [[3000, "cripto"]],
      [
        [5000, "pix"],
        [5000, "pix"],
      ],
    ]);
  });

  it("sem internet, as duas aparecem com o selo e os totais separados (critério 14)", async () => {
    online(false);
    cobrancas = [
      { ...cobranca("a", "USD", [[3000, "2999-01-10", null]]), pendente: true },
      { ...cobranca("b", "BRL", [[10000, "2999-01-10", null]]), pendente: true },
    ];
    render(<Cobrancas personId="p1" />);
    await act(async () => {});

    expect(screen.getAllByText("Só neste aparelho")).toHaveLength(2);
    expect(screen.getByRole("group", { name: "Totais em USD" }).textContent).toContain(
      `Contratado${formatarMoeda(3000, "USD")}`,
    );
    expect(screen.getByRole("group", { name: "Totais em BRL" }).textContent).toContain(
      `Contratado${formatarMoeda(10000, "BRL")}`,
    );
  });

  it("fechar e reabrir começa com uma parte vazia", async () => {
    await preencherAsDuas();
    clicar(screen, "Cancelar");
    clicar(screen, "Nova cobrança");

    umaParteSo();
    expect(campo(screen, "O que está sendo cobrado").value).toBe("");
    expect(campo(screen, "Valor cobrado").value).toBe("");
    expect(campo(screen, "Moeda").value).toBe("BRL");
  });
});

/**
 * Editar parcelas depois de criada (spec §2, critérios 4, 5, 6): a mesma
 * tabela, com o total fixo até "Mudar o total". A cobrança do Renato:
 * R$ 31.000 em 15.500 (paga em 26/11) + 15.500 em aberto.
 */
describe("Editar parcelas", () => {
  const renato = () =>
    cobranca("r", "BRL", [
      [15500, "2026-11-26", "2026-11-26"],
      [15500, "2026-12-26", null],
    ]);
  const real = (v: number) => formatarMoeda(v, "BRL").replace(/\s/g, " ");
  const janela = () => within(screen.getByRole("dialog"));

  async function abrir(c: Cobranca = renato()) {
    cobrancas = [c];
    render(<Cobrancas personId="p1" />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: `Editar parcelas de ${c.title}` }));
  }
  const valor = (n: number) => janela().getByLabelText(`Valor da parcela ${n}`) as HTMLInputElement;
  const remover = (n: number) =>
    janela().getByRole("button", { name: `Remover a parcela ${n}` }) as HTMLButtonElement;
  const salvar = () => janela().getByRole("button", { name: "Salvar" }) as HTMLButtonElement;

  it("abre com as duas linhas, o total fixo e Mudar o total", async () => {
    await abrir();

    expect(parseMoney(valor(1).value)).toBe(15500);
    expect(parseMoney(valor(2).value)).toBe(15500);
    expect(janela().getByText(`Total ${real(31000)}`)).toBeTruthy();
    expect(janela().getByRole("button", { name: "Mudar o total" })).toBeTruthy();
    expect(janela().queryByLabelText("Total")).toBeNull();
    // A moeda não muda: a cotação das pagas perderia o sentido.
    expect(janela().queryByLabelText("Moeda")).toBeNull();
  });

  it("mudar o valor da paga avisa qual mês de recebido muda", async () => {
    await abrir();

    fireEvent.change(valor(1), { target: { value: "16000" } });
    expect(
      janela().getByText(
        "A parcela 1 já foi paga. Mudar o valor dela muda o recebido de novembro.",
      ),
    ).toBeTruthy();
  });

  it("o aviso da paga usa o número de depois de salvar, não a posição na tabela", async () => {
    await abrir();

    fireEvent.click(janela().getByRole("button", { name: "+ Adicionar parcela" }));
    fireEvent.change(janela().getByLabelText("Vencimento da parcela 3"), {
      target: { value: "2000-01-01" },
    });
    fireEvent.change(valor(1), { target: { value: "16000" } });
    expect(
      janela().getByText(
        "A parcela 2 já foi paga. Mudar o valor dela muda o recebido de novembro.",
      ),
    ).toBeTruthy();
  });

  it("a paga não sai nem muda de vencimento; a em aberto, sim", async () => {
    await abrir();

    expect(remover(1).disabled).toBe(true);
    expect(janela().queryByLabelText("Vencimento da parcela 1")).toBeNull();
    expect(remover(2).disabled).toBe(false);
    expect(janela().getByLabelText("Vencimento da parcela 2")).toBeTruthy();
  });

  it("Mudar o total destrava o campo, mostra o de antes, e a soma confere contra o novo", async () => {
    await abrir();

    fireEvent.click(janela().getByRole("button", { name: "Mudar o total" }));
    const total = janela().getByLabelText("Total") as HTMLInputElement;
    expect(parseMoney(total.value)).toBe(31000);
    expect(janela().getByText(`antes: ${real(31000)}`)).toBeTruthy();

    fireEvent.change(total, { target: { value: "32000" } });
    expect(janela().getByText(`Faltam ${real(1000)}`)).toBeTruthy();
    expect(salvar().disabled).toBe(true);

    fireEvent.change(valor(2), { target: { value: "16500" } });
    expect(janela().getByText(`Soma ${real(32000)} de ${real(32000)} ✓`)).toBeTruthy();
    expect(salvar().disabled).toBe(false);
  });

  it("o caso do Renato: 16.000 Pix pago + 15.000 Cartão vão para a ação (critério 4)", async () => {
    vi.mocked(editarParcelas).mockResolvedValue(gravou());
    await abrir();

    fireEvent.change(valor(1), { target: { value: "16.000" } });
    fireEvent.click(janela().getByRole("button", { name: "Ajustar na última parcela" }));
    fireEvent.change(janela().getByLabelText("Forma da parcela 2"), { target: { value: "cartao" } });
    fireEvent.click(salvar());
    await vi.waitFor(() => expect(editarParcelas).toHaveBeenCalledTimes(1));

    const dados = vi.mocked(editarParcelas).mock.calls[0][1];
    expect(dados.get("id")).toBe("r");
    expect(parseMoney(dados.get("amount") as string)).toBe(31000);
    const parcelas = JSON.parse(dados.get("parcelas") as string);
    expect(
      parcelas.map((p: { id: string; amount: number; due_on: string; method: string }) => [
        p.id,
        p.amount,
        p.due_on,
        p.method,
      ]),
    ).toEqual([
      ["r-0", 16000, "2026-11-26", "pix"],
      ["r-1", 15000, "2026-12-26", "cartao"],
    ]);
  });

  it("sem mudança, Salvar manda o plano de antes e fecha", async () => {
    vi.mocked(editarParcelas).mockReset();
    vi.mocked(editarParcelas).mockResolvedValue(gravou());
    await abrir();

    fireEvent.click(salvar());
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // A ação compara com o espelho e não enfileira nada (escritas-locais).
    const dados = vi.mocked(editarParcelas).mock.calls[0][1];
    expect(dados.get("amount")).toBe("31000");
    expect(JSON.parse(dados.get("parcelas") as string).map((p: { amount: number }) => p.amount)).toEqual([
      15500, 15500,
    ]);
  });

  it("com rede, parcela com anexo não sai, e diz por quê à vista (critério 6)", async () => {
    anexosNoBanco = [
      {
        id: "x1",
        installment_id: "r-1",
        kind: "boleto",
        filename: "boleto.pdf",
        storage_path: "o1/p1/r/r-1/x1/boleto.pdf",
        created_at: "2026-11-10T12:00:00Z",
      },
    ];
    await abrir();

    expect(remover(2).disabled).toBe(true);
    expect(janela().getByText("Remova os anexos antes.")).toBeTruthy();
  });

  it("cobrança sem parcelas abre com Faltam ‹total›, para se consertar", async () => {
    await abrir({ ...cobranca("v", "BRL", []), amount: 1500 });

    expect(janela().queryByLabelText(/^Valor da parcela/)).toBeNull();
    expect(janela().getByText(`Faltam ${real(1500)}`)).toBeTruthy();
    expect(salvar().disabled).toBe(true);
  });

  it("Mudar o total com três casas avisa embaixo do campo e trava Salvar", async () => {
    await abrir();

    fireEvent.click(janela().getByRole("button", { name: "Mudar o total" }));
    fireEvent.change(janela().getByLabelText("Total"), { target: { value: "31.000,005" } });
    // A soma fecha em centavos: quem trava é só o valor digitado.
    fireEvent.change(valor(2), { target: { value: "15500,01" } });

    expect(janela().queryByText(/^(Faltam|Sobram)/)).toBeNull();
    expect(janela().getByText("Valor com mais de dois decimais.")).toBeTruthy();
    expect(salvar().disabled).toBe(true);
  });

  it("total acima do valor de tabela: a frase do banco, e Salvar desabilitado", async () => {
    await abrir({ ...renato(), list_amount: 31000 });

    fireEvent.click(janela().getByRole("button", { name: "Mudar o total" }));
    fireEvent.change(janela().getByLabelText("Total"), { target: { value: "32000" } });
    fireEvent.change(valor(2), { target: { value: "16500" } });

    expect(janela().getByText("O valor de tabela não pode ser menor que o valor cobrado")).toBeTruthy();
    expect(salvar().disabled).toBe(true);
  });
});

describe("Alterações", () => {
  const abrir = async () => {
    render(<Cobrancas personId="p1" />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Alterações de Cobrança a" }));
    await act(async () => {});
  };
  const janela = () => within(screen.getByRole("dialog"));

  it("sem rede, avisa que precisam de internet e não consulta", async () => {
    online(false);

    await abrir();

    expect(janela().getByText("Alterações precisam de internet.")).toBeTruthy();
    expect(alteracoesDaCobranca).not.toHaveBeenCalled();
  });

  it("com rede, lista data e hora, quem e o que mudou, com o número da parcela que veio do servidor", async () => {
    alteracoesDaCobranca.mockResolvedValue({
      alteracoes: [
        {
          id: "r2",
          receivable_id: "a",
          installment_id: "a-0",
          operation: "update",
          before: { paid_on: null },
          after: { paid_on: "2026-11-26" },
          changed_by: "u1",
          changed_by_email: "renato@duli.com",
          changed_at: "2026-11-26T15:00:00Z",
          seq: 2,
          quem: "Renato",
          // No aparelho, a-0 é a parcela 1; vale o que veio com o registro.
          numero: 3,
        },
      ],
      error: null,
    });

    await abrir();

    expect(alteracoesDaCobranca).toHaveBeenCalledWith(expect.anything(), "a");
    expect(janela().getByText("Renato deu baixa na parcela 3 em 26/11/2026")).toBeTruthy();
    expect(janela().getByText("26/11/2026, 12:00")).toBeTruthy();
  });
});
