import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TextoDoClaude } from "./texto-do-claude";

/**
 * A resposta do Claude vem em Markdown. A tela mostra a formatação, não os
 * asteriscos — e nunca HTML cru: o texto vem de arquivos de cliente que o
 * Claude leu, então é tratado como desconhecido.
 */
describe("TextoDoClaude", () => {
  it("negrito vira negrito, sem os asteriscos", () => {
    const { container } = render(<TextoDoClaude texto="O ponto fraco é o **Prong II**." />);
    expect(container.querySelector("strong")?.textContent).toBe("Prong II");
    expect(container.textContent).not.toContain("**");
  });

  it("título vira título, sem o ##", () => {
    render(<TextoDoClaude texto={"## Onde o caso está\n\ntexto"} />);
    expect(screen.getByRole("heading", { name: "Onde o caso está" })).toBeTruthy();
  });

  it("lista vira lista", () => {
    const { container } = render(<TextoDoClaude texto={"- um\n- dois"} />);
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });

  it("código entre crases vira código", () => {
    const { container } = render(<TextoDoClaude texto="em `cliente/Projeto/x.md`" />);
    expect(container.querySelector("code")?.textContent).toBe("cliente/Projeto/x.md");
  });

  it("HTML no texto não vira elemento", () => {
    const { container } = render(
      <TextoDoClaude texto={'<script>alert(1)</script> <img src=x onerror="alert(1)"> <b>oi</b>'} />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });

  it("link javascript: não é clicável; link https abre em outra aba", () => {
    const { container } = render(
      <TextoDoClaude texto="[mau](javascript:alert(1)) e [bom](https://www.uscis.gov)" />,
    );
    const links = [...container.querySelectorAll("a")];
    expect(links.some((a) => (a.getAttribute("href") ?? "").startsWith("javascript"))).toBe(false);
    const bom = links.find((a) => a.textContent === "bom");
    expect(bom?.getAttribute("href")).toBe("https://www.uscis.gov");
    expect(bom?.getAttribute("target")).toBe("_blank");
    expect(bom?.getAttribute("rel")).toContain("noopener");
  });

  it("texto pela metade, enquanto chega, não quebra", () => {
    expect(() => render(<TextoDoClaude texto={"**Pronto:\n- **Seção"} />)).not.toThrow();
  });
});
