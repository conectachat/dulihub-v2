'use client';

import { AlignKit } from '@/components/editor/plugins/align-kit';
import { AutoformatKit } from '@/components/editor/plugins/autoformat-kit';
import { BasicNodesKit } from '@/components/editor/plugins/basic-nodes-kit';
import { BlockMenuKit } from '@/components/editor/plugins/block-menu-kit';
import { BlockPlaceholderKit } from '@/components/editor/plugins/block-placeholder-kit';
import { CalloutKit } from '@/components/editor/plugins/callout-kit';
import { CodeBlockKit } from '@/components/editor/plugins/code-block-kit';
import { ColumnKit } from '@/components/editor/plugins/column-kit';
import { ContinuarAbaixoKit } from '@/components/editor/plugins/continuar-abaixo-kit';
import { CursorOverlayKit } from '@/components/editor/plugins/cursor-overlay-kit';
import { DateKit } from '@/components/editor/plugins/date-kit';
import { DndKit } from '@/components/editor/plugins/dnd-kit';
import { EmojiKit } from '@/components/editor/plugins/emoji-kit';
import { ExitBreakKit } from '@/components/editor/plugins/exit-break-kit';
import { FloatingToolbarKit } from '@/components/editor/plugins/floating-toolbar-kit';
import { FontKit } from '@/components/editor/plugins/font-kit';
import { LinkKit } from '@/components/editor/plugins/link-kit';
import { ListKit } from '@/components/editor/plugins/list-kit';
import { MarkdownKit } from '@/components/editor/plugins/markdown-kit';
import { MediaKit } from '@/components/editor/plugins/media-kit';
import { MentionKit } from '@/components/editor/plugins/mention-kit';
import { SlashKit } from '@/components/editor/plugins/slash-kit';
import { TableKit } from '@/components/editor/plugins/table-kit';
import { TocKit } from '@/components/editor/plugins/toc-kit';
import { ToggleKit } from '@/components/editor/plugins/toggle-kit';

/** Tudo o que o editor das Observações tem, menos o Yjs, que é por página. */
export const ObservacoesKit = [
  ...BasicNodesKit,
  ...CodeBlockKit,
  ...ContinuarAbaixoKit,
  ...ToggleKit,
  // Depois do toggle, que traz o recuo consigo: quem vem depois decide antes, e
  // o Tab dentro da tabela é dela, não do recuo.
  ...TableKit,
  ...TocKit,
  ...MediaKit,
  ...CalloutKit,
  ...ColumnKit,
  ...DateKit,
  ...LinkKit,
  ...MentionKit,
  ...FontKit,
  ...ListKit,
  ...AlignKit,
  ...EmojiKit,
  ...SlashKit,
  ...AutoformatKit,
  ...ExitBreakKit,
  ...BlockMenuKit,
  ...DndKit,
  ...BlockPlaceholderKit,
  ...FloatingToolbarKit,
  ...MarkdownKit,
  ...CursorOverlayKit,
];
