'use client';

import * as React from 'react';

import type { PlateElementProps } from 'platejs/react';

import { useToggleButton, useToggleButtonState } from '@platejs/toggle/react';
import { ChevronRight } from 'lucide-react';
import { type TElement, PathApi } from 'platejs';
import {
  PlateElement,
  useEditorRef,
  useEditorSelector,
  useReadOnly,
} from 'platejs/react';

import {
  escreverDentroDoToggle,
  toggleVazio,
} from '@/components/editor/toggle-vazio';
import { Button } from '@/components/ui/button';

export function ToggleElement(props: PlateElementProps) {
  const element = props.element;
  const state = useToggleButtonState(element.id as string);
  const { buttonProps, open } = useToggleButton(state);

  return (
    <PlateElement {...props} className="pl-6">
      <Button
        size="icon"
        variant="ghost"
        className="-left-0.5 absolute top-0 size-6 cursor-pointer select-none items-center justify-center rounded-md p-px text-muted-foreground transition-colors hover:bg-accent [&_svg]:size-4"
        contentEditable={false}
        aria-label={open ? 'Fechar toggle' : 'Abrir toggle'}
        aria-expanded={open}
        {...buttonProps}
      >
        <ChevronRight
          className={
            open
              ? 'rotate-90 transition-transform duration-75'
              : 'rotate-0 transition-transform duration-75'
          }
        />
      </Button>
      {props.children}
      {open && <ConviteDoToggleVazio element={element} />}
    </PlateElement>
  );
}

/**
 * Como no Notion: aberto e sem nada dentro, o toggle oferece onde escrever. O
 * parágrafo só nasce no clique — abrir para olhar não altera a página.
 */
function ConviteDoToggleVazio({ element }: { element: TElement }) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const vazio = useEditorSelector(
    (editor) => {
      // Pelo id: `findPath` ainda devolve o lugar antigo quando um bloco
      // acaba de ser movido para cima deste.
      const path = editor.api.node({ id: element.id as string, at: [] })?.[1];
      if (!path) return false;
      return toggleVazio(
        element,
        editor.api.node<TElement>(PathApi.next(path))?.[0]
      );
    },
    [element]
  );

  if (!vazio || readOnly) return null;

  return (
    <button
      type="button"
      className="block w-full cursor-text select-none py-1 text-left text-muted-foreground/80 hover:text-muted-foreground"
      contentEditable={false}
      onClick={() => escreverDentroDoToggle(editor, element)}
      onMouseDown={(e) => e.preventDefault()}
    >
      Toggle vazio. Clique para escrever dentro.
    </button>
  );
}
