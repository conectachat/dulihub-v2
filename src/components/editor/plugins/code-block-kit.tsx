'use client';

import {
  CodeBlockPlugin,
  CodeLinePlugin,
  CodeSyntaxPlugin,
} from '@platejs/code-block/react';
import { all, createLowlight } from 'lowlight';
import { KEYS } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { regraDeInicio } from '@/components/editor/regra-de-inicio';
import { alternarBloco, virarBloco } from '@/components/editor/transforms';

import {
  CodeBlockElement,
  CodeLineElement,
  CodeSyntaxLeaf,
} from '@/components/ui/code-block-node';

const lowlight = createLowlight(all);

export const CodeBlockKit = [
  CodeBlockPlugin.configure({
    inputRules: [
      regraDeInicio(/^``$/, '`', (editor) => virarBloco(editor, KEYS.codeBlock)),
    ],
    node: { component: CodeBlockElement },
    options: { lowlight },
    shortcuts: {
      toggle: {
        keys: 'mod+alt+8',
        handler: ({ editor }) =>
          alternarBloco(editor as PlateEditor, KEYS.codeBlock),
      },
    },
  }),
  CodeLinePlugin.withComponent(CodeLineElement),
  CodeSyntaxPlugin.withComponent(CodeSyntaxLeaf),
];
