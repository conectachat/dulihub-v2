'use client';

import {
  BulletedListRules,
  isOrderedList,
  OrderedListRules,
  TaskListRules,
} from '@platejs/list';
import { ListPlugin } from '@platejs/list/react';
import { KEYS } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { IndentKit, TIPOS_COM_RECUO } from '@/components/editor/plugins/indent-kit';
import { comConteudoJunto } from '@/components/editor/regras-do-toggle';
import { BlockList } from '@/components/ui/block-list';

/** `- `, `1. ` e `[] ` no título de um toggle: o conteúdo vai junto. */
const levandoOConteudo = <R extends { apply: (...args: never[]) => unknown }>(regra: R): R => ({
  ...regra,
  apply: (...args: Parameters<R['apply']>) => {
    const [{ editor }] = args as unknown as [{ editor: PlateEditor }];
    return comConteudoJunto(editor, () => regra.apply(...args));
  },
});

export const ListKit = [
  ...IndentKit,
  ListPlugin.configure({
    inputRules: [
      BulletedListRules.markdown({ variant: '-' }),
      BulletedListRules.markdown({ variant: '*' }),
      OrderedListRules.markdown({ variant: '.' }),
      OrderedListRules.markdown({ variant: ')' }),
      TaskListRules.markdown({ checked: false }),
      TaskListRules.markdown({ checked: true }),
    ].map(levandoOConteudo),
    inject: {
      nodeProps: {
        nodeKey: KEYS.listType,
        query: ({ nodeProps }) => {
          const element = nodeProps.element;

          return !!element?.listStyleType && !isOrderedList(element);
        },
        transformProps: ({ props }) => ({
          ...props,
          role: 'listitem',
          style: {
            ...props.style,
            display: 'list-item',
          },
        }),
      },
      targetPlugins: TIPOS_COM_RECUO,
    },
    render: {
      belowNodes: BlockList,
    },
  }),
];
