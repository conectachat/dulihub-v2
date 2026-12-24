import { outdentList, toggleList } from '@platejs/list';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { findElementIdsHiddenInToggle, TogglePlugin } from '@platejs/toggle/react';
import { type NodeEntry, type TElement, KEYS, PathApi } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { recuoDe } from './toggle-vazio';

/**
 * O que o Plate não sabe sobre toggles.
 *
 * Para ele, o conteúdo de um toggle são só blocos vizinhos com recuo maior:
 * nada os amarra ao título. Apagar, mover ou recuar um sem os outros troca o
 * texto de dono, ou o esconde dentro de um toggle fechado, sem aviso.
 *
 * Só na raiz da página: dentro de coluna ou tabela o Plate não recolhe.
 */

const raizDe = (editor: PlateEditor) => editor.children as TElement[];
const recuoCru = (bloco: TElement) => Number(bloco[KEYS.indent] ?? 0);
const ehToggle = (bloco: TElement) => bloco.type === KEYS.toggle;
const estaAberto = (editor: PlateEditor, toggle: TElement) =>
  editor.getOption(TogglePlugin, 'isOpen', toggle.id as string);
const abrirToggles = (editor: PlateEditor, toggles: TElement[]) =>
  editor
    .getApi(TogglePlugin)
    .toggle.toggleIds(toggles.map((t) => t.id as string), true);

/** O índice do último bloco de dentro do toggle; o dele próprio, se vazio. */
function fimDoToggle(editor: PlateEditor, indice: number): number {
  const blocos = raizDe(editor);
  const recuo = recuoCru(blocos[indice]);
  let fim = indice;
  while (blocos[fim + 1] && recuoDe(blocos[fim + 1]) > recuo) fim++;
  return fim;
}

/** Quem está dentro do toggle, na ordem. */
export function blocosDoToggle(
  editor: PlateEditor,
  [toggle, path]: NodeEntry<TElement>
): NodeEntry<TElement>[] {
  if (!ehToggle(toggle) || path.length !== 1) return [];
  const blocos = raizDe(editor);
  const dentro: NodeEntry<TElement>[] = [];
  for (let i = path[0] + 1; i <= fimDoToggle(editor, path[0]); i++) {
    dentro.push([blocos[i], [i]]);
  }
  return dentro;
}

/** Os toggles que contêm o bloco, do mais próximo ao mais de fora. */
function donosEm(blocos: TElement[], indice: number): number[] {
  const donos: number[] = [];
  let menor = recuoDe(blocos[indice]);
  for (let i = indice - 1; i >= 0 && menor > 0; i--) {
    if (ehToggle(blocos[i]) && recuoCru(blocos[i]) < menor) donos.push(i);
    menor = Math.min(menor, recuoDe(blocos[i]));
  }
  return donos;
}

const togglesDe = (editor: PlateEditor, indice: number) => donosEm(raizDe(editor), indice);

const fechadosEmVoltaDe = (editor: PlateEditor, indice: number) =>
  togglesDe(editor, indice)
    .map((i) => raizDe(editor)[i])
    .filter((t) => !estaAberto(editor, t));

const idsEscondidos = (editor: PlateEditor) =>
  new Set(
    findElementIdsHiddenInToggle(
      editor.getOption(TogglePlugin, 'openIds') as Set<string>,
      raizDe(editor) as Parameters<typeof findElementIdsHiddenInToggle>[1]
    )
  );

// ------------------------------------------------------------- nada some (T4)

/** Fotografa o que está visível; a função devolvida abre o que o escondeu. */
export function vigiarVisiveis(editor: PlateEditor): () => void {
  const antes = idsEscondidos(editor);
  const visiveis = new Set(
    raizDe(editor)
      .map((b) => b.id as string)
      .filter((id) => !antes.has(id))
  );

  return () => {
    const agora = idsEscondidos(editor);
    const abrir = raizDe(editor).flatMap((b, i) =>
      agora.has(b.id as string) && visiveis.has(b.id as string)
        ? fechadosEmVoltaDe(editor, i)
        : []
    );
    if (abrir.length > 0) abrirToggles(editor, abrir);
  };
}

// --------------------------------------------- apagar encostado no toggle (T1)

/** Sem texto e sem nada dentro: removê-lo não tira nada de ninguém. */
const podeSair = (editor: PlateEditor, indice: number) => {
  const bloco = raizDe(editor)[indice];
  return (
    (editor.api.isVoid(bloco) || editor.api.isEmpty(bloco)) &&
    (!ehToggle(bloco) || fimDoToggle(editor, indice) === indice)
  );
};

const NAO_SE_JUNTAM: string[] = [KEYS.table, KEYS.columnGroup];

/**
 * Tirar o marcador diminui o recuo. No primeiro nível de um toggle isso já
 * seria sair dele: ali sai só o marcador, e a linha fica.
 */
const tirarMarcador = (editor: PlateEditor, indice: number): boolean => {
  const bloco = raizDe(editor)[indice];
  const [dono] = togglesDe(editor, indice);
  if (!bloco[KEYS.listType] || dono === undefined) return false;

  const recuo = recuoDe(bloco);
  if (recuo - 1 > recuoCru(raizDe(editor)[dono])) return false;
  editor.tf.withoutNormalizing(() => {
    editor.tf.unsetNodes([KEYS.listType, KEYS.listChecked], { at: [indice] });
    mudarRecuoPara(editor, indice, recuo);
  });
  return true;
};

/** Verdadeiro quando já fez o que havia a fazer, e o Plate não deve seguir. */
export function apagarAntes(editor: PlateEditor): boolean {
  const ponto = editor.selection?.anchor;
  if (!ponto || !editor.api.isCollapsed()) return false;
  const i = ponto.path[0];
  if (i === 0 || !editor.api.isStart(ponto, [i])) return false;
  if (tirarMarcador(editor, i)) return true;

  const bloco = raizDe(editor)[i];
  const fechados = fechadosEmVoltaDe(editor, i - 1);
  const acima = raizDe(editor)[i - 1];
  // Juntar o título com outro título, ou com uma linha de outro toggle, daria
  // a ele o conteúdo deste.
  if (
    fechados.length === 0 &&
    ehToggle(bloco) &&
    fimDoToggle(editor, i) > i &&
    (togglesDe(editor, i - 1).length > 0 || (ehToggle(acima) && !podeSair(editor, i - 1)))
  ) {
    editor.tf.select([i - 1], { edge: 'end' });
    return true;
  }
  if (fechados.length === 0 || idsEscondidos(editor).has(bloco.id as string)) return false;

  if (bloco[KEYS.listType]) {
    outdentList(editor);
  } else if (podeSair(editor, i)) {
    const escondidos = idsEscondidos(editor);
    let visivel = i - 1;
    while (escondidos.has(raizDe(editor)[visivel].id as string)) visivel--;
    editor.tf.withoutNormalizing(() => {
      editor.tf.removeNodes({ at: [i] });
      editor.tf.select([visivel], { edge: 'end' });
    });
  } else if (!NAO_SE_JUNTAM.includes(bloco.type)) {
    abrirToggles(editor, fechados);
  }
  return true;
}

export function apagarDepois(editor: PlateEditor): boolean {
  const ponto = editor.selection?.anchor;
  if (!ponto || !editor.api.isCollapsed()) return false;
  const i = ponto.path[0];
  const blocos = raizDe(editor);
  if (!blocos[i + 1] || !editor.api.isEnd(ponto, [i])) return false;

  const escondidos = idsEscondidos(editor);
  if (!escondidos.has(blocos[i + 1].id as string)) return false;

  let seguinte = i + 1;
  while (blocos[seguinte] && escondidos.has(blocos[seguinte].id as string)) seguinte++;
  if (!blocos[seguinte]) return true;

  if (podeSair(editor, seguinte)) editor.tf.removeNodes({ at: [seguinte] });
  else abrirToggles(editor, fechadosEmVoltaDe(editor, i + 1));
  return true;
}

// ------------------------------------------------------- sair pelo teclado (T5)

const mudarRecuoPara = (editor: PlateEditor, indice: number, recuo: number) => {
  if (recuo > 0) editor.tf.setNodes({ [KEYS.indent]: recuo }, { at: [indice] });
  else editor.tf.unsetNodes([KEYS.indent], { at: [indice] });
};

export function quebrarLinha(editor: PlateEditor): boolean {
  const ponto = editor.selection?.anchor;
  if (!ponto || !editor.api.isCollapsed() || ponto.path.length !== 2) return false;
  const i = ponto.path[0];
  const bloco = raizDe(editor)[i];
  if (!editor.api.isEmpty(bloco)) {
    // No começo do título, a linha nova é acima: dividir o título deixaria o
    // conteúdo com a metade vazia.
    const noComeco = ehToggle(bloco) && editor.api.isStart(ponto, [i]);
    if (!noComeco || fimDoToggle(editor, i) === i) return false;
    editor.tf.insertNodes(
      editor.api.create.block({ type: KEYS.p, [KEYS.indent]: recuoDe(bloco) || undefined }),
      { at: [i] }
    );
    return true;
  }
  if (bloco[KEYS.listType]) return tirarMarcador(editor, i);

  if (ehToggle(bloco)) {
    if (fimDoToggle(editor, i) !== i) return false;
    editor.tf.setNodes({ type: KEYS.p }, { at: [i] });
    return true;
  }

  const [dono] = togglesDe(editor, i);
  if (bloco.type !== KEYS.p || dono === undefined) return false;

  if (fimDoToggle(editor, dono) === i) {
    mudarRecuoPara(editor, i, recuoCru(raizDe(editor)[dono]));
  } else {
    editor.tf.insertNodes(
      editor.api.create.block({ type: KEYS.p, [KEYS.indent]: bloco[KEYS.indent] }),
      { at: [i + 1], select: true }
    );
  }
  return true;
}

// ----------------------------------------------------- o toggle anda inteiro (T2)

/** As mesmas entradas, com o conteúdo de cada toggle logo depois dele. */
export function comConteudoDosToggles(
  editor: PlateEditor,
  entradas: NodeEntry<TElement>[]
): NodeEntry<TElement>[] {
  const vistos = new Set<unknown>();
  return entradas
    .flatMap((e) => [e, ...blocosDoToggle(editor, e)])
    .filter(([bloco]) => !vistos.has(bloco.id) && vistos.add(bloco.id))
    .sort(([, a], [, b]) => PathApi.compare(a, b));
}

/** Na seleção de blocos: quem leva um toggle leva o que está dentro. */
export function ampliarSelecao(editor: PlateEditor): void {
  const selecao = editor.getApi(BlockSelectionPlugin).blockSelection;
  const atual = selecao.getNodes({ sort: true }) as NodeEntry<TElement>[];
  const inteira = comConteudoDosToggles(editor, atual);
  if (inteira.length > atual.length) {
    selecao.set(inteira.map(([bloco]) => bloco.id as string));
  }
}

/**
 * Recua os blocos, cada toggle com o seu conteúdo. Quem sai de um toggle pelo
 * meio vai para logo abaixo dele: ficar no lugar levaria junto os de baixo.
 */
function mudarRecuo(editor: PlateEditor, indices: number[], delta: 1 | -1) {
  const entradas = indices.map((i): NodeEntry<TElement> => [raizDe(editor)[i], [i]]);
  // Toggle na margem não tem para onde voltar, e o conteúdo fica com ele.
  const parados = new Set(
    delta > 0
      ? []
      : entradas
          .filter(([bloco]) => ehToggle(bloco) && recuoCru(bloco) === 0)
          .flatMap((e) => [e, ...blocosDoToggle(editor, e)])
          .map(([, [i]]) => i)
  );
  const grupo = comConteudoDosToggles(editor, entradas)
    .map(([, [i]]) => i)
    .filter((i) => !parados.has(i));
  if (grupo.length === 0) return;
  const [primeiro] = grupo;
  const ultimo = grupo[grupo.length - 1];

  const [dono] = togglesDe(editor, primeiro);
  const saiDoMeio =
    delta < 0 &&
    dono !== undefined &&
    ultimo - primeiro === grupo.length - 1 &&
    recuoDe(raizDe(editor)[primeiro]) - 1 <= recuoCru(raizDe(editor)[dono]) &&
    ultimo < fimDoToggle(editor, dono);
  const destino = saiDoMeio ? fimDoToggle(editor, dono) : null;

  editor.tf.withoutNormalizing(() => {
    for (const i of grupo) mudarRecuoPara(editor, i, recuoCru(raizDe(editor)[i]) + delta);
    if (destino !== null) {
      // Sempre o primeiro para o fim: a ordem do grupo se mantém.
      grupo.forEach(() => editor.tf.moveNodes({ at: [primeiro], to: [destino] }));
    }
  });
}

/**
 * O marcador de lista aumenta o recuo do título; o conteúdo acompanha, ou
 * passaria para o toggle de fora.
 */
export function comConteudoJunto<T>(editor: PlateEditor, mudar: () => T): T {
  const { selection } = editor;
  if (!selection) return mudar();
  const [de, ate] = [selection.anchor.path[0], selection.focus.path[0]].sort((a, b) => a - b);
  const toggles = raizDe(editor)
    .slice(de, ate + 1)
    .map((toggle, n) => ({
      id: toggle.id,
      recuo: recuoCru(toggle),
      conteudo: blocosDoToggle(editor, [toggle, [de + n]]).map(([bloco]) => bloco.id),
    }))
    .filter(({ conteudo }) => conteudo.length > 0);

  const resultado = mudar();

  const somar = new Map<unknown, number>();
  for (const { id, recuo, conteudo } of toggles) {
    const agora = raizDe(editor).find((bloco) => bloco.id === id);
    if (!agora) continue;
    const delta = recuoCru(agora) - recuo;
    for (const c of conteudo) somar.set(c, (somar.get(c) ?? 0) + delta);
  }
  editor.tf.withoutNormalizing(() =>
    raizDe(editor).forEach((bloco, i) => {
      const delta = somar.get(bloco.id);
      if (delta) mudarRecuoPara(editor, i, recuoCru(bloco) + delta);
    })
  );
  return resultado;
}

/** Os botões de lista da barra. */
export const alternarLista = (
  editor: PlateEditor,
  opcoes: Parameters<typeof toggleList>[1]
) => comConteudoJunto(editor, () => toggleList(editor, opcoes));

/** Tab e Shift+Tab. Falso quando não há toggle no caso, e o Plate resolve. */
export function recuarPeloTeclado(editor: PlateEditor, reverse: boolean): boolean {
  const selecao = editor.selection;
  if (!selecao) return false;
  const pontas = [selecao.anchor.path, selecao.focus.path];
  // Dentro de tabela, código ou citação, o Tab é de quem está dentro.
  if (pontas.some((p) => p.length !== 2)) return false;

  const [de, ate] = pontas.map((p) => p[0]).sort((a, b) => a - b);
  const indices = Array.from({ length: ate - de + 1 }, (_, n) => de + n);
  const temConteudo = indices.some(
    (i) => ehToggle(raizDe(editor)[i]) && fimDoToggle(editor, i) > i
  );
  const estaDentro = togglesDe(editor, de).length > 0;
  if (!temConteudo && !(reverse && estaDentro)) return false;

  mudarRecuo(editor, indices, reverse ? -1 : 1);
  return true;
}

/** Aumentar e diminuir recuo pelo menu do bloco. */
export function mudarRecuoDaSelecao(editor: PlateEditor, delta: 1 | -1): void {
  const paths = editor
    .getApi(BlockSelectionPlugin)
    .blockSelection.getNodes({ sort: true })
    .map(([, path]) => path);
  if (paths.length === 0) return;

  if (paths.some((p) => p.length !== 1)) {
    editor.getTransforms(BlockSelectionPlugin).blockSelection.setIndent(delta);
    return;
  }
  mudarRecuo(editor, paths.map(([i]) => i), delta);
}

/** Página sem bloco nenhum não tem onde pôr o cursor. */
export function garantirParagrafo(editor: PlateEditor): void {
  if (editor.children.length > 0) return;
  editor.tf.insertNodes(editor.api.create.block({ type: KEYS.p }), {
    at: [0],
    select: true,
  });
}

/**
 * Soltar logo abaixo do título de um toggle fechado: o lugar é depois do
 * conteúdo escondido. Entre os dois, o conteúdo ficaria com outro dono.
 */
export function fimDoToggleFechado(editor: PlateEditor, alvo: TElement): number | null {
  const path = editor.api.findPath(alvo);
  if (!path || path.length !== 1 || !ehToggle(alvo) || estaAberto(editor, alvo)) return null;
  const fim = fimDoToggle(editor, path[0]);
  return fim > path[0] ? fim : null;
}

/**
 * Blocos que acabaram de entrar: recuam o quanto for preciso para que a linha
 * de baixo continue no toggle em que estava — nem saia dele, nem passe a ser de
 * um toggle que entrou agora. O que entra num toggle fechado o abre: ninguém
 * solta nem cola um texto para vê-lo sumir.
 */
function acolher(editor: PlateEditor, inicio: number, quantos: number, minimo = 0) {
  const blocos = raizDe(editor);
  const grupo = blocos.slice(inicio, inicio + quantos);
  const abaixo = blocos[inicio + quantos];
  if (grupo.length === 0) return;

  let menor = minimo;
  let falta = 0;
  if (abaixo) {
    const semGrupo = blocos.filter((_, i) => i < inicio || i >= inicio + quantos);
    const [dono] = donosEm(semGrupo, inicio);
    if (dono !== undefined) menor = Math.max(menor, recuoCru(semGrupo[dono]) + 1);
    for (const i of donosEm(blocos, inicio + quantos)) {
      if (i >= inicio) falta = Math.max(falta, recuoDe(abaixo) - recuoCru(blocos[i]));
    }
  }
  falta = Math.max(falta, menor - Math.min(...grupo.map(recuoDe)));

  if (falta > 0) {
    editor.tf.withoutNormalizing(() =>
      grupo.forEach((bloco, i) =>
        mudarRecuoPara(editor, inicio + i, recuoCru(bloco) + falta)
      )
    );
  }
  const fechados = fechadosEmVoltaDe(editor, inicio);
  if (fechados.length > 0) abrirToggles(editor, fechados);
}

/** Move os blocos, na ordem deles, para antes do que hoje está em `indice`. */
export function soltarBlocos(editor: PlateEditor, ids: string[], indice: number) {
  const alvo = raizDe(editor)
    .slice(indice)
    .find((b) => !ids.includes(b.id as string));
  const naRaiz = (id: unknown) => raizDe(editor).findIndex((b) => b.id === id);

  editor.tf.withoutNormalizing(() => {
    let movidos = 0;
    for (const id of ids) {
      const de = editor.api.node({ id, at: [] })?.[1];
      if (!de) continue;
      const destino = alvo ? naRaiz(alvo.id) : raizDe(editor).length;
      const saiDeCima = de.length === 1 && de[0] < destino;
      editor.tf.moveNodes({ at: de, to: [saiDeCima ? destino - 1 : destino] });
      movidos++;
    }
    const fim = alvo ? naRaiz(alvo.id) : raizDe(editor).length;
    acolher(editor, fim - movidos, movidos);
  });
}

/** Colar numa linha da raiz: o que entra respeita o toggle em que caiu. */
export function colarNoLugar(editor: PlateEditor, colar: () => void) {
  const selecao = editor.selection;
  const pontas = selecao && [selecao.anchor.path, selecao.focus.path];
  if (!pontas || pontas.some((p) => p.length !== 2)) return colar();

  const [de, ate] = pontas.map((p) => p[0]).sort((a, b) => a - b);
  const linha = raizDe(editor)[de];
  const recuo = recuoDe(linha);
  const abaixo = raizDe(editor).length - 1 - ate;
  colar();

  // A linha em que se colou, se continua ali, já está no lugar dela.
  const inicio = raizDe(editor)[de]?.id === linha.id ? de + 1 : de;
  acolher(editor, inicio, raizDe(editor).length - abaixo - inicio, recuo);
}

/** Ctrl+Enter: a linha nova fica no recuo desta, abaixo do que for dela. */
export function linhaAbaixo(editor: PlateEditor): boolean {
  const ponto = editor.selection?.anchor;
  if (!ponto || !editor.api.isCollapsed()) return false;
  const i = ponto.path[0];
  const bloco = raizDe(editor)[i];
  const fim = ehToggle(bloco) ? fimDoToggle(editor, i) : i;
  if (fim === i && togglesDe(editor, i).length === 0) return false;

  editor.tf.insertNodes(
    editor.api.create.block({ type: KEYS.p, [KEYS.indent]: recuoDe(bloco) || undefined }),
    { at: [fim + 1], select: true }
  );
  return true;
}

export const estaVisivel = (editor: PlateEditor, bloco: TElement) =>
  !idsEscondidos(editor).has(bloco.id as string);
