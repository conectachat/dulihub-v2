'use client';

import {
  TableCellHeaderPlugin,
  TableCellPlugin,
  TablePlugin,
  TableRowPlugin,
} from '@platejs/table/react';

import { type TElement, KEYS } from 'platejs';
import { createPlatePlugin } from 'platejs/react';

import {
  TableCellElement,
  TableCellHeaderElement,
  TableElement,
  TableRowElement,
} from '@/components/ui/table-node';

/** Tab na última célula cria uma linha, como no Notion e no Word. */
const LinhaNovaNoTab = createPlatePlugin({
  key: 'linhaNovaNoTab',
}).overrideEditor(({ editor, tf: { tab } }) => ({
  transforms: {
    tab(options) {
      const celula = editor.api.above({
        match: { type: [KEYS.td, KEYS.th] },
      });
      const tabela = editor.api.above<TElement>({ match: { type: KEYS.table } });

      if (!options.reverse && celula && tabela && editor.api.isCollapsed()) {
        const linhas = tabela[0].children as TElement[];
        const [linha, coluna] = celula[1].slice(-2);

        if (
          linha === linhas.length - 1 &&
          coluna === linhas[linha].children.length - 1
        ) {
          editor.getTransforms(TablePlugin).insert.tableRow();
          const inicio = editor.api.start(tabela[1].concat(linha + 1, 0));
          if (inicio) editor.tf.select(inicio);
          return true;
        }
      }
      return tab(options);
    },
  },
}));

export const TableKit = [
  TablePlugin.withComponent(TableElement),
  TableRowPlugin.withComponent(TableRowElement),
  TableCellPlugin.withComponent(TableCellElement),
  TableCellHeaderPlugin.withComponent(TableCellHeaderElement),
  LinhaNovaNoTab,
];
