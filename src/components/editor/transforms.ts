'use client';

import type { PlateEditor } from 'platejs/react';

import { insertCallout } from '@platejs/callout';
import { insertCodeDrawing } from '@platejs/code-drawing';
import { insertDate } from '@platejs/date';
import { insertFootnote } from '@platejs/footnote';
import { toggleColumnGroup } from '@platejs/layout';
import { triggerFloatingLink } from '@platejs/link/react';
import { insertMedia } from '@platejs/media';
import { TablePlugin } from '@platejs/table/react';
import {
  type NodeEntry,
  type Path,
  type Point,
  type TElement,
  type TNode,
  KEYS,
  NodeApi,
  PathApi,
} from 'platejs';

import { blocosDoToggle } from './regras-do-toggle';
import { recuoDe } from './toggle-vazio';

const ACTION_FOOTNOTE = 'action_footnote';

const COLUNAS: Record<string, number> = {
  action_two_columns: 2,
  action_three_columns: 3,
};
const LISTAS: string[] = [KEYS.listTodo, KEYS.ol, KEYS.ul];
/** Entram como espaço à espera do arquivo, e não perguntando um endereço. */
const ENVIOS: string[] = [KEYS.audio, KEYS.file, KEYS.img, KEYS.video];

const comRecuo = (recuo: number) => (recuo > 0 ? { [KEYS.indent]: recuo } : {});

const paragrafo = (editor: PlateEditor, props: object = {}): TElement =>
  editor.api.create.block({ type: KEYS.p, ...props });

const colunas = (editor: PlateEditor, quantas: number, primeira: TElement[]) => ({
  type: KEYS.columnGroup,
  children: Array.from({ length: quantas }, (_, i) => ({
    type: KEYS.column,
    width: `${100 / quantas}%`,
    children: i === 0 ? primeira : [paragrafo(editor)],
  })),
});

const codigo = (linhas: string[]) => ({
  type: KEYS.codeBlock,
  children: linhas.map((text) => ({ type: KEYS.codeLine, children: [{ text }] })),
});

/** O bloco pronto, já com o recuo de quem o chamou. */
const criarBloco = (editor: PlateEditor, type: string, recuo: number): TElement => {
  if (LISTAS.includes(type)) {
    return paragrafo(editor, { [KEYS.listType]: type, [KEYS.indent]: recuo + 1 });
  }
  const base = comRecuo(recuo);
  if (type in COLUNAS) {
    return { ...colunas(editor, COLUNAS[type], [paragrafo(editor)]), ...base };
  }
  if (type === KEYS.codeBlock) return { ...codigo(['']), ...base };
  if (type === KEYS.blockquote) {
    return { type, children: [paragrafo(editor)], ...base };
  }
  if (type === KEYS.table) {
    const tabela = editor
      .getApi(TablePlugin)
      .create.table({ colCount: 2, rowCount: 2 });
    return { ...tabela, ...base };
  }
  if (ENVIOS.includes(type)) {
    return { type: KEYS.placeholder, mediaType: type, children: [{ text: '' }], ...base };
  }
  return editor.api.create.block({ type, ...base });
};

/** Os que têm passo próprio (perguntar o endereço, ler o ícone guardado). */
const inserirPeloPlugin: Record<string, (editor: PlateEditor, at: Path) => void> = {
  [KEYS.callout]: (editor, at) => insertCallout(editor, { at }),
  [KEYS.codeDrawing]: (editor, at) => insertCodeDrawing(editor, {}, { at }),
  [KEYS.mediaEmbed]: (editor, at) =>
    void insertMedia(editor, { at, type: KEYS.mediaEmbed }),
};

/**
 * Blocos de onde o teclado não sai para baixo. No fim da página, precisam de
 * um parágrafo depois deles para se continuar escrevendo.
 */
export const SEM_SAIDA: string[] = [
  KEYS.hr,
  KEYS.table,
  KEYS.codeBlock,
  KEYS.columnGroup,
  KEYS.toc,
  KEYS.placeholder,
  KEYS.img,
  KEYS.file,
  KEYS.audio,
  KEYS.video,
  KEYS.mediaEmbed,
];

const insertInlineMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.date]: (editor) => insertDate(editor, { select: true }),
  [ACTION_FOOTNOTE]: (editor) => insertFootnote(editor, { select: true }),
  [KEYS.link]: (editor) => triggerFloatingLink(editor, { focused: true }),
};

type InsertBlockOptions = {
  upsert?: boolean;
};

/**
 * Insere abaixo do bloco do cursor, no recuo dele: dentro de um toggle, o que
 * se insere continua dentro. A linha em que se digitou o "/" sai se ficou vazia.
 */
export const insertBlock = (
  editor: PlateEditor,
  type: string,
  { upsert = false }: InsertBlockOptions = {}
) => {
  editor.tf.withoutNormalizing(() => {
    const block = editor.api.block<TElement>();

    if (!block) return;

    const [atual, path] = block;
    const vazio = editor.api.isEmpty(atual);
    const mesmoTipo = type === getBlockType(atual);

    if (upsert && vazio && mesmoTipo) return;

    // Tabela dentro de tabela não existe: vai para depois da que está em volta.
    const tabela =
      type === KEYS.table
        ? editor.api.above<TElement>({ at: path, match: { type: KEYS.table } })
        : undefined;
    const [referencia, onde] = tabela ?? block;

    // Logo abaixo do título, o novo bloco tomaria para si o que é do toggle.
    const conteudo = blocosDoToggle(editor, [referencia, onde]);
    const anterior = conteudo.at(-1)?.[1] ?? onde;
    const recuo = recuoDe(referencia);
    let novo = PathApi.next(anterior);

    if (type in inserirPeloPlugin) {
      inserirPeloPlugin[type](editor, novo);
      if (editor.api.node(novo) && recuo > 0) {
        editor.tf.setNodes(comRecuo(recuo), { at: novo });
      }
    } else {
      editor.tf.insertNodes(criarBloco(editor, type, recuo), { at: novo });
    }

    const inserido = editor.api.node<TElement>(novo)?.[0];
    const seguinte = editor.api.node<TElement>(PathApi.next(novo))?.[0];
    const divisor = type === KEYS.hr;
    const continuaAbaixo =
      divisor && seguinte?.type === KEYS.p && editor.api.isEmpty(seguinte);

    if (
      inserido &&
      !continuaAbaixo &&
      (divisor || (!seguinte && novo.length === 1 && SEM_SAIDA.includes(inserido.type)))
    ) {
      editor.tf.insertNodes(paragrafo(editor, comRecuo(recuo)), {
        at: PathApi.next(novo),
      });
    }

    if (vazio && !mesmoTipo && !tabela && conteudo.length === 0) {
      editor.tf.removeNodes({ at: path });
      novo = path;
    }

    const inicio = editor.api.start(divisor ? PathApi.next(novo) : novo);
    if (inicio) editor.tf.select(inicio);
  });
};

/** `---` digitado: com texto depois do cursor, o divisor entra acima dele. */
export const inserirDivisor = (editor: PlateEditor) => {
  const block = editor.api.block<TElement>();
  if (!block) return;
  if (editor.api.isEmpty(block[0])) return insertBlock(editor, KEYS.hr);
  editor.tf.insertNodes(criarBloco(editor, KEYS.hr, recuoDe(block[0])), {
    at: block[1],
  });
};

export const insertInlineElement = (editor: PlateEditor, type: string) => {
  if (insertInlineMap[type]) {
    insertInlineMap[type](editor, type);
  }
};

const NAO_SE_TRANSFORMAM: string[] = [
  ...SEM_SAIDA.filter((tipo) => tipo !== KEYS.codeBlock),
  KEYS.tr,
  KEYS.td,
  KEYS.th,
  KEYS.column,
];

/** Tabela, colunas, mídia, divisor e sumário não viram texto nem título. */
export const podeTransformar = (bloco: TElement) =>
  !NAO_SE_TRANSFORMAM.includes(bloco.type);

const EMBRULHOS: string[] = [KEYS.blockquote, KEYS.codeBlock];

/** O bloco, ou a citação ou o código em volta dele. */
const comEmbrulho = (editor: PlateEditor, path: Path): NodeEntry<TElement> => {
  for (let n = 1; n < path.length; n++) {
    const acima = NodeApi.get<TElement>(editor, path.slice(0, n));
    if (acima && EMBRULHOS.includes(acima.type)) return [acima, path.slice(0, n)];
  }
  return [NodeApi.get<TElement>(editor, path)!, path];
};

/** Tira a citação ou o código de volta das linhas; devolve quantas ficaram. */
const desembrulhar = (editor: PlateEditor, [bloco, path]: NodeEntry<TElement>): number => {
  if (!EMBRULHOS.includes(bloco.type)) return 1;

  const linhas = bloco.children as TElement[];
  const fora = Number(bloco[KEYS.indent] ?? 0);
  linhas.forEach((linha, i) => {
    const at = path.concat(i);
    if (linha.type === KEYS.codeLine) editor.tf.setNodes({ type: KEYS.p }, { at });
    if (fora > 0) {
      editor.tf.setNodes({ [KEYS.indent]: Number(linha[KEYS.indent] ?? 0) + fora }, { at });
    }
  });
  editor.tf.unwrapNodes({ at: path });

  let total = 0;
  for (let i = linhas.length - 1; i >= 0; i--) {
    const at = PathApi.parent(path).concat(path.at(-1)! + i);
    total += desembrulhar(editor, [NodeApi.get<TElement>(editor, at)!, at]);
  }
  return total;
};

/** Um ponto do texto dentro de um grupo de blocos seguidos. */
type Lugar = {
  /** Qual bloco do grupo, e o caminho dali para dentro. */
  bloco: number;
  resto: Path;
  offset: number;
  /** O texto do bloco até o ponto: código não guarda o caminho de dentro. */
  antes: string;
};

/**
 * Vários blocos seguidos dentro de um só: citação, código ou colunas. Devolve
 * onde foi parar cada ponto do texto.
 */
const embrulhar = (
  editor: PlateEditor,
  type: string,
  path: Path,
  quantos: number
): ((lugar: Lugar) => Point) => {
  const pai = PathApi.parent(path);
  const primeiro = path.at(-1)!;
  const blocos = Array.from(
    { length: quantos },
    (_, i) => NodeApi.get<TElement>(editor, pai.concat(primeiro + i))!
  );
  const recuo = Math.min(...blocos.map(recuoDe));
  const trocar = (novos: TElement[]) => {
    blocos.forEach(() => editor.tf.removeNodes({ at: path }));
    editor.tf.insertNodes(novos, { at: path });
  };

  if (type === KEYS.codeBlock) {
    // Imagem e tabela não viram linha de código: ficam entre um e outro.
    const novos: ({ linhas: string[] } | TElement)[] = [];
    const lugares = blocos.map((bloco) => {
      if (!podeTransformar(bloco)) {
        novos.push(bloco);
        return { novo: novos.length - 1, linha: null };
      }
      const ultimo = novos.at(-1);
      const linhas =
        ultimo && 'linhas' in ultimo ? (ultimo.linhas as string[]) : [];
      if (linhas.length === 0) novos.push({ linhas });
      const linha = linhas.length;
      linhas.push(...NodeApi.string(bloco as TNode).split('\n'));
      return { novo: novos.length - 1, linha };
    });
    trocar(
      novos.map((novo) =>
        'linhas' in novo
          ? { ...codigo(novo.linhas as string[]), ...comRecuo(recuo) }
          : (novo as TElement)
      )
    );
    return ({ bloco, resto, offset, antes }) => {
      const { novo, linha } = lugares[bloco];
      const onde = pai.concat(primeiro + novo);
      if (linha === null) return { path: [...onde, ...resto], offset };
      const linhas = antes.split('\n');
      return {
        path: [...onde, linha + linhas.length - 1, 0],
        offset: linhas.at(-1)!.length,
      };
    };
  }

  // O recuo passa para o bloco de fora: é ele que está dentro do toggle.
  const dentro = blocos.map((bloco) => {
    const { [KEYS.indent]: antigo, ...resto } = bloco;
    return { ...resto, ...comRecuo(Number(antigo ?? 0) - recuo) } as TElement;
  });
  const citacao = type === KEYS.blockquote;
  const novo = citacao ? { type, children: dentro } : colunas(editor, COLUNAS[type], dentro);
  trocar([{ ...novo, ...comRecuo(recuo) }]);
  return ({ bloco, resto, offset }) => ({
    path: [...path, ...(citacao ? [] : [0]), bloco, ...resto],
    offset,
  });
};

/** Embrulha sem tirar o cursor do lugar: ele acompanha o texto. */
const embrulharComCursor = (
  editor: PlateEditor,
  type: string,
  path: Path,
  quantos: number
) => {
  const pai = PathApi.parent(path);
  const nivel = pai.length;
  const fotografar = (ponto: Point) => {
    const bloco = ponto.path[nivel] - path.at(-1)!;
    const noGrupo =
      PathApi.equals(ponto.path.slice(0, nivel), pai) && bloco >= 0 && bloco < quantos;
    if (!noGrupo) return { ref: editor.api.pointRef(ponto) };
    const inicio = editor.api.start(ponto.path.slice(0, nivel + 1))!;
    return {
      lugar: {
        bloco,
        resto: ponto.path.slice(nivel + 1),
        offset: ponto.offset,
        antes: editor.api.string({ anchor: inicio, focus: ponto }),
      },
    };
  };
  const { selection } = editor;
  const pontas = selection && [selection.anchor, selection.focus].map(fotografar);
  const paraOnde = embrulhar(editor, type, path, quantos);
  if (!pontas) return;

  const [anchor, focus] = pontas.map((p) => (p.lugar ? paraOnde(p.lugar) : p.ref!.unref()));
  if (anchor && focus) editor.tf.select({ anchor, focus });
};

const mudarTipo = (editor: PlateEditor, type: string, at: Path) => {
  const bloco = NodeApi.get<TElement>(editor, at)!;
  // Imagem ou tabela que estava dentro da citação continua o que é.
  if (!podeTransformar(bloco)) return;
  const recuo = recuoDe(bloco);

  if (LISTAS.includes(type)) {
    editor.tf.setNodes(
      { type: KEYS.p, [KEYS.listType]: type, [KEYS.indent]: recuo + 1 },
      { at }
    );
    return;
  }
  if (bloco[KEYS.listType]) {
    editor.tf.unsetNodes([KEYS.listType, KEYS.listChecked, KEYS.indent], { at });
    if (recuo > 0) editor.tf.setNodes(comRecuo(recuo), { at });
  }
  if (bloco.type !== type) editor.tf.setNodes({ type }, { at });
};

export const setBlockType = (
  editor: PlateEditor,
  type: string,
  /** Um bloco, ou vários de uma vez: juntos, os da mesma citação contam um. */
  { at }: { at?: Path | Path[] } = {}
) => {
  const pedidos = at && ((Array.isArray(at[0]) ? at : [at]) as Path[]);
  if (
    type in COLUNAS &&
    editor.api.above({ at: pedidos?.[0], match: { type: KEYS.columnGroup } })
  ) {
    toggleColumnGroup(editor, { at: pedidos?.[0], columns: COLUNAS[type] });
    return;
  }

  editor.tf.withoutNormalizing(() => {
    const paths =
      pedidos ??
      editor.api.blocks<TElement>({ mode: 'lowest' }).map(([, path]) => path);

    const alvos: NodeEntry<TElement>[] = [];
    for (const path of paths) {
      const alvo = comEmbrulho(editor, path);
      if (alvos.some(([, visto]) => PathApi.equals(visto, alvo[1]))) continue;
      if (!podeTransformar(alvo[0]) || alvo[0].type === type) {
        // Item de lista também é parágrafo, e virar texto tira o marcador.
        if (!alvo[0]?.[KEYS.listType]) continue;
      }
      // O toggle só recolhe na raiz da página.
      if (type === KEYS.toggle && alvo[1].length > 1) continue;
      alvos.push(alvo);
    }

    // Seguidos viram um grupo só; de trás para frente, porque desembrulhar e
    // juntar deslocam os de baixo.
    const juntam = EMBRULHOS.includes(type) || type in COLUNAS;
    const grupos: NodeEntry<TElement>[][] = [];
    for (const alvo of alvos) {
      const ultimo = grupos.at(-1)?.at(-1);
      if (juntam && ultimo && PathApi.equals(PathApi.next(ultimo[1]), alvo[1])) {
        grupos.at(-1)!.push(alvo);
      } else {
        grupos.push([alvo]);
      }
    }

    for (const grupo of grupos.reverse()) {
      const primeiro = grupo[0][1];
      const linhas = grupo
        .reverse()
        .reduce((total, alvo) => total + desembrulhar(editor, alvo), 0);

      if (juntam) {
        embrulharComCursor(editor, type, primeiro, linhas);
        continue;
      }
      for (let i = 0; i < linhas; i++) {
        mudarTipo(editor, type, PathApi.parent(primeiro).concat(primeiro.at(-1)! + i));
      }
    }
  });
};

/** Atalho digitado (`> `, três crases): o mesmo resultado do menu. */
export const virarBloco = (editor: PlateEditor, type: string) => {
  const block = editor.api.block<TElement>();
  if (!block) return;
  if (editor.api.isEmpty(block[0])) insertBlock(editor, type, { upsert: true });
  else setBlockType(editor, type);
};

/** Atalho de teclado: o segundo toque desfaz. */
export const alternarBloco = (editor: PlateEditor, type: string) =>
  setBlockType(editor, editor.api.some({ match: { type } }) ? KEYS.p : type);

export const getBlockType = (block: TElement) => {
  if (block[KEYS.listType]) {
    if (block[KEYS.listType] === KEYS.ol) {
      return KEYS.ol;
    }
    if (block[KEYS.listType] === KEYS.listTodo) {
      return KEYS.listTodo;
    }
    return KEYS.ul;
  }

  return block.type;
};
