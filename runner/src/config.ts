import { join } from "node:path";

/**
 * Configuração do serviço, lida do ambiente que o systemd carrega de
 * `~/.config/dulihub-conversas/ambiente` (D14).
 *
 * A trava contra a API paga vem antes de tudo: com chave de API, token avulso,
 * Bedrock, Vertex ou outro endereço da API no ambiente, o Claude Code cobraria
 * fora da assinatura. O serviço não sobe, em vez de descobrir na fatura. A
 * variável conta mesmo vazia: quem a pôs ali quis dizer alguma coisa.
 */

export type Config = {
  supabaseUrl: string;
  supabaseKey: string;
  roboEmail: string;
  roboSenha: string;
  /** Raiz do espelho do OneDrive, onde ficam as quatro pastas de status. */
  espelho: string;
  /** Onde moram as pastas das conversas (D9) e o plugin das skills. */
  trabalho: string;
  /** Vai no sinal de vida, para a tela saber qual versão está no ar. */
  versao: string;
};

type Ambiente = Record<string, string | undefined>;

const PROIBIDAS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "ANTHROPIC_BASE_URL",
] as const;

const OBRIGATORIAS = ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "ROBO_EMAIL", "ROBO_SENHA"] as const;

export function lerConfig(env: Ambiente): Config {
  for (const nome of PROIBIDAS) {
    if (env[nome] !== undefined) {
      throw new Error(`${nome} no ambiente: o serviço não inicia, para nunca cobrar pela API paga.`);
    }
  }

  const faltam: string[] = OBRIGATORIAS.filter((nome) => !env[nome]);
  const home = env.HOME;
  if (!home && (!env.ESPELHO || !env.TRABALHO)) faltam.push("HOME");
  if (faltam.length > 0) throw new Error(faltam.map((nome) => `Falta ${nome}.`).join(" "));

  return {
    supabaseUrl: env.SUPABASE_URL!,
    supabaseKey: env.SUPABASE_PUBLISHABLE_KEY!,
    roboEmail: env.ROBO_EMAIL!,
    roboSenha: env.ROBO_SENHA!,
    espelho: env.ESPELHO || join(home!, "projetos/clientes-duli/Clientes"),
    trabalho: env.TRABALHO || join(home!, ".local/share/dulihub-conversas"),
    versao: env.VERSAO || "dev",
  };
}

const SEGREDO = /^(ROBO_|SUPABASE_)/;

/**
 * O ambiente que vai ao Claude (D12). A opção `env` do `query()` substitui o
 * ambiente inteiro, então a senha do robô e a chave do Supabase saem aqui; o
 * `HOME` e o `PATH` ficam, porque sem eles o login do plano some.
 */
export function semSegredos(env: Ambiente): Record<string, string> {
  const fora: Record<string, string> = {};
  for (const [nome, valor] of Object.entries(env)) {
    if (valor !== undefined && !SEGREDO.test(nome)) fora[nome] = valor;
  }
  return fora;
}
