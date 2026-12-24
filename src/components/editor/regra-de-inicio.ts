import { createRuleFactory, KEYS } from 'platejs';
import type { PlateEditor } from 'platejs/react';

/**
 * Atalho digitado no começo da linha. As regras do Plate para divisor, citação
 * e código trocam o bloco sem levar o recuo, e ele saía do toggle.
 */
export const regraDeInicio = (
  match: RegExp,
  trigger: string,
  aplicar: (editor: PlateEditor) => void
) =>
  createRuleFactory({
    type: 'blockStart',
    match,
    trigger,
    enabled: ({ editor }) =>
      !editor.api.some({ match: { type: KEYS.codeBlock } }),
    apply: ({ editor }, { range }) => {
      editor.tf.delete({ at: range });
      aplicar(editor as PlateEditor);
      return true;
    },
  })();
