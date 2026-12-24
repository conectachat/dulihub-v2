'use client';

import { IndentPlugin } from '@platejs/indent/react';
import { KEYS } from 'platejs';

/**
 * Quem pode ter recuo. Tipo fora daqui perde o dele na hora, e o recuo é o que
 * mantém o bloco dentro do toggle.
 */
export const TIPOS_COM_RECUO = [
  ...KEYS.heading,
  KEYS.p,
  KEYS.blockquote,
  KEYS.codeBlock,
  KEYS.toggle,
  KEYS.img,
  KEYS.callout,
  KEYS.table,
  KEYS.columnGroup,
  KEYS.hr,
  KEYS.toc,
  KEYS.file,
  KEYS.audio,
  KEYS.video,
  KEYS.mediaEmbed,
  KEYS.placeholder,
];

export const IndentKit = [
  IndentPlugin.configure({
    inject: {
      targetPlugins: TIPOS_COM_RECUO,
    },
    options: {
      offset: 24,
    },
  }),
];
