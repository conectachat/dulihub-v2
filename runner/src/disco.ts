import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";

import { PASTAS_DE_STATUS, type Listagens } from "./pasta";

/**
 * O que o serviço faz no disco fora da cerca: listar o espelho e apontar o
 * atalho `cliente` da conversa. O `resolver` dos caminhos do Claude mora em
 * `cerca.ts`, junto de quem decide com ele.
 */

/**
 * As pastas de cada status do espelho. Status que não existe vem vazio (o
 * OneDrive pode não ter um deles); o espelho inteiro sumido lança, porque
 * "cliente não encontrado" ali mandaria a pessoa procurar o erro no lugar
 * errado.
 */
export function listarStatus(espelho: string): Listagens {
  try {
    statSync(espelho);
  } catch {
    throw new Error(`Espelho do OneDrive não encontrado em ${espelho}.`);
  }
  const listagens: Listagens = {};
  for (const status of PASTAS_DE_STATUS) {
    const pasta = join(espelho, status);
    let nomes: string[];
    try {
      nomes = readdirSync(pasta);
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
      nomes = [];
    }
    listagens[status] = nomes.filter((nome) => ehPasta(join(pasta, nome)));
  }
  return listagens;
}

function ehPasta(caminho: string): boolean {
  try {
    return statSync(caminho).isDirectory(); // segue atalho, como o `realpath` vai seguir
  } catch {
    return false;
  }
}

/** O que há dentro de uma pasta do espelho (`relativo` como o `acharPasta` devolve). */
export function conteudoDe(espelho: string, relativo: string): string[] {
  return readdirSync(join(espelho, relativo));
}

/**
 * Cria ou troca o atalho `cliente` da pasta da conversa (D9). A troca é
 * atômica: o atalho novo nasce com outro nome e o `rename` o põe no lugar,
 * então em nenhum momento `cliente` some ou aponta para o meio do caminho.
 * Se `cliente` for uma pasta de verdade, o `rename` falha e nada é apagado.
 */
export function apontarAtalho(pastaDaConversa: string, alvo: string): void {
  mkdirSync(pastaDaConversa, { recursive: true });
  const atalho = join(pastaDaConversa, "cliente");
  const provisorio = join(pastaDaConversa, `.cliente-${randomBytes(6).toString("hex")}`);
  symlinkSync(alvo, provisorio, "dir");
  try {
    if (existeSemSerAtalho(atalho)) throw new Error(`${atalho} existe e não é um atalho; não troco.`);
    renameSync(provisorio, atalho);
  } catch (erro) {
    rmSync(provisorio, { force: true });
    throw erro;
  }
}

function existeSemSerAtalho(caminho: string): boolean {
  try {
    return !lstatSync(caminho).isSymbolicLink();
  } catch {
    return false;
  }
}
