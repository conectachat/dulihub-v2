import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Cobranca } from "@/features/financeiro/consultas-locais";
import { criarCobranca, editarParcelas } from "@/features/financeiro/escritas-locais";
import { gravou } from "@/lib/action-state";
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
