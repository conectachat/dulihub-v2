import { act, fireEvent, render, screen } from "@testing-library/react";
import { createPlateEditor, Plate, PlateContent } from "platejs/react";
import type { TElement } from "platejs";
import { TogglePlugin } from "@platejs/toggle/react";
import { describe, expect, it } from "vitest";

import { ToggleKit } from "@/components/editor/plugins/toggle-kit";
import { toggleVazio } from "@/components/editor/toggle-vazio";

/**
 * O defeito de 24/dez: dois toggles criados em seguida, e abrir o primeiro só
 * girava a seta — não havia onde clicar para escrever dentro.
 */

const bloco = (id: string, type: string, extra: object = {}): TElement => ({
  id,
  type,
  children: [{ text: id }],
  ...extra,
});

const CONVITE = /Toggle vazio/;

function abrir(value: TElement[], readOnly = false) {
  const editor = createPlateEditor({ plugins: ToggleKit, value });
  render(
    <Plate editor={editor} readOnly={readOnly}>
      <PlateContent />
    </Plate>,
  );
  return editor;
}

const alternar = (editor: ReturnType<typeof abrir>, id: string) =>
  act(async () => editor.getApi(TogglePlugin).toggle.toggleIds([id]));

describe("toggleVazio", () => {
  it("é vazio quando o bloco seguinte não tem recuo maior, ou não existe", () => {
    const a = bloco("a", "toggle");
    expect(toggleVazio(a, undefined)).toBe(true);
    expect(toggleVazio(a, bloco("b", "toggle"))).toBe(true);
    expect(toggleVazio(a, bloco("b", "p", { indent: 1 }))).toBe(false);
  });

  it("compara com o recuo do próprio toggle", () => {
    const a = bloco("a", "toggle", { indent: 1 });
    expect(toggleVazio(a, bloco("b", "p", { indent: 1 }))).toBe(true);
    expect(toggleVazio(a, bloco("b", "p", { indent: 2 }))).toBe(false);
  });

  it("item de lista conta um recuo a menos, como no Plate", () => {
    const a = bloco("a", "toggle");
    expect(toggleVazio(a, bloco("b", "p", { indent: 1, listStyleType: "disc" }))).toBe(true);
    expect(toggleVazio(a, bloco("b", "p", { indent: 2, listStyleType: "disc" }))).toBe(false);
  });
});

describe("toggle aberto e vazio", () => {
  it("convida a escrever, e o clique põe o cursor dentro dele", async () => {
    const editor = abrir([bloco("a", "toggle"), bloco("b", "toggle")]);
    expect(screen.queryByText(CONVITE)).toBeNull();

    await alternar(editor, "a");
    await act(async () => {
      fireEvent.click(screen.getByText(CONVITE));
    });

    expect(editor.children).toHaveLength(3);
    expect(editor.children[1]).toMatchObject({ type: "p", indent: 1 });
    expect(editor.children[2]).toMatchObject({ id: "b", type: "toggle" });
    expect(editor.selection?.anchor.path).toEqual([1, 0]);
    expect(screen.queryByText(CONVITE)).toBeNull();

    await act(async () => editor.tf.insertText("Reunião"));
    expect(editor.children[1].children).toEqual([{ text: "Reunião" }]);
  });

  it("dentro de outro toggle, o recuo acompanha", async () => {
    const editor = abrir([bloco("a", "toggle"), bloco("b", "toggle", { indent: 1 })]);
    await alternar(editor, "a");
    await alternar(editor, "b");
    await act(async () => {
      fireEvent.click(screen.getByText(CONVITE));
    });
    expect(editor.children[2]).toMatchObject({ type: "p", indent: 2 });
  });

  it("não convida quando já há conteúdo, nem em só leitura", async () => {
    const cheio = abrir([bloco("a", "toggle"), bloco("b", "p", { indent: 1 })]);
    await alternar(cheio, "a");
    expect(screen.queryByText(CONVITE)).toBeNull();

    const leitura = abrir([bloco("c", "toggle")], true);
    await alternar(leitura, "c");
    expect(screen.queryByText(CONVITE)).toBeNull();
  });
});
