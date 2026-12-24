import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { IndicadorDeEstado } from "./observacoes";

afterEach(cleanup);

it("recusa definitiva não promete nova tentativa nem parece salvo", () => {
  render(<IndicadorDeEstado estado="recusado" />);
  const texto = document.body.textContent!;
  expect(texto).toContain("Não está salvando");
  expect(texto).not.toContain("tentando de novo");
  expect(texto).not.toContain("Salvo");
});
