import { describe, expect, it } from "vitest";

import { semAcento } from "./texto";

describe("semAcento", () => {
  it("tira acento e cedilha e mantém o resto, inclusive maiúsculas", () => {
    expect(semAcento("José Conceição · EB-2")).toBe("Jose Conceicao · EB-2");
  });
});
