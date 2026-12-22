import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { montarPlugin } from "./plugin";

let raiz: string;
let sincronizadas: string;
let destino: string;

const skill = (conta: string, nome: string, comSkillMd = true) => {
  const d = join(sincronizadas, conta, nome);
  mkdirSync(d, { recursive: true });
  if (comSkillMd) writeFileSync(join(d, "SKILL.md"), `# ${nome}`);
  return d;
};

beforeEach(() => {
  raiz = realpathSync(mkdtempSync(join(tmpdir(), "plugin-")));
  sincronizadas = join(raiz, "home", ".claude", "skills", "synced");
  destino = join(raiz, "trabalho", "plugin-duli");
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

describe("montarPlugin", () => {
  it("monta o manifesto e um link para cada skill com SKILL.md", () => {
    const a = skill("conta1", "vera-niw-evaluate");
    const b = skill("conta1", "evidence-intake");
    skill("conta1", "sem-skill-md", false);

    const pastas = montarPlugin(destino, sincronizadas);

    const manifesto = JSON.parse(readFileSync(join(destino, ".claude-plugin", "plugin.json"), "utf8"));
    expect(manifesto.name).toBe("duli");
    expect(readdirSync(join(destino, "skills")).sort()).toEqual(["evidence-intake", "vera-niw-evaluate"]);
    expect(readlinkSync(join(destino, "skills", "vera-niw-evaluate"))).toBe(a);
    expect(pastas.sort()).toEqual([b, a].sort());
  });

  it("refazer tira a skill que sumiu", () => {
    skill("conta1", "velha");
    montarPlugin(destino, sincronizadas);
    rmSync(join(sincronizadas, "conta1", "velha"), { recursive: true });
    skill("conta1", "nova");

    const pastas = montarPlugin(destino, sincronizadas);

    expect(readdirSync(join(destino, "skills"))).toEqual(["nova"]);
    expect(pastas).toEqual([join(sincronizadas, "conta1", "nova")]);
  });

  it("mesmo nome em duas contas: entra uma vez só", () => {
    skill("conta1", "docx");
    skill("conta2", "docx");
    const pastas = montarPlugin(destino, sincronizadas);
    expect(readdirSync(join(destino, "skills"))).toEqual(["docx"]);
    expect(pastas).toHaveLength(1);
  });

  it("sem pasta sincronizada: plugin vazio, sem lançar", () => {
    expect(montarPlugin(destino, join(raiz, "nao-existe"))).toEqual([]);
    expect(existsSync(join(destino, ".claude-plugin", "plugin.json"))).toBe(true);
    expect(readdirSync(join(destino, "skills"))).toEqual([]);
  });
});
