import { lookup } from "node:dns/promises";
import { lstatSync, realpathSync } from "node:fs";
import { isIP } from "node:net";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

import type { CanUseTool, HookCallback, HookJSONOutput, PermissionResult } from "@anthropic-ai/claude-agent-sdk";

/**
 * A cerca do Claude (D10): o que cada ferramenta pode tocar.
 *
 * Sem ela o Claude leria o disco inteiro da VPS, inclusive as credenciais do
 * plano, do rclone e a senha do robô. Ela roda duas vezes por chamada: no
 * gancho `PreToolUse`, que vale mesmo quando a ferramenta já foi aprovada por
 * modo ou regra, e de novo no `canUseTool`.
 *
 * `decidir` é pura e recebe a entrada já resolvida: caminhos pelo `realpath`,
 * nomes de host pelos endereços. Quem resolve é o adaptador (`criarCerca`),
 * que também recusa quando qualquer coisa lança — o padrão do SDK é deixar
 * passar quando o gancho falha.
 */

export type Limites = {
  /** Pasta real do cliente (o `realpath` do atalho `cliente`). */
  cliente: string;
  /** `<cliente>/_Claude`, sem resolver: se ela fosse um atalho para fora, a escrita cairia fora. */
  claude: string;
  /** Pastas reais das skills achadas na partida. */
  skills: string[];
  /** A pasta de trabalho da conversa (D9), o `cwd` da sessão. */
  cwd: string;
};

const recusa = (message: string): PermissionResult => ({ behavior: "deny", message });
const PERMITE: PermissionResult = { behavior: "allow" };

const dentro = (p: string, raiz: string) => p === raiz || p.startsWith(raiz + sep);
const abaixo = (p: string, raiz: string) => p.startsWith(raiz + sep);

/** Lê um campo de texto opcional. `invalido` quando veio, mas não é texto. */
function campo(e: Record<string, unknown>, k: string): { valor?: string; invalido?: true } {
  if (!(k in e) || e[k] === undefined) return {};
  return typeof e[k] === "string" ? { valor: e[k] as string } : { invalido: true };
}

function padraoPerigoso(padrao: string): boolean {
  // `{a,..}` também conta: as chaves expandem para um segmento `..`.
  return isAbsolute(padrao) || padrao.startsWith("~") || padrao.split(/[\\/{},]/).includes("..");
}

export function decidir(ferramenta: string, entrada: Record<string, unknown>, limites: Limites): PermissionResult {
  const podeLer = (p: string) => dentro(p, limites.cliente) || limites.skills.some((s) => dentro(p, s));

  switch (ferramenta) {
    case "Read": {
      const { valor } = campo(entrada, "file_path");
      if (!valor) return recusa("Leitura sem caminho de arquivo.");
      return podeLer(valor) ? PERMITE : recusa("Fora da pasta do cliente.");
    }

    case "Glob":
    case "Grep": {
      const caminho = campo(entrada, "path");
      if (caminho.invalido || caminho.valor === "") return recusa("Caminho de busca inválido.");
      // Sem `path`, a busca é no cwd da conversa, que só tem o atalho `cliente`.
      if (caminho.valor !== undefined && !podeLer(caminho.valor)) return recusa("Busca fora da pasta do cliente.");

      // No Grep o `pattern` é expressão regular, não caminho: quem filtra arquivo é o `glob`.
      const nomeDoPadrao = ferramenta === "Glob" ? "pattern" : "glob";
      const padrao = campo(entrada, nomeDoPadrao);
      if (padrao.invalido) return recusa("Padrão de busca inválido.");
      if (ferramenta === "Glob" && !padrao.valor) return recusa("Busca sem padrão.");
      if (padrao.valor && padraoPerigoso(padrao.valor)) return recusa("Padrão de busca fora da pasta do cliente.");
      return PERMITE;
    }

    case "Write":
    case "Edit": {
      const { valor } = campo(entrada, "file_path");
      if (!valor) return recusa("Escrita sem caminho de arquivo.");
      return abaixo(valor, limites.claude) ? PERMITE : recusa("Só é permitido escrever na pasta _Claude do cliente.");
    }

    case "WebFetch": {
      let url: URL;
      try {
        url = new URL(campo(entrada, "url").valor ?? "");
      } catch {
        return recusa("Endereço inválido.");
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") return recusa("Só endereços http e https.");
      const host = url.hostname.toLowerCase();
      if (host === "localhost" || host.endsWith(".localhost")) return recusa("Endereço interno.");
      const enderecos = entrada.enderecos;
      if (!Array.isArray(enderecos) || enderecos.length === 0 || !enderecos.every((x) => typeof x === "string")) {
        return recusa("Não consegui resolver o endereço.");
      }
      return enderecos.some(enderecoInterno) ? recusa("Endereço interno.") : PERMITE;
    }

    case "WebSearch":
    case "Skill":
    case "TodoWrite":
      return PERMITE;

    default:
      return recusa(`A ferramenta ${ferramenta || "(sem nome)"} não é permitida aqui.`);
  }
}

// ── Endereços ────────────────────────────────────────────────────────────────

function v4Interno(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number);
  return (
    a === 0 || // "esta rede", inclusive 0.0.0.0
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, inclusive o metadata da nuvem
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast, reservado e broadcast
  );
}

/** Os oito grupos de 16 bits de um IPv6, inclusive com IPv4 no fim (`::ffff:1.2.3.4`). */
function grupos(ip: string): number[] | null {
  let texto = ip.toLowerCase().split("%")[0];
  const v4 = texto.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const [a, b, c, d] = v4[1].split(".").map(Number);
    texto = texto.slice(0, -v4[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [esq, dir, ...resto] = texto.split("::");
  if (resto.length > 0) return null;
  const parte = (s: string | undefined) => (s ? s.split(":").map((h) => parseInt(h, 16)) : []);
  const e = parte(esq);
  const d = parte(dir);
  const zeros = dir === undefined ? 0 : 8 - e.length - d.length;
  const todos = [...e, ...Array(Math.max(zeros, 0)).fill(0), ...d];
  return todos.length === 8 && todos.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? todos : null;
}

function v6Interno(ip: string): boolean {
  const g = grupos(ip);
  if (!g) return true; // o que não se entende, não passa
  const v4embutido = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (g.slice(0, 5).every((n) => n === 0)) {
    // ::, ::1, ::a.b.c.d (compatível) e ::ffff:a.b.c.d (mapeado)
    if (g[5] === 0xffff) return v4Interno(v4embutido());
    return true;
  }
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)) return v4Interno(v4embutido()); // NAT64
  return (
    (g[0] & 0xfe00) === 0xfc00 || // ULA
    (g[0] & 0xffc0) === 0xfe80 || // link-local
    (g[0] & 0xffc0) === 0xfec0 || // site-local (obsoleto)
    (g[0] & 0xff00) === 0xff00 // multicast
  );
}

/** Loopback, privado, link-local, ULA, não especificado ou o que não se reconhece. */
export function enderecoInterno(ip: string): boolean {
  const limpo = ip.replace(/^\[|\]$/g, "");
  const tipo = isIP(limpo);
  if (tipo === 4) return v4Interno(limpo);
  if (tipo === 6) return v6Interno(limpo);
  return true;
}

// ── O adaptador ──────────────────────────────────────────────────────────────

/**
 * O caminho como o disco o vê: normalizado a partir do `cwd` da sessão (nunca
 * do processo) e com o `realpath` do ancestral mais fundo que existe, mais o
 * resto que ainda não existe. Assim `_Claude/sub/x.md` de um cliente sem
 * `_Claude` resolve, e um atalho no meio do caminho é seguido.
 *
 * A existência é pelo `lstat`: um atalho quebrado existe, e o `realpath` dele
 * lança — a escrita nele cairia onde ele aponta, então é recusa.
 */
export function resolver(caminho: string, cwd: string): string {
  let base = resolve(cwd, caminho);
  const resto: string[] = [];
  for (;;) {
    try {
      lstatSync(base);
      break;
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
    }
    const pai = dirname(base);
    if (pai === base) break;
    resto.unshift(basename(base));
    base = pai;
  }
  return join(realpathSync(base), ...resto);
}

export type Dependencias = {
  resolverCaminho?: (caminho: string, cwd: string) => string;
  resolverNome?: (host: string) => Promise<string[]>;
};

const dnsDeVerdade = async (host: string) => (await lookup(host, { all: true })).map((x) => x.address);

/** Os limites de uma conversa, com o atalho `cliente` e as skills já resolvidos. */
export function montarLimites(cwd: string, skills: string[], resolverCaminho = resolver): Limites {
  const real = resolverCaminho(cwd, cwd);
  const cliente = resolverCaminho(join(real, "cliente"), real);
  return { cwd: real, cliente, claude: join(cliente, "_Claude"), skills: skills.map((s) => resolverCaminho(s, s)) };
}

const CAMPOS_DE_CAMINHO: Record<string, string> = { Read: "file_path", Write: "file_path", Edit: "file_path", Glob: "path", Grep: "path" };

async function prepararEntrada(
  ferramenta: string,
  entrada: Record<string, unknown>,
  cwd: string,
  deps: Required<Dependencias>,
): Promise<Record<string, unknown>> {
  const pronta = { ...entrada };
  const k = CAMPOS_DE_CAMINHO[ferramenta];
  if (k && typeof pronta[k] === "string" && pronta[k] !== "") pronta[k] = deps.resolverCaminho(pronta[k] as string, cwd);

  if (ferramenta === "WebFetch" && typeof entrada.url === "string") {
    try {
      const host = new URL(entrada.url).hostname.replace(/^\[|\]$/g, "");
      pronta.enderecos = isIP(host) ? [host] : await deps.resolverNome(host);
    } catch {
      delete pronta.enderecos; // a decidir recusa: "Não consegui resolver o endereço."
    }
  }
  return pronta;
}

const negar = (motivo: string): HookJSONOutput => ({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: motivo },
});

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export function criarCerca(limites: Limites, dependencias: Dependencias = {}) {
  const deps: Required<Dependencias> = {
    resolverCaminho: dependencias.resolverCaminho ?? resolver,
    resolverNome: dependencias.resolverNome ?? dnsDeVerdade,
  };

  async function avaliar(ferramenta: string, entrada: unknown): Promise<PermissionResult> {
    try {
      if (!ehObjeto(entrada)) return recusa("Entrada da ferramenta inválida.");
      return decidir(ferramenta, await prepararEntrada(ferramenta, entrada, limites.cwd, deps), limites);
    } catch {
      return recusa("Não consegui conferir o caminho; recusado por segurança.");
    }
  }

  /** O gancho só recusa. O que ele deixa passar, o `canUseTool` confere de novo. */
  const gancho: HookCallback = async (input) => {
    try {
      const i = input as { tool_name?: unknown; tool_input?: unknown };
      const d = await avaliar(typeof i.tool_name === "string" ? i.tool_name : "", i.tool_input);
      return d.behavior === "allow" ? {} : negar(d.message);
    } catch {
      return negar("A cerca falhou; recusado por segurança.");
    }
  };

  const canUseTool: CanUseTool = async (ferramenta, entrada) => {
    const d = await avaliar(ferramenta, entrada);
    return d.behavior === "allow" ? { behavior: "allow", updatedInput: entrada } : d;
  };

  return { avaliar, gancho, canUseTool };
}
