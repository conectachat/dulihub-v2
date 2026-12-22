import { existsSync, mkdirSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * O plugin local da Duli (D12). Com `settingSources: []` as skills do Renato
 * não aparecem (T0, item 15); por um plugin local, com um link para cada
 * pasta sincronizada, elas aparecem como `duli:<nome>` (item 16).
 *
 * Montado de novo a cada partida, a partir de `<sincronizadas>/<conta>/<skill>/`
 * com `SKILL.md`. Devolve as pastas das skills, que são as únicas fora do
 * cliente que a cerca deixa ler.
 */
export function montarPlugin(destino: string, sincronizadas: string): string[] {
  mkdirSync(join(destino, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(destino, ".claude-plugin", "plugin.json"),
    JSON.stringify({ name: "duli", version: "1.0.0", description: "Skills da Duli Consulting" }, null, 2) + "\n",
  );

  const skills = join(destino, "skills");
  rmSync(skills, { recursive: true, force: true });
  mkdirSync(skills);

  const pastas: string[] = [];
  const nomes = new Set<string>();
  for (const conta of listar(sincronizadas).sort()) {
    for (const nome of listar(join(sincronizadas, conta)).sort()) {
      const pasta = join(sincronizadas, conta, nome);
      if (nomes.has(nome) || !ehPasta(pasta) || !existsSync(join(pasta, "SKILL.md"))) continue;
      nomes.add(nome);
      symlinkSync(pasta, join(skills, nome), "dir");
      pastas.push(pasta);
    }
  }
  return pastas;
}

function listar(pasta: string): string[] {
  try {
    return readdirSync(pasta);
  } catch {
    return [];
  }
}

function ehPasta(caminho: string): boolean {
  try {
    return statSync(caminho).isDirectory();
  } catch {
    return false;
  }
}
