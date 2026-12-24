import { join } from "node:path";

/**
 * Onde a conversa encontra a pasta do cliente no espelho do OneDrive.
 *
 * O nome vem do banco, digitado por quem criou a conversa, e vira caminho no
 * disco. O banco já recusa nome perigoso (check de `client_folder`, 0079); o
 * serviço confere de novo antes de montar qualquer caminho (D6), porque é ele
 * quem abre o disco.
 */

export const PASTAS_DE_STATUS = ["1. Em Andamento", "2. Finalizados", "3. Suspenso", "4. Aguardando"] as const;

/** Nomes de cada pasta de status, como `readdir` devolveu. */
export type Listagens = Partial<Record<string, string[]>>;

export type Achado = { ok: true; relativo: string } | { ok: false; erro: string };

export const MAXIMO_DO_NOME = 200;

// O `[:cntrl:]` do Postgres, mais os de controle C1, que nome de pasta não tem.
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * A regra do check da 0079: sem barra nem contrabarra, sem caractere de
 * controle, nem `.` nem `..`, sem espaço sobrando nas pontas (o `btrim` do
 * Postgres tira só o espaço comum), não vazio e com até 200 caracteres
 * (contados como o `length` do Postgres, por caractere e não por unidade UTF-16).
 */
export function validarNome(nome: string): { ok: true } | { ok: false; erro: string } {
  const recusa = (erro: string) => ({ ok: false as const, erro });
  if (typeof nome !== "string" || nome.replace(/ /g, "").length === 0) {
    return recusa("O nome da pasta do cliente está vazio.");
  }
  if (CONTROLE.test(nome)) return recusa("O nome da pasta não pode ter quebra de linha.");
  if (/[/\\]/.test(nome) || nome === "." || nome === "..") {
    return recusa("O nome da pasta não pode ter barra nem ser “.” ou “..”.");
  }
  if (nome.startsWith(" ") || nome.endsWith(" ")) {
    return recusa("O nome da pasta não pode começar nem terminar com espaço.");
  }
  if ([...nome].length > MAXIMO_DO_NOME) {
    return recusa(`O nome da pasta pode ter no máximo ${MAXIMO_DO_NOME} caracteres.`);
  }
  return { ok: true };
}

/**
 * Procura o nome nas quatro pastas de status. Primeiro o nome exato, em NFC
 * dos dois lados: o iPhone e o OneDrive podem codificar o mesmo acento de
 * jeitos diferentes. Sem o exato, aceita o nome sem o número da frente, sem
 * diferenciar maiúscula nem acento, desde que as palavras digitadas apareçam
 * inteiras e em sequência no nome da pasta ("fulano de tal" acha
 * "16. Fulano de Tal Souza"). Dois candidatos é erro, nunca escolha. O
 * `relativo` sai com o nome como está no disco, que é o que o `realpath` vai
 * encontrar.
 *
 * `conteudoDe` lista o que há dentro de uma pasta achada (relativa ao
 * espelho). Pasta que só tem a `_Claude` é sobra de cliente renomeado no
 * OneDrive (D19): não conta como achada, nem como segundo lugar.
 */
export function acharPasta(
  nome: string,
  listagens: Listagens,
  conteudoDe: (relativo: string) => string[],
): Achado {
  const valido = validarNome(nome);
  if (!valido.ok) return valido;

  const alvo = nome.normalize("NFC");
  const achados: { status: string; relativo: string }[] = [];
  for (const status of PASTAS_DE_STATUS) {
    for (const noDisco of listagens[status] ?? []) {
      if (noDisco.normalize("NFC") === alvo) achados.push({ status, relativo: `${status}/${noDisco}` });
    }
  }

  const vivos = achados.filter(({ relativo }) => !soTemAClaude(conteudoDe(relativo)));

  if (vivos.length === 1) return { ok: true, relativo: vivos[0].relativo };
  if (vivos.length > 1) {
    const lugares = vivos.map(({ status }) => status).join(", ");
    return { ok: false, erro: `Pasta “${nome}” encontrada em mais de um lugar: ${lugares}. Deixe só uma.` };
  }
  if (achados.length > 0) {
    return {
      ok: false,
      erro: `Pasta “${nome}” não está mais no OneDrive (só sobrou a _Claude aqui). Ela foi renomeada? Corrija o nome da pasta desta conversa.`,
    };
  }
  return acharSemONomeExato(nome, listagens, conteudoDe);
}

/** O nome para comparar: sem acento, sem maiúscula, sem o número da frente e com um espaço entre as palavras. */
function chave(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^\s*\d+\s*[.\-–)]?\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const MAXIMO_DE_SUGESTOES = 5;

function acharSemONomeExato(
  nome: string,
  listagens: Listagens,
  conteudoDe: (relativo: string) => string[],
): Achado {
  const digitado = chave(nome);
  const palavras = new Set(digitado.split(" ").filter((p) => p.length >= 3));
  const candidatos: { noDisco: string; relativo: string }[] = [];
  const parecidos: string[] = [];

  for (const status of PASTAS_DE_STATUS) {
    for (const noDisco of listagens[status] ?? []) {
      const daPasta = chave(noDisco);
      const relativo = `${status}/${noDisco}`;
      if (digitado && ` ${daPasta} `.includes(` ${digitado} `)) {
        if (!soTemAClaude(conteudoDe(relativo))) candidatos.push({ noDisco, relativo });
      } else if (daPasta.split(" ").some((p) => palavras.has(p))) {
        parecidos.push(noDisco);
      }
    }
  }

  if (candidatos.length === 1) return { ok: true, relativo: candidatos[0].relativo };
  if (candidatos.length > 1) {
    const nomes = candidatos.map(({ noDisco }) => noDisco).join(", ");
    return {
      ok: false,
      erro: `Encontrei mais de uma pasta para “${nome}”: ${nomes}. Corrija o nome da pasta desta conversa.`,
    };
  }
  const sugestao = parecidos.length
    ? ` Você quis dizer: ${parecidos.slice(0, MAXIMO_DE_SUGESTOES).join(", ")}?`
    : "";
  return {
    ok: false,
    erro: `Pasta “${nome}” não encontrada. Procurei em: ${PASTAS_DE_STATUS.join(", ")}.${sugestao}`,
  };
}

const soTemAClaude = (conteudo: string[]) => conteudo.length > 0 && conteudo.every((n) => n === "_Claude");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A pasta de trabalho fixa da conversa (D9), que é o `cwd` do Claude. O SDK
 * guarda a sessão por ela, então não muda quando o cliente muda de status. O
 * id vem do banco; confere que é uuid para ele nunca virar `../`.
 */
export function pastaDaConversa(trabalho: string, conversaId: string): string {
  if (!UUID.test(conversaId)) throw new Error(`Id de conversa inválido: ${JSON.stringify(conversaId)}.`);
  return join(trabalho, "conversas", conversaId.toLowerCase());
}
