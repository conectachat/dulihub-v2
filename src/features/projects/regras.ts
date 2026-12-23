/**
 * Regras do processo que não dependem do banco — testadas em `regras.test.ts`.
 */

import { extensao, limparNome } from "@/lib/arquivos";
import { semAcento } from "@/lib/texto";

import { STATUS_DO_PROCESSO, type StatusDoProcesso } from "./schema";

// ------------------------------------------------------------------ progresso

/**
 * Pastas obrigatórias resolvidas sobre pastas obrigatórias.
 *
 * Contar arquivos não fecha: com pasta livre não existe denominador, ninguém
 * sabe de antemão quantos arquivos "Rendimentos" deveria ter. O que fecha é a
 * marcação manual de resolvida, decisão do Renato.
 *
 * Arredonda para baixo: 99,5% não pode aparecer como 100% com pasta faltando.
 * Sem pasta obrigatória o percentual é nulo — o processo não está completo, está
 * sem exigência configurada, e a tela precisa dizer isso.
 *
 * Não é a barra de evolução do processo: essa conta etapas
 * (`progressoDasEtapas`, em `campos.ts`). Enquanto as duas se chamavam só
 * "progresso", a barra mostrou pastas a quem concluía etapas (3/out).
 */
export function progressoDasPastas(
  pastas: { is_required: boolean; resolved_at: string | null }[],
): { resolvidas: number; total: number; percentual: number | null } {
  const obrigatorias = pastas.filter((p) => p.is_required);
  const resolvidas = obrigatorias.filter((p) => p.resolved_at !== null).length;
  const total = obrigatorias.length;

  return {
    resolvidas,
    total,
    percentual: total === 0 ? null : Math.floor((resolvidas / total) * 100),
  };
}

// ---------------------------------------------------------------------- prazo

/**
 * Data-limite da pasta: início do processo mais os dias que o visto define.
 *
 * Trabalha com a data como texto `AAAA-MM-DD`, em UTC do começo ao fim. Com
 * `new Date("2026-09-18")` no fuso de São Paulo a data vira dia 17 à noite, e o
 * prazo andaria um dia para trás sem ninguém perceber.
 */
export function prazoDaPasta(
  inicio: string,
  dias: number | null,
): string | null {
  if (dias === null) return null;

  const [ano, mes, dia] = inicio.split("-").map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  data.setUTCDate(data.getUTCDate() + dias);

  return data.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------- arquivo

/**
 * Onde o arquivo mora no Storage.
 *
 * A organização vem **primeiro** de propósito: é pela primeira pasta do caminho
 * que as policies do bucket decidem quem vê o quê. O id do arquivo na frente do
 * nome evita colisão quando o cliente manda dois "documento.pdf".
 */
export function caminhoDoArquivo({
  organizacao,
  processo,
  pasta,
  arquivo,
  nome,
}: {
  organizacao: string;
  processo: string;
  pasta: string;
  arquivo: string;
  nome: string;
}): string {
  return `${organizacao}/${processo}/${pasta}/${arquivo}-${limparNome(nome)}`;
}

/**
 * O caminho que o navegador diz ter enviado é mesmo desta pasta?
 *
 * O navegador sobe o arquivo direto no Storage e depois pede ao servidor para
 * registrá-lo. O servidor não confia no caminho recebido: ele precisa ter
 * exatamente quatro partes e as três primeiras iguais às da pasta — senão um
 * registro poderia apontar para o arquivo de outra pasta ou de outro processo.
 */
export function caminhoPertence(
  caminho: string,
  {
    organizacao,
    processo,
    pasta,
  }: { organizacao: string; processo: string; pasta: string },
): boolean {
  const partes = caminho.split("/");
  if (partes.length !== 4) return false;
  if (partes.some((p) => p === "" || p === "." || p === "..")) return false;
  return (
    partes[0] === organizacao && partes[1] === processo && partes[2] === pasta
  );
}

// -------------------------------------------------------------------- recusa

/** Menos que isto não orienta ninguém — "ruim" não diz o que trocar. */
const MOTIVO_MINIMO = 10;

/**
 * Motivo de recusa de um arquivo.
 *
 * É o texto que o cliente lê para saber o que mandar de novo. Vazio ou curto
 * demais, a recusa vira um "não" sem saída — e o próximo passo é uma troca de
 * mensagens para descobrir o que estava errado.
 */
export function motivoDeRecusa(
  texto: string,
): { ok: true; motivo: string } | { ok: false; erro: string } {
  const motivo = texto.trim();
  if (motivo.length === 0) {
    return { ok: false, erro: "Escreva o motivo — é o que o cliente vai ler." };
  }
  if (motivo.length < MOTIVO_MINIMO) {
    return {
      ok: false,
      erro: "Motivo curto demais. Diga o que precisa ser trocado.",
    };
  }
  return { ok: true, motivo };
}

// ------------------------------------------------------------- arquivos

type ComEstado = { review_status: string };

/** Quantos arquivos em cada estado — o selo na linha da pasta. */
export function resumoDosArquivos(arquivos: ComEstado[]) {
  let pendentes = 0;
  let aprovados = 0;
  let recusados = 0;
  for (const a of arquivos) {
    if (a.review_status === "pending") pendentes += 1;
    else if (a.review_status === "approved") aprovados += 1;
    else if (a.review_status === "rejected") recusados += 1;
  }
  return { pendentes, aprovados, recusados, total: arquivos.length };
}

/**
 * A pasta pode ser marcada como resolvida? Só sem nada em análise ou
 * recusado — decisão do Renato (19/set), a mesma do gatilho da 0026. Aqui é
 * para a tela explicar **antes** do clique.
 */
export function podeResolver(
  arquivos: ComEstado[],
): { ok: true } | { ok: false; motivo: string } {
  const { pendentes, recusados } = resumoDosArquivos(arquivos);
  if (pendentes === 0 && recusados === 0) return { ok: true };

  const partes = [
    pendentes ? `${pendentes} em análise` : null,
    recusados ? `${recusados} ${recusados === 1 ? "recusado" : "recusados"}` : null,
  ].filter(Boolean);
  return { ok: false, motivo: `Falta revisar: ${partes.join(" e ")}.` };
}


/**
 * Como o arquivo abre. PDF e imagem, dentro do app; o resto baixa. HEIC (foto
 * do iPhone) baixa: o navegador não desenha.
 */
export function tipoDeVisualizacao(
  mime: string | null,
  nome: string,
): "pdf" | "imagem" | "baixar" {
  const ext = extensao(nome);
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime === "image/heic" || ext === "heic") return "baixar";
  if (mime?.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) {
    return "imagem";
  }
  return "baixar";
}

// -------------------------------------------------------------- busca e filtro

export type FiltroDeProcessos = { busca: string; status: StatusDoProcesso | null };

type Parametro = string | string[] | undefined;

const primeiro = (valor: Parametro) => (Array.isArray(valor) ? valor[0] : valor) ?? "";

/** O `?q=` e o `?status=` da URL; status que não existe vale como todos. */
export function filtroPedido({ q, status }: { q?: Parametro; status?: Parametro }): FiltroDeProcessos {
  const pedido = primeiro(status);
  return {
    busca: primeiro(q).trim(),
    // `hasOwn`, não `in`: "toString" existe em todo objeto.
    status: Object.hasOwn(STATUS_DO_PROCESSO, pedido) ? (pedido as StatusDoProcesso) : null,
  };
}

/**
 * Busca pelo nome do cliente e pelo título, sem acento nem maiúscula. Cada
 * palavra precisa aparecer em um dos dois: "maria silva" acha "Maria da Silva".
 */
export function filtrarProcessos<
  T extends { title: string; status: string; person: { full_name: string } | null },
>(processos: T[], { busca, status }: FiltroDeProcessos): T[] {
  const simples = (texto: string) => semAcento(texto).toLowerCase();
  const palavras = simples(busca).split(/\s+/).filter(Boolean);

  return processos.filter((p) => {
    if (status !== null && p.status !== status) return false;
    const texto = simples(`${p.person?.full_name ?? ""} ${p.title}`);
    return palavras.every((palavra) => texto.includes(palavra));
  });
}
