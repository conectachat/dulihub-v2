'use client';

import * as React from 'react';

import { BlockSelectionPlugin } from '@platejs/selection/react';
import { KEYS } from 'platejs';
import { type PlateEditor, createPlatePlugin } from 'platejs/react';
import { flushSync } from 'react-dom';

import {
  ampliarSelecao,
  apagarAntes,
  apagarDepois,
  colarNoLugar,
  garantirParagrafo,
  linhaAbaixo,
  quebrarLinha,
  recuarPeloTeclado,
  vigiarVisiveis,
} from '@/components/editor/regras-do-toggle';

const MUDAM_O_LUGAR = new Set([
  'insert_node',
  'merge_node',
  'move_node',
  'remove_node',
  'split_node',
]);
const PROPRIEDADES: string[] = [KEYS.indent, KEYS.listType, 'type'];

/** Teclas que agem sobre os blocos selecionados, e não só andam por eles. */
const age = (e: KeyboardEvent) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod) return e.key.toLowerCase() === 'd';
  return e.key === 'Backspace' || e.key === 'Delete' || (e.key.length === 1 && !e.altKey);
};

/**
 * As regras de `regras-do-toggle.ts` ligadas ao editor. Vem **depois** do
 * plugin do toggle: o que ele fazia errado precisa ser decidido antes dele.
 */
export const RegrasDoToggleKit = [
  createPlatePlugin({
    key: 'regrasDoToggle',
    useHooks: ({ editor }) => {
      // A seleção de blocos trata tecla e recorte num campo escondido, com a
      // seleção da última renderização. Por isso ampliar vem antes, e já
      // desenhado: no mesmo evento ela ainda veria só o título.
      React.useEffect(() => {
        const ampliar = (e: Event) => {
          const campo = editor.getOption(BlockSelectionPlugin, 'shadowInputRef')?.current;
          if (!campo || e.target !== campo) return;
          if (e instanceof KeyboardEvent && !age(e)) return;
          flushSync(() => ampliarSelecao(editor as PlateEditor));
        };
        const eventos = ['keydown', 'cut', 'copy', 'paste'] as const;
        for (const nome of eventos) document.addEventListener(nome, ampliar, true);
        return () => {
          for (const nome of eventos) document.removeEventListener(nome, ampliar, true);
        };
      }, [editor]);
    },
  }).overrideEditor(
    ({
      editor: base,
      tf: { apply, deleteBackward, deleteForward, insertBreak, insertData, insertExitBreak, removeNodes, tab },
    }) => {
      const editor = base as PlateEditor;
      let vigiando = false;

      return {
        transforms: {
          // Nenhuma ação esconde texto que estava à vista. Confere no fim do
          // gesto, e não a cada operação: mover um toggle com conteúdo passa
          // por estados em que tudo parece fora do lugar.
          apply(op) {
            const mexe =
              'path' in op &&
              (op.path as number[]).length === 1 &&
              (MUDAM_O_LUGAR.has(op.type) ||
                (op.type === 'set_node' &&
                  PROPRIEDADES.some((p) => p in op.newProperties || p in op.properties)));
            if (mexe && !vigiando) {
              vigiando = true;
              const conferir = vigiarVisiveis(editor);
              queueMicrotask(() => {
                vigiando = false;
                conferir();
              });
            }
            apply(op);
          },
          deleteBackward(unit) {
            if (!apagarAntes(editor)) deleteBackward(unit);
          },
          deleteForward(unit) {
            if (!apagarDepois(editor)) deleteForward(unit);
          },
          insertBreak() {
            if (!quebrarLinha(editor)) insertBreak();
          },
          insertExitBreak(options) {
            if (!options?.reverse && linhaAbaixo(editor)) return true;
            return insertExitBreak(options);
          },
          insertData(data) {
            colarNoLugar(editor, () => insertData(data));
          },
          // Só a remoção daqui: a de outra pessoa não passa por este caminho, e
          // dois aparelhos criando o parágrafo dariam dois.
          removeNodes(options) {
            removeNodes(options);
            if (editor.children.length === 0) {
              queueMicrotask(() => garantirParagrafo(editor));
            }
          },
          tab(options) {
            return recuarPeloTeclado(editor, Boolean(options.reverse)) || tab(options);
          },
        },
      };
    }
  ),
];
