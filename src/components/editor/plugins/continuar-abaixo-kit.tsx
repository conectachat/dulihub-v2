'use client';

import { type TElement, KEYS } from 'platejs';
import {
  type PlateElementProps,
  createPlatePlugin,
  useEditorRef,
  useEditorSelector,
  useReadOnly,
} from 'platejs/react';

import { recuoDe } from '@/components/editor/toggle-vazio';
import { SEM_SAIDA } from '@/components/editor/transforms';

/**
 * Página que termina em divisor, tabela ou arquivo não tem onde pôr o cursor.
 * O parágrafo só nasce no clique: criá-lo ao abrir gravaria na página de quem
 * só olhou, e em dobro com duas pessoas abrindo juntas.
 */
function ConviteNoFim({ element }: { element: TElement }) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const ultimo = useEditorSelector(
    (editor) => editor.children.at(-1)?.id === element.id,
    [element.id]
  );

  if (!ultimo || readOnly) return null;

  return (
    <button
      type="button"
      className="block w-full cursor-text select-none py-1 text-left text-muted-foreground/80 hover:text-muted-foreground"
      contentEditable={false}
      onClick={() => {
        const recuo = recuoDe(element);
        editor.tf.insertNodes(
          editor.api.create.block({
            type: KEYS.p,
            ...(recuo > 0 ? { [KEYS.indent]: recuo } : {}),
          }),
          { at: [editor.children.length], select: true }
        );
        editor.tf.focus();
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      Clique para escrever abaixo.
    </button>
  );
}

/** Antes do toggle na lista: assim some junto quando o toggle recolhe. */
export const ContinuarAbaixoKit = [
  createPlatePlugin({
    key: 'continuarAbaixo',
    render: {
      aboveNodes: ({ element, path }) => {
        if (path.length !== 1 || !SEM_SAIDA.includes(element.type)) return;

        return function ComConvite({ children }: PlateElementProps) {
          return (
            <>
              {children}
              <ConviteNoFim element={element} />
            </>
          );
        };
      },
    },
  }),
];
