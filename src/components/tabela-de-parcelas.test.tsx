import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { parseMoney } from "@/lib/numbers";
import { planoGerado, type LinhaDoPlano } from "@/lib/plano-de-parcelas";
import { formatarMoeda } from "@/lib/totals";

import { TabelaDeParcelas } from "./tabela-de-parcelas";

/**
 * A tabela das parcelas (spec §1, critérios 1 a 3): controlada pelo pai, que
 * guarda as linhas; aqui um pai mínimo faz esse papel.
 */

function Pai({
  inicio,
  total,
  moeda = "BRL",
  aoMudar,
}: {
  inicio: LinhaDoPlano[];
  total: number;
  moeda?: "BRL" | "USD";
  aoMudar?: (linhas: LinhaDoPlano[]) => void;
}) {
  const [linhas, setLinhas] = useState(inicio);
  return (
    <TabelaDeParcelas
      linhas={linhas}
      total={total}
      moeda={moeda}
      aoMudar={(ls) => {
        aoMudar?.(ls);
        setLinhas(ls);
      }}
    />
  );
}

const em2x = () => planoGerado(31000, 2, "2026-11-26", "pix");
const valor = (n: number) => screen.getByLabelText(`Valor da parcela ${n}`) as HTMLInputElement;
const digitar = (n: number, texto: string) => fireEvent.change(valor(n), { target: { value: texto } });
// O `Intl` separa "R$" do número com espaço duro; o `getByText` normaliza o
// texto da tela para espaço comum, mas não o que se procura.
const dinheiro = (v: number, moeda: "BRL" | "USD") => formatarMoeda(v, moeda).replace(/\s/g, " ");
const real = (v: number) => dinheiro(v, "BRL");

describe("TabelaDeParcelas", () => {
  it("soma fechada: Soma ‹soma› de ‹total› ✓, sem o link de ajuste", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    expect(screen.getByText(`Soma ${real(31000)} de ${real(31000)} ✓`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ajustar na última parcela" })).toBeNull();
  });

  it("16.000 na 1ª: Sobram R$ 500; Ajustar na última põe a 2ª em 15.000", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    digitar(1, "16000");
    expect(screen.getByText(`Sobram ${real(500)}`)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ajustar na última parcela" }));
    expect(parseMoney(valor(2).value)).toBe(15000);
    expect(screen.getByText(`Soma ${real(31000)} de ${real(31000)} ✓`)).toBeTruthy();
  });

  it("valor digitado do jeito brasileiro (Foco 1), e 16,000.00 não vira 16", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    digitar(1, "16.000");
    expect(screen.getByText(`Sobram ${real(500)}`)).toBeTruthy();
    digitar(1, "16.000,50");
    expect(screen.getByText(`Sobram ${real(500.5)}`)).toBeTruthy();
    digitar(1, "16000,5");
    expect(screen.getByText(`Sobram ${real(500.5)}`)).toBeTruthy();
    digitar(1, "16,000.00");
    expect(screen.getByText(`Sobram ${real(500)}`)).toBeTruthy();
  });

  it("trocar a forma da 2ª chama aoMudar com cartão", () => {
    const aoMudar = vi.fn();
    render(<Pai inicio={em2x()} total={31000} aoMudar={aoMudar} />);

    fireEvent.change(screen.getByLabelText("Forma da parcela 2"), { target: { value: "cartao" } });

    const linhas = aoMudar.mock.lastCall![0] as LinhaDoPlano[];
    expect(linhas.map((l) => l.method)).toEqual(["pix", "cartao"]);
  });

  it("× tira a linha; sem nenhuma, Faltam ‹total› (Foco 5)", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    fireEvent.click(screen.getByRole("button", { name: "Remover a parcela 2" }));
    expect(screen.queryByLabelText("Valor da parcela 2")).toBeNull();
    expect(screen.getByText(`Faltam ${real(15500)}`)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remover a parcela 1" }));
    expect(screen.getByText(`Faltam ${real(31000)}`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ajustar na última parcela" })).toBeNull();
  });

  it("+ Adicionar parcela vem com o que falta", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    digitar(2, "10000");
    fireEvent.click(screen.getByRole("button", { name: "+ Adicionar parcela" }));
    expect(parseMoney(valor(3).value)).toBe(5500);
    expect(screen.getByText(`Soma ${real(31000)} de ${real(31000)} ✓`)).toBeTruthy();
  });

  it("valor zero ou negativo: a frase na linha", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    digitar(2, "0");
    expect(screen.getByText("Informe um valor maior que zero.")).toBeTruthy();
    digitar(2, "-5");
    expect(screen.getByText("Informe um valor maior que zero.")).toBeTruthy();
  });

  it("em dólar, as frases saem em US$", () => {
    render(<Pai inicio={planoGerado(31000, 2, "2026-11-26", "pix")} total={31000} moeda="USD" />);

    expect(screen.getByText(`Soma ${dinheiro(31000, "USD")} de ${dinheiro(31000, "USD")} ✓`)).toBeTruthy();
    digitar(1, "16000");
    const frase = screen.getByText(`Sobram ${dinheiro(500, "USD")}`);
    expect(frase.textContent).toContain("US$");
  });

  it("linha paga: vencimento só leitura, Paga em ‹dd/mm›, × desabilitado com o motivo", () => {
    const [a, b] = em2x();
    render(
      <Pai
        inicio={[{ ...a, paga: true, paidOn: "2026-11-26" }, { ...b, temAnexo: true }]}
        total={31000}
      />,
    );

    expect(screen.queryByLabelText("Vencimento da parcela 1")).toBeNull();
    expect(screen.getByText("Paga em 26/11")).toBeTruthy();
    const removerPaga = screen.getByRole("button", { name: "Remover a parcela 1" }) as HTMLButtonElement;
    expect(removerPaga.disabled).toBe(true);
    expect(removerPaga.title).toBe("Desfaça a baixa antes de remover.");
    // O `title` de botão desabilitado não aparece no toque nem no teclado.
    expect(screen.getByText("Desfaça a baixa antes de remover.")).toBeTruthy();

    expect(screen.getByLabelText("Vencimento da parcela 2")).toBeTruthy();
    const removerComAnexo = screen.getByRole("button", { name: "Remover a parcela 2" }) as HTMLButtonElement;
    expect(removerComAnexo.disabled).toBe(true);
    expect(removerComAnexo.title).toBe("Remova os anexos antes.");
    expect(screen.getByText("Remova os anexos antes.")).toBeTruthy();
  });

  it("a linha da soma é anunciada a quem usa leitor de tela", () => {
    render(<Pai inicio={em2x()} total={31000} />);

    digitar(1, "16000");
    const frase = screen.getByText(`Sobram ${real(500)}`);
    expect(frase.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("sem nenhuma linha, nada de ✓, nem com total zero", () => {
    render(<Pai inicio={[]} total={0} />);

    expect(screen.queryByText(/✓/)).toBeNull();
    expect(screen.getByText("A cobrança precisa de ao menos uma parcela.")).toBeTruthy();
  });
});
