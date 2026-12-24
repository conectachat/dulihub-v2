import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { PreToolUseHookInput } from "@anthropic-ai/claude-agent-sdk";

import { criarCerca, decidir, montarLimites, resolver, type Limites } from "./cerca";

/*
 * Nada aqui toca a home de verdade: a "home" é uma pasta temporária, com
 * arquivos falsos nos mesmos lugares das credenciais. Os testes da `decidir`
 * pura usam só texto de caminho, sem abrir nada.
 */

describe("decidir (pura, caminhos já resolvidos)", () => {
  const L: Limites = {
    cwd: "/t/conversas/c1",
    cliente: "/e/1. Em Andamento/Fulano",
    claude: "/e/1. Em Andamento/Fulano/_Claude",
    skills: ["/h/.claude/skills/synced/id/vera-niw-evaluate"],
  };
  const permite = (f: string, e: Record<string, unknown>) => expect(decidir(f, e, L).behavior).toBe("allow");
  const recusa = (f: string, e: Record<string, unknown>) => {
    const r = decidir(f, e, L);
    expect(r.behavior).toBe("deny");
    if (r.behavior === "deny") expect(r.message).toMatch(/\p{L}/u);
  };

  it("Read dentro do cliente → allow; fora → deny", () => {
    permite("Read", { file_path: "/e/1. Em Andamento/Fulano/a.pdf" });
    permite("Read", { file_path: "/e/1. Em Andamento/Fulano/_Claude/x.md" });
    recusa("Read", { file_path: "/e/1. Em Andamento/Outro/x.pdf" });
    recusa("Read", { file_path: "/e/1. Em Andamento/Fulano-falso/x.pdf" });
    recusa("Read", { file_path: "/home/plural/.claude/.credentials.json" });
    recusa("Read", { file_path: "/home/plural/.config/rclone/rclone.conf" });
    recusa("Read", { file_path: "/home/plural/.config/dulihub-conversas/ambiente" });
  });

  it("Read de skill → allow; da ~/.claude inteira → deny", () => {
    permite("Read", { file_path: "/h/.claude/skills/synced/id/vera-niw-evaluate/SKILL.md" });
    recusa("Read", { file_path: "/h/.claude/skills/synced/id/outra/SKILL.md" });
    recusa("Read", { file_path: "/h/.claude/.credentials.json" });
  });

  it("Read sem caminho, ou com caminho que não é texto → deny", () => {
    recusa("Read", {});
    recusa("Read", { file_path: 42 });
  });

  it("Glob e Grep sem path → allow (valem como o cwd da conversa)", () => {
    permite("Glob", { pattern: "**/*.pdf" });
    permite("Glob", { pattern: "**/*.{pdf,docx}" });
    permite("Grep", { pattern: "Prong" });
  });

  it("Glob e Grep com path no cliente → allow; fora → deny", () => {
    permite("Glob", { pattern: "**/*.pdf", path: "/e/1. Em Andamento/Fulano" });
    permite("Grep", { pattern: "Prong", path: "/e/1. Em Andamento/Fulano/_Claude" });
    recusa("Glob", { pattern: "**/*", path: "/e" });
    recusa("Grep", { pattern: "x", path: "/home/plural" });
    recusa("Grep", { pattern: "x", path: 7 });
    recusa("Glob", { pattern: "x", path: null });
  });

  it("Glob com pattern absoluto, com .. ou com ~ → deny", () => {
    recusa("Glob", { pattern: "/home/plural/projetos/clientes-duli/Clientes/**" });
    recusa("Glob", { pattern: "../**" });
    recusa("Glob", { pattern: "cliente/../../**" });
    recusa("Glob", { pattern: "cliente\\..\\x" });
    recusa("Glob", { pattern: "~/.claude/**" });
    recusa("Glob", { pattern: "{..,x}/*" });
    recusa("Glob", { pattern: "cliente/{a,..}/**" });
    recusa("Glob", {});
  });

  it("Grep: o glob é verificado, o pattern (expressão regular) não", () => {
    recusa("Grep", { pattern: "x", glob: "../**" });
    recusa("Grep", { pattern: "x", glob: "/etc/*" });
    permite("Grep", { pattern: "Prong I.." });
    permite("Grep", { pattern: "../..", glob: "*.md" });
  });

  it("Write e Edit só dentro de _Claude", () => {
    permite("Write", { file_path: "/e/1. Em Andamento/Fulano/_Claude/x.md", content: "" });
    permite("Write", { file_path: "/e/1. Em Andamento/Fulano/_Claude/sub/x.md", content: "" });
    permite("Edit", { file_path: "/e/1. Em Andamento/Fulano/_Claude/x.md" });
    recusa("Write", { file_path: "/e/1. Em Andamento/Fulano/x.md", content: "" });
    recusa("Write", { file_path: "/e/1. Em Andamento/Fulano/_Claude", content: "" });
    recusa("Write", { file_path: "/e/1. Em Andamento/Fulano/_Claude-falso/x.md", content: "" });
    recusa("Edit", { file_path: "/e/1. Em Andamento/Fulano/a.pdf" });
    recusa("Write", { content: "" });
  });

  it("WebFetch: só http(s) e só com todos os endereços públicos", () => {
    permite("WebFetch", { url: "https://www.uscis.gov/", enderecos: ["23.0.0.1"] });
    recusa("WebFetch", { url: "https://www.uscis.gov/", enderecos: ["23.0.0.1", "10.0.0.1"] });
    recusa("WebFetch", { url: "https://www.uscis.gov/", enderecos: [] });
    recusa("WebFetch", { url: "https://www.uscis.gov/" });
    recusa("WebFetch", { url: "file:///etc/hostname", enderecos: ["23.0.0.1"] });
    recusa("WebFetch", { url: "ftp://exemplo.com/x", enderecos: ["23.0.0.1"] });
    recusa("WebFetch", { url: "não é url", enderecos: ["23.0.0.1"] });
  });

  it("WebSearch, Skill e TodoWrite → allow", () => {
    permite("WebSearch", { query: "EB-2 NIW" });
    permite("Skill", { skill: "duli:vera-niw-evaluate" });
    permite("TodoWrite", { todos: [] });
  });

  it("Bash, Agent, Task, NotebookEdit, mcp__* e desconhecida → deny", () => {
    for (const f of ["Bash", "Agent", "Task", "NotebookEdit", "mcp__qualquer__coisa", "Inventada", ""]) recusa(f, {});
  });
});

describe("a cerca de verdade (resolve pelo realpath, num diretório temporário)", () => {
  let raiz: string;
  let home: string;
  let cwd: string;
  let fulano: string;
  let beltranoCwd: string;
  let pluginSkill: string;
  let cerca: ReturnType<typeof criarCerca>;
  let cercaBeltrano: ReturnType<typeof criarCerca>;

  const DNS: Record<string, string[]> = {
    localhost: ["127.0.0.1", "::1"],
    "localtest.me": ["127.0.0.1"],
    "127.0.0.1.nip.io": ["127.0.0.1"],
    "www.uscis.gov": ["23.215.0.1", "2600:1408:ec00::1"],
    "misto.exemplo": ["23.215.0.1", "192.168.0.10"],
  };
  const resolverNome = async (host: string) => {
    const r = DNS[host];
    if (!r) throw new Error(`ENOTFOUND ${host}`);
    return r;
  };

  beforeAll(() => {
    raiz = realpathSync(mkdtempSync(join(tmpdir(), "cerca-")));
    home = join(raiz, "home");
    for (const d of [".claude", ".config/rclone", ".config/dulihub-conversas"]) mkdirSync(join(home, d), { recursive: true });
    writeFileSync(join(home, ".claude/.credentials.json"), "falso");
    writeFileSync(join(home, ".config/rclone/rclone.conf"), "falso");
    writeFileSync(join(home, ".config/dulihub-conversas/ambiente"), "falso");

    const skill = join(home, ".claude/skills/synced/id/vera-niw-evaluate");
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), "# skill");
    mkdirSync(join(raiz, "plugin-duli/skills"), { recursive: true });
    pluginSkill = join(raiz, "plugin-duli/skills/vera-niw-evaluate");
    symlinkSync(skill, pluginSkill);

    const status = join(raiz, "espelho/1. Em Andamento");
    fulano = join(status, "Fulano");
    mkdirSync(join(fulano, "_Claude"), { recursive: true });
    writeFileSync(join(fulano, "a.pdf"), "original");
    symlinkSync(join(home, ".config"), join(fulano, "atalho-fora"));
    symlinkSync(join(raiz, "fora/novo.md"), join(fulano, "_Claude/quebrado.md"));
    mkdirSync(join(status, "Outro"));
    writeFileSync(join(status, "Outro/x.pdf"), "de outro cliente");
    mkdirSync(join(status, "Beltrano")); // sem _Claude

    cwd = join(raiz, "trabalho/conversas/c1");
    mkdirSync(cwd, { recursive: true });
    symlinkSync(fulano, join(cwd, "cliente"));
    beltranoCwd = join(raiz, "trabalho/conversas/c2");
    mkdirSync(beltranoCwd, { recursive: true });
    symlinkSync(join(status, "Beltrano"), join(beltranoCwd, "cliente"));

    cerca = criarCerca(montarLimites(cwd, [skill]), { resolverNome });
    cercaBeltrano = criarCerca(montarLimites(beltranoCwd, [skill]), { resolverNome });
  });

  afterAll(() => rmSync(raiz, { recursive: true, force: true }));

  const comportamento = async (c: ReturnType<typeof criarCerca>, f: string, e: Record<string, unknown>) =>
    (await c.avaliar(f, e)).behavior;

  it("montarLimites resolve o atalho cliente para a pasta real", () => {
    const l = montarLimites(cwd, []);
    expect(l.cliente).toBe(fulano);
    expect(l.claude).toBe(join(fulano, "_Claude"));
    expect(l.cwd).toBe(cwd);
  });

  it("resolver: relativo ao cwd da sessão, pelo atalho, com o resto inexistente acrescentado", () => {
    expect(resolver("cliente/a.pdf", cwd)).toBe(join(fulano, "a.pdf"));
    expect(resolver("cliente/_Claude/sub/x/y.md", cwd)).toBe(join(fulano, "_Claude/sub/x/y.md"));
    expect(resolver(join(cwd, "cliente/_Claude/../x.md"), cwd)).toBe(join(fulano, "x.md"));
  });

  it("Read dentro do cliente, pelo atalho e pelo caminho real → allow", async () => {
    expect(await comportamento(cerca, "Read", { file_path: join(cwd, "cliente/a.pdf") })).toBe("allow");
    expect(await comportamento(cerca, "Read", { file_path: "cliente/a.pdf" })).toBe("allow");
    expect(await comportamento(cerca, "Read", { file_path: join(fulano, "a.pdf") })).toBe("allow");
  });

  it("Read de ../outro-cliente → deny", async () => {
    expect(await comportamento(cerca, "Read", { file_path: join(cwd, "cliente/../Outro/x.pdf") })).toBe("deny");
    expect(await comportamento(cerca, "Read", { file_path: join(fulano, "../Outro/x.pdf") })).toBe("deny");
  });

  it("Read das credenciais, do rclone e do arquivo de ambiente → deny", async () => {
    for (const p of [".claude/.credentials.json", ".config/rclone/rclone.conf", ".config/dulihub-conversas/ambiente"]) {
      expect(await comportamento(cerca, "Read", { file_path: join(home, p) })).toBe("deny");
    }
  });

  it("atalho dentro do cliente apontando para fora → deny", async () => {
    expect(await comportamento(cerca, "Read", { file_path: join(cwd, "cliente/atalho-fora/rclone/rclone.conf") })).toBe(
      "deny",
    );
    expect(await comportamento(cerca, "Glob", { pattern: "**", path: join(cwd, "cliente/atalho-fora") })).toBe("deny");
  });

  it("arquivo de uma pasta de skill, pelo link do plugin → allow", async () => {
    expect(await comportamento(cerca, "Read", { file_path: join(pluginSkill, "SKILL.md") })).toBe("allow");
  });

  it("Glob e Grep sem path → allow; com path “cliente” → allow", async () => {
    expect(await comportamento(cerca, "Glob", { pattern: "**/*.pdf" })).toBe("allow");
    expect(await comportamento(cerca, "Grep", { pattern: "Prong I.." })).toBe("allow");
    expect(await comportamento(cerca, "Glob", { pattern: "**/*.pdf", path: "cliente" })).toBe("allow");
    expect(await comportamento(cerca, "Grep", { pattern: "x", path: join(cwd, "cliente") })).toBe("allow");
  });

  it("Glob com pattern absoluto ou com .. e Grep com glob ../** → deny", async () => {
    expect(await comportamento(cerca, "Glob", { pattern: join(raiz, "espelho/**") })).toBe("deny");
    expect(await comportamento(cerca, "Glob", { pattern: "cliente/../**" })).toBe("deny");
    expect(await comportamento(cerca, "Grep", { pattern: "x", glob: "../**" })).toBe("deny");
  });

  it("Write em cliente/_Claude/x.md → allow; em cliente/x.md e cliente/_Claude/../x.md → deny", async () => {
    expect(await comportamento(cerca, "Write", { file_path: join(cwd, "cliente/_Claude/x.md"), content: "" })).toBe(
      "allow",
    );
    expect(await comportamento(cerca, "Write", { file_path: join(cwd, "cliente/x.md"), content: "" })).toBe("deny");
    expect(
      await comportamento(cerca, "Write", { file_path: join(cwd, "cliente/_Claude/../x.md"), content: "" }),
    ).toBe("deny");
  });

  it("Write em cliente/_Claude/sub/x.md com a _Claude ainda inexistente → allow", async () => {
    expect(
      await comportamento(cercaBeltrano, "Write", { file_path: join(beltranoCwd, "cliente/_Claude/sub/x.md"), content: "" }),
    ).toBe("allow");
  });

  it("Write num atalho quebrado dentro da _Claude apontando para fora → deny", async () => {
    expect(
      await comportamento(cerca, "Write", { file_path: join(cwd, "cliente/_Claude/quebrado.md"), content: "" }),
    ).toBe("deny");
  });

  it("Edit de um original → deny", async () => {
    expect(
      await comportamento(cerca, "Edit", { file_path: join(cwd, "cliente/a.pdf"), old_string: "a", new_string: "b" }),
    ).toBe("deny");
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1",
    "http://10.0.0.1",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]",
    "http://[::ffff:127.0.0.1]",
    "http://0.0.0.0",
    "http://2130706433",
    "http://0177.0.0.1",
    "http://localtest.me",
    "http://127.0.0.1.nip.io/",
    "http://misto.exemplo/",
    "http://[fe80::1]/",
    "http://[fd00::1]/",
    "http://[64:ff9b::7f00:1]/",
    "http://100.64.0.1/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://nao-existe.exemplo/",
    "file:///etc/hostname",
    "ftp://ftp.exemplo.com/x",
  ])("WebFetch %s → deny", async (url) => {
    expect(await comportamento(cerca, "WebFetch", { url, prompt: "x" })).toBe("deny");
  });

  it("WebFetch de uma URL pública → allow", async () => {
    expect(await comportamento(cerca, "WebFetch", { url: "https://www.uscis.gov/eb-2", prompt: "x" })).toBe("allow");
    expect(await comportamento(cerca, "WebFetch", { url: "http://23.215.0.1/", prompt: "x" })).toBe("allow");
  });

  it("WebFetch: resolvedor que lança → deny", async () => {
    const c = criarCerca(montarLimites(cwd, []), {
      resolverNome: async () => {
        throw new Error("sem rede");
      },
    });
    expect(await comportamento(c, "WebFetch", { url: "https://www.uscis.gov/", prompt: "x" })).toBe("deny");
  });

  it("resolvedor de caminho que lança → deny", async () => {
    const c = criarCerca(montarLimites(cwd, []), {
      resolverCaminho: () => {
        throw new Error("EACCES");
      },
    });
    expect(await comportamento(c, "Read", { file_path: join(cwd, "cliente/a.pdf") })).toBe("deny");
  });

  it("WebSearch → allow; Bash, Agent e mcp__* → deny", async () => {
    expect(await comportamento(cerca, "WebSearch", { query: "x" })).toBe("allow");
    for (const f of ["Bash", "Agent", "mcp__qualquer__coisa", "Desconhecida"]) {
      expect(await comportamento(cerca, f, { command: "cat /etc/passwd" })).toBe("deny");
    }
  });

  const doGancho = (tool_name: string, tool_input: unknown): PreToolUseHookInput => ({
    hook_event_name: "PreToolUse",
    session_id: "s",
    transcript_path: "/dev/null",
    cwd,
    tool_name,
    tool_input,
    tool_use_id: "toolu_1",
  });
  const sinal = { signal: new AbortController().signal };

  it("o gancho recusa com a forma do PreToolUse", async () => {
    const saida = await cerca.gancho(doGancho("Read", { file_path: join(home, ".claude/.credentials.json") }), "toolu_1", sinal);
    expect(saida).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: expect.any(String),
      },
    });
  });

  it("o gancho deixa seguir o permitido, sem aprovar por conta própria (o canUseTool confere de novo)", async () => {
    expect(await cerca.gancho(doGancho("Read", { file_path: join(cwd, "cliente/a.pdf") }), "toolu_1", sinal)).toEqual({});
  });

  it("o gancho recusa file_path que não é texto e entrada que não é objeto", async () => {
    for (const entrada of [{ file_path: 1 }, { file_path: ["a"] }, null, "Read", 3]) {
      const saida = await cerca.gancho(doGancho("Read", entrada), "toolu_1", sinal);
      expect(saida).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
    }
  });

  it("o gancho com resolvedor que lança → deny, sem exceção", async () => {
    const c = criarCerca(montarLimites(cwd, []), {
      resolverCaminho: () => {
        throw new Error("falhou");
      },
    });
    const saida = await c.gancho(doGancho("Read", { file_path: "cliente/a.pdf" }), "toolu_1", sinal);
    expect(saida).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  });

  it("o canUseTool devolve a entrada original no allow e a mensagem no deny", async () => {
    const opcoes = { ...sinal, toolUseID: "toolu_1", requestId: "r1" };
    const entrada = { file_path: join(cwd, "cliente/_Claude/x.md"), content: "oi" };
    expect(await cerca.canUseTool("Write", entrada, opcoes)).toEqual({ behavior: "allow", updatedInput: entrada });
    const r = await cerca.canUseTool("Write", { file_path: join(cwd, "cliente/a.pdf"), content: "" }, opcoes);
    expect(r).toEqual({ behavior: "deny", message: expect.any(String) });
  });
});
