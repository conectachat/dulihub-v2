import { execFile } from "node:child_process";
import { join } from "node:path";

import { criarBanco, entrar } from "./banco";
import { montarLimites } from "./cerca";
import { rodarClaude } from "./claude";
import { lerConfig } from "./config";
import { apontarAtalho, conteudoDe, listarStatus } from "./disco";
import { montarPlugin } from "./plugin";
import { processar } from "./processar";

/**
 * O serviço `dulihub-conversas`: entra como o robô, marca como interrompido o
 * que o serviço anterior deixou no meio, manda sinal de vida a cada 30 s e
 * responde uma pergunta por vez.
 *
 * Sai com 78 (EX_CONFIG) quando não deve voltar sozinho — ambiente com chave
 * de API, Claude fora da assinatura: a unidade tem
 * `RestartPreventExitStatus=78`, para o systemd não insistir.
 */

const SAIR_SEM_VOLTAR = 78;
const SINAL_DE_VIDA_MS = 30_000;
const ESPERA_SEM_FILA_MS = 2_000;
const LIMITE_DA_RESPOSTA_MS = 30 * 60 * 1000;
const ESPERA_NO_DESLIGAR_MS = 25_000;

const log = (...partes: unknown[]) => console.log(new Date().toISOString(), ...partes);
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** D13: `start` numa unidade oneshot já ativa não entra em fila; a `_Claude` sobe na rodada seguinte. */
function sincronizar(): void {
  execFile("systemctl", ["--user", "start", "--no-block", "clientes-duli-sync.service"], (erro) => {
    if (erro) log("sincronizador não disparou:", erro.message);
  });
}

async function principal(): Promise<void> {
  let config;
  try {
    config = lerConfig(process.env);
  } catch (e) {
    console.error(motivo(e));
    process.exit(SAIR_SEM_VOLTAR);
  }

  const { cliente, uid } = await entrar(config);
  const banco = criarBanco(cliente, uid);
  await banco.marcarInterrompidas();

  const home = process.env.HOME!;
  const plugin = join(config.trabalho, "plugin-duli");
  const skills = montarPlugin(plugin, join(home, ".claude", "skills", "synced"));
  log(`no ar, versão ${config.versao}, ${skills.length} skills`);

  const vida = async () => {
    try {
      await banco.sinalDeVida(config.versao);
    } catch (e) {
      log("sinal de vida falhou:", motivo(e));
    }
  };
  await vida();
  const intervalo = setInterval(vida, SINAL_DE_VIDA_MS);

  let parando = false;
  let atual: Promise<unknown> | null = null;
  process.on("SIGTERM", async () => {
    if (parando) return;
    parando = true;
    log("SIGTERM: não pego mais perguntas; espero a atual até 25 s");
    clearInterval(intervalo);
    if (atual) await Promise.race([atual, dormir(ESPERA_NO_DESLIGAR_MS)]);
    process.exit(0);
  });

  const espelho = config.espelho;
  const deps = {
    espelho,
    trabalho: config.trabalho,
    skills,
    plugin,
    limiteMs: LIMITE_DA_RESPOSTA_MS,
    env: process.env,
    agora: () => Date.now(),
    listarStatus,
    conteudoDe: (relativo: string) => conteudoDe(espelho, relativo),
    apontarAtalho,
    montarLimites,
    banco,
    rodarClaude: (p: Parameters<typeof rodarClaude>[0]) => rodarClaude(p),
    sincronizar,
    log,
  };

  // Conversas cuja pergunta acabou de ser respondida: o que a gravação final
  // não fechou é fechado aqui, antes da próxima, em vez de esperar o
  // reinício (D15). Uma pergunta por vez, então nada delas está rodando.
  const aFechar = new Set<string>();

  while (!parando) {
    for (const conversaId of aFechar) {
      try {
        await banco.marcarInterrompidas(conversaId);
        aFechar.delete(conversaId);
      } catch (e) {
        log("não consegui fechar a conversa", conversaId, motivo(e));
      }
    }

    let pergunta;
    try {
      pergunta = await banco.reservarProxima();
    } catch (e) {
      log("fila inacessível:", motivo(e));
      await dormir(ESPERA_SEM_FILA_MS);
      continue;
    }
    if (!pergunta) {
      await dormir(ESPERA_SEM_FILA_MS);
      continue;
    }

    log(`respondendo a mensagem ${pergunta.id} (conversa ${pergunta.conversaId})`);
    const tarefa = processar(pergunta, deps);
    atual = tarefa;
    const { parar } = await tarefa;
    atual = null;
    aFechar.add(pergunta.conversaId);
    if (parar) {
      log("o Claude não está na assinatura: o serviço para e não volta sozinho");
      process.exit(SAIR_SEM_VOLTAR);
    }
  }
}

principal().catch((e) => {
  console.error("o serviço caiu:", motivo(e));
  process.exit(1);
});
