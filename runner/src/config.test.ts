import { describe, expect, it } from "bun:test";

import { lerConfig, semSegredos } from "./config";

const BASE = {
  HOME: "/home/fulano",
  SUPABASE_URL: "https://exemplo.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  ROBO_EMAIL: "robo@exemplo.com",
  ROBO_SENHA: "senha",
};

describe("lerConfig", () => {
  it("lê as variáveis e usa os padrões do espelho e da pasta de trabalho", () => {
    expect(lerConfig(BASE)).toEqual({
      supabaseUrl: "https://exemplo.supabase.co",
      supabaseKey: "sb_publishable_x",
      roboEmail: "robo@exemplo.com",
      roboSenha: "senha",
      espelho: "/home/fulano/projetos/clientes-duli/Clientes",
      trabalho: "/home/fulano/.local/share/dulihub-conversas",
      versao: "dev",
    });
  });

  it("aceita espelho, pasta de trabalho e versão vindos do ambiente", () => {
    const c = lerConfig({ ...BASE, ESPELHO: "/tmp/e", TRABALHO: "/tmp/t", VERSAO: "abc123" });
    expect([c.espelho, c.trabalho, c.versao]).toEqual(["/tmp/e", "/tmp/t", "abc123"]);
  });

  it("com chave de API no ambiente, não inicia", () => {
    expect(() => lerConfig({ ...BASE, ANTHROPIC_API_KEY: "sk-ant" })).toThrow(
      "ANTHROPIC_API_KEY no ambiente: o serviço não inicia, para nunca cobrar pela API paga.",
    );
    expect(() => lerConfig({ ...BASE, ANTHROPIC_AUTH_TOKEN: "x" })).toThrow(
      "ANTHROPIC_AUTH_TOKEN no ambiente: o serviço não inicia, para nunca cobrar pela API paga.",
    );
  });

  it("com Bedrock, Vertex ou outro endereço da API, não inicia (D16)", () => {
    for (const nome of ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "ANTHROPIC_BASE_URL"]) {
      expect(() => lerConfig({ ...BASE, [nome]: "1" })).toThrow(`${nome} no ambiente: o serviço não inicia`);
    }
  });

  it("a trava vale mesmo com a variável vazia", () => {
    expect(() => lerConfig({ ...BASE, ANTHROPIC_API_KEY: "" })).toThrow("ANTHROPIC_API_KEY no ambiente");
  });

  it("sem ROBO_SENHA → “Falta ROBO_SENHA.”", () => {
    const { ROBO_SENHA: _, ...sem } = BASE;
    expect(() => lerConfig(sem)).toThrow("Falta ROBO_SENHA.");
  });

  it("aponta cada variável que falta, e vazia conta como faltando", () => {
    expect(() => lerConfig({ HOME: "/h", SUPABASE_URL: "" })).toThrow(
      "Falta SUPABASE_URL. Falta SUPABASE_PUBLISHABLE_KEY. Falta ROBO_EMAIL. Falta ROBO_SENHA.",
    );
  });

  it("sem HOME e sem espelho ou trabalho explícitos, não adivinha", () => {
    const { HOME: _, ...sem } = BASE;
    expect(() => lerConfig(sem)).toThrow("Falta HOME.");
  });
});

describe("semSegredos", () => {
  it("tira ROBO_* e SUPABASE_* e mantém HOME e PATH", () => {
    expect(
      semSegredos({ ...BASE, PATH: "/usr/bin", LANG: "pt_BR.UTF-8", VAZIA: undefined }),
    ).toEqual({ HOME: "/home/fulano", PATH: "/usr/bin", LANG: "pt_BR.UTF-8" });
  });
});
