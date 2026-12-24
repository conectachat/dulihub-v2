import { join } from "node:path";

import type { BancoDoServico, Pergunta } from "./banco";
import type { Limites } from "./cerca";
import { SemAssinatura, type Pedido, type Resultado } from "./claude";
import { semSegredos } from "./config";
import { acharPasta, pastaDaConversa, type Listagens } from "./pasta";

export type { Pergunta };

/**
 * Uma pergunta, do começo ao fim. Ela chega já `running` (a reserva da D15).
 *
 * 1. valida o nome e acha a pasta — erro aqui não chama o Claude;
 * 2. aponta o atalho `cliente` da pasta fixa da conversa (D9);
 * 3. a resposta nasce `assistant/running`;
 * 4. roda o Claude, gravando o texto no máximo a cada 1 s e a sessão quando
 *    chega; sessão que não retoma recomeça (D17);
 * 5. a resposta termina `done` ou `error`, e a pergunta vira `done`;
 * 6. dispara o sincronizador (D13), se o Claude chegou a rodar;
 * 7. qualquer exceção vira `error` nas duas, e a fila segue.
 *
 * Nunca lança: o laço do `main.ts` depende disso para não travar a fila.
 */

export const LIMITE_ESTOURADO = "A resposta passou de 30 minutos e foi encerrada.";
export const SEM_ASSINATURA = "O Claude não está usando a assinatura; nada foi respondido.";
export const AVISO_DE_SESSAO_NOVA =
  "(Não consegui retomar a conversa anterior; comecei uma nova a partir desta mensagem.)";

/** Gravação do texto parcial: no máximo uma a cada este intervalo. */
export const INTERVALO_DO_TEXTO_MS = 1000;

export type Banco = Pick<BancoDoServico, "criarResposta" | "gravarResposta" | "finalizarPergunta" | "gravarSessao">;

export type Dependencias = {
  espelho: string;
  trabalho: string;
  /** Pastas reais das skills (o que `montarPlugin` devolveu). */
  skills: string[];
  plugin: string;
  limiteMs: number;
  /** O ambiente do serviço; o Claude recebe uma cópia sem segredos. */
  env: Record<string, string | undefined>;
  agora: () => number;
  listarStatus: (espelho: string) => Listagens;
  conteudoDe: (relativo: string) => string[];
  apontarAtalho: (pastaDaConversa: string, alvo: string) => void;
  montarLimites: (cwd: string, skills: string[]) => Limites;
  banco: Banco;
  rodarClaude: (p: Pedido) => Promise<Resultado>;
  sincronizar: () => void | Promise<void>;
  log?: (...partes: unknown[]) => void;
};

const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function processar(p: Pergunta, d: Dependencias): Promise<{ parar: boolean }> {
  const log = d.log ?? (() => {});
  let respostaId: string | null = null;
  let texto = "";
  let rodou = false;
  let respondida = false;

  try {
    const achado = acharPasta(p.pasta, d.listarStatus(d.espelho), d.conteudoDe);
    if (!achado.ok) {
      await d.banco.finalizarPergunta(p.id, "error", achado.erro);
      return { parar: false };
    }

    log(`pasta da conversa ${p.conversaId}: ${achado.relativo}`);
    const cwd = pastaDaConversa(d.trabalho, p.conversaId);
    d.apontarAtalho(cwd, join(d.espelho, achado.relativo));
    const limites = d.montarLimites(cwd, d.skills);
    respostaId = await d.banco.criarResposta(p);
    const resposta = respostaId;

    let sessao = p.sessao;
    let aviso = "";
    let ultimaGravacao = -Infinity;
    let gravado = "";
    const comAviso = (t: string) => (aviso ? (t ? `${aviso}\n\n${t}` : aviso) : t);

    const aoMensagem: Pedido["aoMensagem"] = async (r) => {
      if (r.sessao && r.sessao !== sessao) {
        sessao = r.sessao;
        await d.banco.gravarSessao(p.conversaId, r.sessao);
      }
      if (r.texto === undefined) return;
      texto = comAviso(r.texto);
      if (texto === gravado || d.agora() - ultimaGravacao < INTERVALO_DO_TEXTO_MS) return;
      ultimaGravacao = d.agora();
      gravado = texto;
      try {
        await d.banco.gravarResposta(resposta, { text: texto });
      } catch (e) {
        log("texto parcial não gravado:", motivo(e)); // a próxima gravação leva o texto inteiro
      }
    };

    const env = semSegredos(d.env);
    const rodar = (resume: string | undefined) =>
      d.rodarClaude({ cwd, resume, mensagem: p.texto, limites, plugin: d.plugin, env, limiteMs: d.limiteMs, aoMensagem });

    rodou = true;
    let r = await rodar(p.sessao ?? undefined);
    if (r.sessaoInexistente && p.sessao) {
      await d.banco.gravarSessao(p.conversaId, null);
      sessao = null;
      aviso = AVISO_DE_SESSAO_NOVA;
      texto = aviso;
      r = await rodar(undefined);
    }

    texto = comAviso(r.texto);
    const erro = r.estourou ? LIMITE_ESTOURADO : r.erro;
    await d.banco.gravarResposta(resposta, { text: texto, status: erro ? "error" : "done", error: erro });
    respondida = true;
    await d.banco.finalizarPergunta(p.id, "done", null);
    return { parar: false };
  } catch (e) {
    if (respondida) {
      // A resposta já está gravada; só fechar a pergunta falhou. Uma segunda
      // tentativa, e o laço do `main.ts` fecha se esta também falhar.
      log("pergunta não fechada:", motivo(e));
      await tentar(() => d.banco.finalizarPergunta(p.id, "done", null), log);
      return { parar: false };
    }
    const parar = e instanceof SemAssinatura;
    const erro = parar ? SEM_ASSINATURA : `Falha no serviço: ${motivo(e)}`;
    log(parar ? "parando:" : "falhou:", motivo(e));
    if (respostaId) {
      await tentar(() => d.banco.gravarResposta(respostaId!, { text: texto, status: "error", error: erro }), log);
    }
    // A frase fica numa só das duas, para não aparecer duas vezes na tela.
    await tentar(() => d.banco.finalizarPergunta(p.id, "error", respostaId ? null : erro), log);
    return { parar };
  } finally {
    if (rodou) await tentar(async () => d.sincronizar(), log);
  }
}

async function tentar(f: () => Promise<unknown>, log: (...partes: unknown[]) => void): Promise<void> {
  try {
    await f();
  } catch (e) {
    log("não gravou o erro:", motivo(e));
  }
}
