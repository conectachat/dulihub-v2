import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { esquecerUsuarioLocal, usuarioLocal } from "@/lib/local/usuario";

let quem = "ana";
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: quem } } }, error: null }) },
  }),
}));
vi.mock("@/features/auth/actions", () => ({ signIn: vi.fn() }));
const { LoginForm } = await import("./login-form");

afterEach(cleanup);

it("passar pela tela de entrada faz o aparelho perguntar de novo de quem é", async () => {
  esquecerUsuarioLocal();
  expect((await usuarioLocal()).userId).toBe("ana");
  render(<LoginForm />);
  quem = "bia";
  expect((await usuarioLocal()).userId).toBe("bia");
});
