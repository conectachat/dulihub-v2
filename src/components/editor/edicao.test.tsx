import { act, cleanup, render } from "@testing-library/react";
import { slateToDeterministicYjsState } from "@platejs/yjs";
import { YjsPlugin } from "@platejs/yjs/react";
import { BlockSelectionPlugin } from "@platejs/selection/react";
import { TogglePlugin } from "@platejs/toggle/react";
import { KEYS, NodeApi, type TElement } from "platejs";
import { createPlateEditor, Plate, PlateContent, type PlateEditor } from "platejs/react";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { ObservacoesKit } from "@/components/editor/plugins/observacoes-kit";
import {
  alternarLista,
  ampliarSelecao,
  fimDoToggleFechado,
  mudarRecuoDaSelecao,
  soltarBlocos,
} from "@/components/editor/regras-do-toggle";
import {
  alternarBloco,
  insertBlock,
  podeTransformar,
  setBlockType,
  virarBloco,
} from "@/components/editor/transforms";
import { TooltipProvider } from "@/components/ui/tooltip";

/**
 * As regras de edição das Observações, com os plugins de verdade e o Yjs por
 * baixo. Cada prova termina comparando a tela com o documento que é salvo:
 * o que só existe na tela não está salvo.
 */

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
globalThis.matchMedia ??= (() => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})) as unknown as typeof matchMedia;

globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

type Bloco = TElement;
const b = (id: string, type = "p", extra: object = {}, texto = id): Bloco =>
  ({ id, type, children: [{ text: texto }], ...extra }) as Bloco;
const dentro = (id: string, recuo = 1, extra: object = {}) => b(id, "p", { indent: recuo, ...extra });
const codigo = (id: string, ...linhas: string[]): Bloco => ({
  id,
  type: "code_block",
  children: linhas.map((t, i) => b(`${id}${i}`, "code_line", {}, t)),
});

const montados: { editor: PlateEditor; doc: Y.Doc }[] = [];

async function abrir(...valor: Bloco[]) {
  const doc = new Y.Doc();
  const editor = createPlateEditor({
    plugins: [
      ...ObservacoesKit,
      YjsPlugin.configure({
        options: { ydoc: doc, providers: [{ type: "nenhum", connect() {}, destroy() {} } as never] },
      }),
    ],
    skipInitialization: true,
  });
  Y.applyUpdate(doc, await slateToDeterministicYjsState("p", valor));
  await editor.getApi(YjsPlugin).yjs.init({ id: "p", value: null, autoConnect: false });
  await act(async () => {
    render(
      <TooltipProvider>
        <Plate editor={editor}>
          <PlateContent />
        </Plate>
      </TooltipProvider>,
    );
  });
  montados.push({ editor, doc });
  return editor;
}

/** Faz e espera a tela assentar. */
const fazer = (f: () => unknown) =>
  act(async () => {
    await f();
    await new Promise((r) => setTimeout(r, 5));
  });

const cursor = (editor: PlateEditor, i: number, edge: "start" | "end" = "end") =>
  editor.tf.select([i], { edge });
const escrever = async (editor: PlateEditor, texto: string) => {
  for (const letra of texto) await fazer(() => editor.tf.insertText(letra));
};
/** Um bloco por linha: recuo, tipo e texto. */
const mapa = (editor: PlateEditor) =>
  editor.children.map(
    (n) =>
      `${n.indent ?? 0} ${n.listStyleType ?? n.type} ${NodeApi.string(n)}`.trimEnd(),
  );
const aberto = (editor: PlateEditor, id: string) => editor.getOption(TogglePlugin, "isOpen", id);
const alternar = (editor: PlateEditor, id: string) =>
  fazer(() => editor.getApi(TogglePlugin).toggle.toggleIds([id]));
const selecionar = (editor: PlateEditor, ...ids: string[]) =>
  fazer(() => editor.getApi(BlockSelectionPlugin).blockSelection.set(ids));
const tecla = (key: string, extra: object = {}) =>
  fazer(() =>
    document
      .querySelector(".slate-shadow-input")!
      .dispatchEvent(new KeyboardEvent("keydown", {
          key,
          keyCode: { Delete: 46, Backspace: 8, d: 68 }[key],
          bubbles: true,
          cancelable: true,
          ...extra,
        })),
  );
const linhaDe = (editor: PlateEditor) => editor.selection!.anchor.path[0];

afterEach(() => {
  for (const { editor, doc } of montados.splice(0)) {
    const salvo = (doc.get("content", Y.XmlText).toDelta() as { insert: Y.XmlText }[]).map(
      (d) => `${d.insert.getAttribute("indent") ?? 0} ${d.insert.getAttribute("type")}`,
    );
    expect(salvo).toEqual(editor.children.map((n) => `${n.indent ?? 0} ${n.type}`));
  }
  cleanup();
});

describe("apagar encostado num toggle fechado (T1)", () => {
  const FECHADO = [b("A", "toggle"), dentro("um"), dentro("dois")];

  it("Backspace no começo do parágrafo de baixo abre o toggle e não apaga nada", async () => {
    const editor = await abrir(...FECHADO, b("fora"));
    cursor(editor, 3, "start");
    await fazer(() => editor.tf.deleteBackward("character"));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "1 p dois", "0 p fora"]);
    expect(aberto(editor, "A")).toBe(true);
  });

  it("Delete no fim do título também", async () => {
    const editor = await abrir(...FECHADO, b("fora"));
    cursor(editor, 0);
    await fazer(() => editor.tf.deleteForward("character"));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "1 p dois", "0 p fora"]);
    expect(aberto(editor, "A")).toBe(true);
  });

  it("bloco vazio sai sozinho, e o toggle continua fechado", async () => {
    const editor = await abrir(...FECHADO, b("v", "p", {}, ""));
    cursor(editor, 3, "start");
    await fazer(() => editor.tf.deleteBackward("character"));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "1 p dois"]);
    expect(aberto(editor, "A")).toBe(false);
    expect(linhaDe(editor)).toBe(0);

    const outro = await abrir(...FECHADO, b("v", "p", {}, ""), b("fim"));
    cursor(outro, 0);
    await fazer(() => outro.tf.deleteForward("character"));
    expect(mapa(outro)).toEqual(["0 toggle A", "1 p um", "1 p dois", "0 p fim"]);
  });

  it("toggle de título vazio com conteúdo não é vazio: nada muda de dono", async () => {
    const editor = await abrir(...FECHADO, b("B", "toggle", {}, ""), dentro("de B"));
    cursor(editor, 3, "start");
    await fazer(() => editor.tf.deleteBackward("character"));
    expect(mapa(editor)).toEqual([
      "0 toggle A",
      "1 p um",
      "1 p dois",
      "0 toggle",
      "1 p de B",
    ]);
  });
});

describe("o toggle anda inteiro (T2)", () => {
  const valor = () => [
    b("antes"),
    b("A", "toggle"),
    dentro("um"),
    dentro("dois", 2),
    b("depois"),
  ];

  it("a seleção de um toggle leva o conteúdo, e só ele", async () => {
    const editor = await abrir(...valor());
    await selecionar(editor, "A");
    await fazer(() => ampliarSelecao(editor));
    expect([...editor.getOption(BlockSelectionPlugin, "selectedIds")!].sort()).toEqual([
      "A",
      "dois",
      "um",
    ]);
  });

  it("Delete no teclado apaga o toggle com o conteúdo", async () => {
    const editor = await abrir(...valor());
    await selecionar(editor, "A");
    await tecla("Delete");
    expect(mapa(editor)).toEqual(["0 p antes", "0 p depois"]);
  });

  it("Ctrl+D duplica o conteúdo junto", async () => {
    const editor = await abrir(...valor());
    await selecionar(editor, "A");
    await tecla("d", { ctrlKey: true });
    expect(mapa(editor)).toEqual([
      "0 p antes",
      "0 toggle A",
      "1 p um",
      "2 p dois",
      "0 toggle A",
      "1 p um",
      "2 p dois",
      "0 p depois",
    ]);
  });

  it("recortar e colar leva o conteúdo junto", async () => {
    const editor = await abrir(...valor(), b("v", "p", {}, ""));
    await selecionar(editor, "A");
    const dados = new Map<string, string>();
    const clipboardData = {
      getData: (t: string) => dados.get(t) ?? "",
      setData: (t: string, v: string) => dados.set(t, v),
      files: [],
      types: [] as string[],
    };
    await fazer(() => {
      const evento = new Event("cut", { bubbles: true, cancelable: true });
      Object.assign(evento, { clipboardData });
      document.querySelector(".slate-shadow-input")!.dispatchEvent(evento);
    });
    expect(mapa(editor)).toEqual(["0 p antes", "0 p depois", "0 p"]);

    await fazer(() => {
      editor.getApi(BlockSelectionPlugin).blockSelection.deselect();
      cursor(editor, 2);
      editor.tf.insertData(clipboardData as unknown as DataTransfer);
    });
    expect(mapa(editor)).toEqual([
      "0 p antes",
      "0 p depois",
      "0 toggle A",
      "1 p um",
      "2 p dois",
    ]);
  });

  it("Tab no título recua o conteúdo junto, e Shift+Tab desfaz", async () => {
    const editor = await abrir(...valor());
    cursor(editor, 1);
    await fazer(() => editor.tf.tab({ reverse: false }));
    expect(mapa(editor)).toEqual(["0 p antes", "1 toggle A", "2 p um", "3 p dois", "0 p depois"]);
    await fazer(() => editor.tf.tab({ reverse: true }));
    expect(mapa(editor)).toEqual(["0 p antes", "0 toggle A", "1 p um", "2 p dois", "0 p depois"]);
  });

  it("aumentar o recuo pelo menu, também", async () => {
    const editor = await abrir(...valor());
    await selecionar(editor, "A");
    await fazer(() => mudarRecuoDaSelecao(editor, 1));
    expect(mapa(editor)).toEqual(["0 p antes", "1 toggle A", "2 p um", "3 p dois", "0 p depois"]);
  });

  it("Transformar em não amplia", async () => {
    const editor = await abrir(...valor());
    await fazer(() => setBlockType(editor, KEYS.h1, { at: [1] }));
    expect(mapa(editor)).toEqual(["0 p antes", "0 h1 A", "1 p um", "2 p dois", "0 p depois"]);
  });
});

describe("o / respeita o recuo (T3)", () => {
  for (const [tipo, esperado] of [
    [KEYS.callout, ["1 callout"]],
    [KEYS.table, ["1 table"]],
    [KEYS.hr, ["1 hr", "1 p"]],
    [KEYS.toc, ["1 toc"]],
    [KEYS.file, ["1 placeholder"]],
    [KEYS.codeBlock, ["1 code_block"]],
    [KEYS.blockquote, ["1 blockquote"]],
    [KEYS.toggle, ["1 toggle"]],
    [KEYS.h2, ["1 h2"]],
    ["action_two_columns", ["1 column_group"]],
    [KEYS.ul, ["2 disc"]],
  ] as const) {
    it(`/${tipo} entre duas linhas de um toggle fica dentro dele`, async () => {
      const editor = await abrir(b("A", "toggle"), dentro("um"), b("v", "p", { indent: 1 }, ""), dentro("dois"));
      await alternar(editor, "A");
      cursor(editor, 2);
      await fazer(() => insertBlock(editor, tipo, { upsert: true }));
      expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", ...esperado, "1 p dois"]);
    });
  }

  it("Tab dentro da tabela continua sendo da tabela", async () => {
    const editor = await abrir(b("v", "p", {}, ""));
    cursor(editor, 0);
    await fazer(() => insertBlock(editor, KEYS.table, { upsert: true }));
    expect(editor.selection!.anchor.path.slice(0, 3)).toEqual([0, 0, 0]);
    await fazer(() => editor.tf.tab({ reverse: false }));
    expect(editor.selection!.anchor.path.slice(0, 3)).toEqual([0, 0, 1]);
    expect(editor.children[0].indent).toBeUndefined();
  });
});

describe("atalhos de escrita dentro do toggle", () => {
  for (const [digitado, esperado] of [
    ["> ", "1 blockquote"],
    ["```", "1 code_block"],
    ["# ", "1 h1"],
    ["- ", "2 disc"],
    ["---", "1 hr"],
    ["> a", "1 blockquote a"],
    ["```a", "1 code_block a"],
  ]) {
    it(`"${digitado}" não sai do toggle`, async () => {
      const editor = await abrir(b("A", "toggle"), b("v", "p", { indent: 1 }, ""), dentro("dois"));
      await alternar(editor, "A");
      cursor(editor, 1);
      await escrever(editor, digitado);
      expect(mapa(editor)[1]).toBe(esperado);
      expect(mapa(editor).at(-1)).toBe("1 p dois");
    });
  }
});

describe("o toggle só é oferecido onde recolhe (T6)", () => {
  const menuDaBarra = async (editor: PlateEditor) => {
    await fazer(() => editor.tf.insertNodes({ type: "slash_input", trigger: "/", children: [{ text: "" }] } as never));
    const campo = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    await fazer(() => campo.focus());
    return document.body.textContent!;
  };

  it("na raiz sim, em coluna não", async () => {
    const editor = await abrir(b("v", "p", {}, ""));
    cursor(editor, 0);
    expect(await menuDaBarra(editor)).toContain("Toggle (recolhível)");
    cleanup();

    const outro = await abrir(b("v", "p", {}, ""));
    cursor(outro, 0);
    await fazer(() => insertBlock(outro, "action_two_columns", { upsert: true }));
    const texto = await menuDaBarra(outro);
    expect(texto).toContain("Lista de tarefas");
    expect(texto).not.toContain("Toggle (recolhível)");
  });
});

describe("nada some (T4)", () => {
  it("soltar embaixo de um toggle fechado é depois do conteúdo dele", async () => {
    for (const ordem of [["x", "y", "A", "um"], ["A", "um", "x", "y"]]) {
      const pecas: Record<string, Bloco> = { x: b("x"), y: b("y"), A: b("A", "toggle"), um: dentro("um") };
      const editor = await abrir(...ordem.map((id) => pecas[id]), b("fim"));
      const toggle = editor.children.find((n) => n.id === "A") as TElement;
      const fim = fimDoToggleFechado(editor, toggle)!;
      await fazer(() => soltarBlocos(editor, ["x", "y"], fim + 1));
      expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "0 p x", "0 p y", "0 p fim"]);
      expect(aberto(editor, "A")).toBe(false);
    }
  });

  it("Tab no parágrafo abaixo de um toggle fechado o abre", async () => {
    const editor = await abrir(b("A", "toggle"), b("texto"));
    cursor(editor, 1);
    await fazer(() => editor.tf.tab({ reverse: false }));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p texto"]);
    expect(aberto(editor, "A")).toBe(true);
    expect(linhaDe(editor)).toBe(1);
  });

  it("transformar em toggle o bloco acima de linhas recuadas o deixa aberto", async () => {
    const editor = await abrir(b("A"), dentro("um"));
    await fazer(() => setBlockType(editor, KEYS.toggle, { at: [0] }));
    expect(aberto(editor, "A")).toBe(true);
  });

  it("mover um bloco recuado para baixo de um toggle fechado o abre", async () => {
    const editor = await abrir(b("A", "toggle"), b("x"), dentro("solto"));
    await fazer(() => editor.tf.moveNodes({ at: [2], to: [1] }));
    expect(aberto(editor, "A")).toBe(true);
  });

  it("mover um bloco para cima do toggle aberto não o faz parecer vazio", async () => {
    const editor = await abrir(b("A", "toggle"), dentro("um"), b("fim"));
    await alternar(editor, "A");
    await fazer(() => soltarBlocos(editor, ["fim"], 0));
    expect(mapa(editor)).toEqual(["0 p fim", "0 toggle A", "1 p um"]);
    expect(document.body.textContent).not.toContain("Toggle vazio");
  });

  it("escrever em outro lugar não abre toggle nenhum", async () => {
    const editor = await abrir(b("A", "toggle"), dentro("um"), b("fora"));
    cursor(editor, 2);
    await escrever(editor, " mais");
    await fazer(() => editor.tf.insertBreak());
    expect(aberto(editor, "A")).toBe(false);
  });
});

describe("sair pelo teclado (T5, D1)", () => {
  it("Enter em título vazio sem conteúdo vira parágrafo", async () => {
    const editor = await abrir(b("A", "toggle", {}, ""));
    cursor(editor, 0);
    await fazer(() => editor.tf.insertBreak());
    expect(mapa(editor)).toEqual(["0 p"]);
  });

  it("dois Enter no fim do conteúdo saem do toggle", async () => {
    const editor = await abrir(b("A", "toggle"), dentro("um"));
    await alternar(editor, "A");
    cursor(editor, 1);
    await fazer(() => editor.tf.insertBreak());
    await fazer(() => editor.tf.insertBreak());
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "0 p"]);
    expect(linhaDe(editor)).toBe(2);
  });

  it("Enter em linha vazia no meio cria outra, e os de baixo continuam dentro", async () => {
    const editor = await abrir(b("A", "toggle"), b("v", "p", { indent: 1 }, ""), dentro("dois"));
    await alternar(editor, "A");
    cursor(editor, 1);
    await fazer(() => editor.tf.insertBreak());
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p", "1 p", "1 p dois"]);
    expect(linhaDe(editor)).toBe(2);
  });

  it("item de lista vazio: o primeiro Enter tira o marcador e continua dentro", async () => {
    const editor = await abrir(
      b("A", "toggle"),
      b("i", "p", { indent: 2, listStyleType: "disc" }, ""),
    );
    await alternar(editor, "A");
    cursor(editor, 1);
    await fazer(() => editor.tf.insertBreak());
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p"]);
  });

  it("Shift+Tab no meio tira só aquela linha, para logo abaixo do toggle", async () => {
    const editor = await abrir(b("A", "toggle"), dentro("um"), dentro("dois"), dentro("tres"), b("fora"));
    await alternar(editor, "A");
    cursor(editor, 1);
    await fazer(() => editor.tf.tab({ reverse: true }));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p dois", "1 p tres", "0 p um", "0 p fora"]);
    expect(linhaDe(editor)).toBe(3);
  });
});

describe("transformar em (E1)", () => {
  it("tabela não se transforma, e o resto da seleção muda", async () => {
    const editor = await abrir(b("v", "p", {}, ""), b("x"));
    cursor(editor, 0);
    await fazer(() => insertBlock(editor, KEYS.table, { upsert: true }));
    const antes = JSON.stringify(editor.children[0]);
    expect(podeTransformar(editor.children[0])).toBe(false);
    await fazer(() => {
      for (const i of [1, 0]) setBlockType(editor, KEYS.h1, { at: [i] });
    });
    expect(JSON.stringify(editor.children[0])).toBe(antes);
    expect(mapa(editor)[1]).toBe("0 h1 x");
  });

  it("código de 3 linhas e parágrafo viram 4 títulos, na ordem", async () => {
    const editor = await abrir(codigo("c", "a", "b", "c"), b("d"));
    await fazer(() => {
      editor.tf.select({ anchor: editor.api.start([0])!, focus: editor.api.end([1])! });
      setBlockType(editor, KEYS.h1);
    });
    expect(mapa(editor)).toEqual(["0 h1 a", "0 h1 b", "0 h1 c", "0 h1 d"]);
  });

  it("citação dentro de toggle é desembrulhada e continua dentro", async () => {
    const editor = await abrir(b("A", "toggle"), {
      id: "q",
      type: "blockquote",
      indent: 1,
      children: [b("a"), b("c")],
    } as Bloco);
    await fazer(() => setBlockType(editor, KEYS.h2, { at: [1] }));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 h2 a", "1 h2 c"]);
  });

  it("dentro do toggle, virar citação, código ou lista não sai dele", async () => {
    for (const [tipo, esperado] of [
      [KEYS.blockquote, "1 blockquote um"],
      [KEYS.codeBlock, "1 code_block um"],
      [KEYS.ul, "2 disc um"],
    ] as const) {
      const editor = await abrir(b("A", "toggle"), dentro("um"));
      cursor(editor, 1);
      await fazer(() => setBlockType(editor, tipo));
      expect(mapa(editor)).toEqual(["0 toggle A", esperado]);
      expect(editor.children[1].children[0]).not.toHaveProperty("indent");
    }
  });

  it("lista dentro do toggle vira texto dentro do toggle", async () => {
    const editor = await abrir(b("A", "toggle"), dentro("um", 2, { listStyleType: "disc" }));
    cursor(editor, 1);
    await fazer(() => setBlockType(editor, KEYS.p));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um"]);
  });

  it("dois parágrafos viram um bloco de código só", async () => {
    const editor = await abrir(b("a"), b("c"));
    await fazer(() => {
      editor.tf.select({ anchor: editor.api.start([0])!, focus: editor.api.end([1])! });
      setBlockType(editor, KEYS.codeBlock);
    });
    expect(mapa(editor)).toEqual(["0 code_block ac"]);
  });
});

describe("o editor não reescreve o que se digita (E2)", () => {
  for (const texto of [
    "26/11/2026",
    "1/2/2026",
    "203(b)(1)(C)",
    "R$ 1/3",
    "~5 mil",
    "renda <= 5",
    "a >= b != c",
    "x^2 +- 3",
  ]) {
    it(texto, async () => {
      const editor = await abrir(b("v", "p", {}, ""));
      cursor(editor, 0);
      await escrever(editor, texto);
      expect(NodeApi.string(editor.children[0])).toBe(texto);
    });
  }

  it("aspas curvas e setas continuam", async () => {
    const editor = await abrir(b("v", "p", {}, ""));
    cursor(editor, 0);
    await escrever(editor, '"a" -> b');
    expect(NodeApi.string(editor.children[0])).toBe("“a” → b");
  });
});

describe("sempre dá para escrever no fim (E3)", () => {
  for (const tipo of [
    KEYS.hr,
    KEYS.table,
    KEYS.codeBlock,
    "action_three_columns",
    KEYS.toc,
    KEYS.file,
    KEYS.img,
  ]) {
    it(`/${tipo} em página vazia deixa um parágrafo abaixo, sem linha sobrando acima`, async () => {
      const editor = await abrir(b("v", "p", {}, ""));
      cursor(editor, 0);
      await fazer(() => insertBlock(editor, tipo, { upsert: true }));
      expect(editor.children).toHaveLength(2);
      expect(mapa(editor)[1]).toBe("0 p");
      expect(editor.children[0].type).not.toBe("p");
    });
  }

  it("depois de /divisor o cursor está abaixo, e desfazer volta ao que era", async () => {
    const editor = await abrir(b("v", "p", {}, ""));
    cursor(editor, 0);
    await new Promise((r) => setTimeout(r, 600));
    await fazer(() => insertBlock(editor, KEYS.hr, { upsert: true }));
    await escrever(editor, "ok");
    expect(mapa(editor)).toEqual(["0 hr", "0 p ok"]);
    await fazer(() => editor.undo());
    if (editor.children.length > 1) await fazer(() => editor.undo());
    expect(mapa(editor)).toEqual(["0 p"]);
  });

  it("página que termina em divisor: abrir não grava, clicar cria a linha", async () => {
    const editor = await abrir(b("a"), b("h", "hr", {}, ""));
    expect(editor.children).toHaveLength(2);
    const convite = [...document.querySelectorAll("button")].find((x) =>
      x.textContent?.includes("Clique para escrever abaixo"),
    );
    await fazer(() => convite!.click());
    // O foco do Slate se repete 10 ms depois; ninguém digita antes disso.
    await fazer(() => new Promise((r) => setTimeout(r, 30)));
    await escrever(editor, "oi");
    expect(mapa(editor)).toEqual(["0 p a", "0 hr", "0 p oi"]);
  });

  it("excluir o último bloco deixa um parágrafo", async () => {
    const editor = await abrir(b("a"));
    await selecionar(editor, "a");
    await tecla("Backspace");
    expect(mapa(editor)).toEqual(["0 p"]);
  });
});

describe("ajustes menores", () => {
  it("colunas deixam o cursor na primeira (M2)", async () => {
    const editor = await abrir(b("v", "p", {}, ""));
    cursor(editor, 0);
    await fazer(() => insertBlock(editor, "action_two_columns", { upsert: true }));
    expect(editor.selection!.anchor.path.slice(0, 2)).toEqual([0, 0]);
  });

  it("Tab na última célula cria uma linha (M4)", async () => {
    const editor = await abrir(b("v", "p", {}, ""));
    cursor(editor, 0);
    await fazer(() => insertBlock(editor, KEYS.table, { upsert: true }));
    for (let i = 0; i < 4; i++) await fazer(() => editor.tf.tab({ reverse: false }));
    expect(editor.children[0].children).toHaveLength(3);
    expect(editor.selection!.anchor.path.slice(0, 3)).toEqual([0, 2, 0]);
  });

  it("--- vira divisor sem texto dentro (M5)", async () => {
    const editor = await abrir(b("a"), b("v", "p", {}, ""));
    cursor(editor, 1);
    await escrever(editor, "---");
    expect(mapa(editor)).toEqual(["0 p a", "0 hr", "0 p"]);
    expect(linhaDe(editor)).toBe(2);
  });
});

/** A área de transferência com o que estava selecionado em outra página. */
async function copiado(...valor: Bloco[]) {
  const origem = await abrir(...valor);
  const dados = new Map<string, string>();
  const clipboardData = {
    getData: (t: string) => dados.get(t) ?? "",
    setData: (t: string, v: string) => dados.set(t, v),
    files: [],
    types: [] as string[],
  };
  await selecionar(origem, ...valor.map((v) => v.id as string));
  await fazer(() => {
    const evento = new Event("copy", { bubbles: true, cancelable: true });
    Object.assign(evento, { clipboardData });
    document.querySelector(".slate-shadow-input")!.dispatchEvent(evento);
  });
  cleanup();
  return clipboardData as unknown as DataTransfer;
}

describe("diminuir o recuo de quem já está na margem", () => {
  const valor = () => [b("A", "toggle"), dentro("um"), dentro("dois", 2), b("fora")];
  const igual = ["0 toggle A", "1 p um", "2 p dois", "0 p fora"];

  it("Shift+Tab no título não tira o conteúdo de dentro, aberto ou fechado", async () => {
    for (const abre of [false, true]) {
      const editor = await abrir(...valor());
      if (abre) await alternar(editor, "A");
      cursor(editor, 0);
      await fazer(() => editor.tf.tab({ reverse: true }));
      await fazer(() => editor.tf.tab({ reverse: true }));
      expect(mapa(editor)).toEqual(igual);
    }
  });

  it("pelo menu, e com a seleção pegando título e linhas", async () => {
    const editor = await abrir(...valor());
    await selecionar(editor, "A");
    await fazer(() => mudarRecuoDaSelecao(editor, -1));
    expect(mapa(editor)).toEqual(igual);

    await fazer(() =>
      editor.tf.select({ anchor: editor.api.start([0])!, focus: editor.api.end([1])! }),
    );
    await fazer(() => editor.tf.tab({ reverse: true }));
    expect(mapa(editor)).toEqual(igual);
  });

  it("na seleção mista, quem pode recuar recua", async () => {
    const editor = await abrir(...valor().slice(0, 2), b("B", "toggle", { indent: 1 }), dentro("deB", 2), b("C", "toggle"), dentro("deC"));
    await selecionar(editor, "B", "C");
    await fazer(() => mudarRecuoDaSelecao(editor, -1));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "0 toggle B", "1 p deB", "0 toggle C", "1 p deC"]);
  });
});

describe("transformar citação com imagem ou tabela", () => {
  const imagem = { id: "img", type: "img", url: "/x.png", children: [{ text: "" }] } as Bloco;
  const citacao = (...children: Bloco[]) => ({ id: "Q", type: "blockquote", children }) as Bloco;

  it("a imagem continua imagem, em qualquer tipo", async () => {
    for (const tipo of [KEYS.h1, KEYS.p, KEYS.codeBlock, KEYS.ul]) {
      const editor = await abrir(citacao(b("a"), imagem, b("c")), b("fim"));
      await fazer(() => setBlockType(editor, tipo, { at: [0] }));
      expect(editor.children.map((n) => n.url ?? NodeApi.string(n))).toEqual(["a", "/x.png", "c", "fim"]);
      expect(editor.children[1].type).toBe("img");
    }
  });

  it("o atalho que desfaz a citação também a mantém", async () => {
    const editor = await abrir(citacao(b("a"), imagem), b("fim"));
    editor.tf.select([0, 0], { edge: "end" });
    await fazer(() => alternarBloco(editor, KEYS.blockquote));
    expect(editor.children.map((n) => n.type)).toEqual(["p", "img", "p"]);
  });

  it("a tabela continua tabela", async () => {
    const tabela = { id: "T", type: "table", children: [{ type: "tr", children: [{ type: "td", children: [b("cel")] }] }] } as Bloco;
    const editor = await abrir(citacao(b("a"), tabela), b("fim"));
    await fazer(() => setBlockType(editor, KEYS.h1, { at: [0] }));
    expect(editor.children.map((n) => n.type)).toEqual(["h1", "table", "p"]);
  });

  it("vários parágrafos da mesma citação selecionados: uma vez só, sem erro", async () => {
    for (const quantos of [2, 3]) {
      const linhas = ["a", "b", "c"].slice(0, quantos);
      const editor = await abrir(citacao(...linhas.map((l) => b(l))));
      await fazer(() => setBlockType(editor, KEYS.h1, { at: linhas.map((_, i) => [0, i]) }));
      expect(mapa(editor)).toEqual(linhas.map((l) => `0 h1 ${l}`));
      expect(editor.children.every((n) => (n.children as object[]).every((f) => !("type" in f)))).toBe(true);
    }
  });
});

describe("o cursor fica onde estava ao virar citação ou código", () => {
  it("no começo e no meio do texto", async () => {
    for (const tipo of [KEYS.blockquote, KEYS.codeBlock]) {
      for (const offset of [0, 3]) {
        const editor = await abrir(b("x", "p", {}, "texto"), b("fim"));
        editor.tf.select({ path: [0, 0], offset });
        await fazer(() => virarBloco(editor, tipo));
        await escrever(editor, "X");
        expect(NodeApi.string(editor.children[0])).toBe(offset ? "texXto" : "Xtexto");
      }
    }
  });

  it("com vários blocos, a seleção continua a mesma", async () => {
    for (const tipo of [KEYS.blockquote, KEYS.codeBlock]) {
      const editor = await abrir(b("um"), b("dois"), b("fim"));
      editor.tf.select({ anchor: { path: [0, 0], offset: 1 }, focus: { path: [1, 0], offset: 2 } });
      await fazer(() => setBlockType(editor, tipo));
      expect(editor.selection).toEqual({
        anchor: { path: [0, 0, 0], offset: 1 },
        focus: { path: [0, 1, 0], offset: 2 },
      });
    }
  });
});

describe("o que entra no meio de um toggle não toma as linhas de baixo (T2)", () => {
  const A = () => [b("A", "toggle"), dentro("um"), dentro("dois")];

  it("soltar um toggle, ou um parágrafo, entre duas linhas", async () => {
    const editor = await abrir(...A(), b("B", "toggle"), dentro("deB"), b("x"));
    await alternar(editor, "A");
    await fazer(() => soltarBlocos(editor, ["B", "deB"], 2));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "1 toggle B", "2 p deB", "1 p dois", "0 p x"]);
    expect(aberto(editor, "B")).toBe(false);

    await fazer(() => soltarBlocos(editor, ["x"], 1));
    expect(mapa(editor).slice(0, 3)).toEqual(["0 toggle A", "1 p x", "1 p um"]);
  });

  it("soltar depois do conteúdo, ou entre blocos comuns, não muda recuo", async () => {
    const editor = await abrir(...A(), b("y"), b("x"));
    await fazer(() => soltarBlocos(editor, ["x"], 3));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "1 p dois", "0 p x", "0 p y"]);

    const lista = await abrir(dentro("a", 1, { listStyleType: "disc" }), dentro("b", 2, { listStyleType: "disc" }), b("x"));
    await fazer(() => soltarBlocos(lista, ["x"], 1));
    expect(lista.children[1].indent).toBeUndefined();
  });

  it("colar um toggle numa linha vazia de dentro", async () => {
    const dados = await copiado(b("T", "toggle"), dentro("t1"));
    const editor = await abrir(b("A", "toggle"), b("v", "p", { indent: 1 }, ""), dentro("dois"));
    await alternar(editor, "A");
    cursor(editor, 1);
    await fazer(() => editor.tf.insertData(dados));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 toggle T", "2 p t1", "1 p dois"]);
  });

  it("colar dois parágrafos no título fechado: o conteúdo fica, e o colado aparece", async () => {
    const dados = await copiado(b("x"), b("y"));
    const editor = await abrir(...A());
    cursor(editor, 0);
    await fazer(() => editor.tf.insertData(dados));
    expect(mapa(editor)).toEqual(["0 toggle Ax", "1 p y", "1 p um", "1 p dois"]);
    expect(aberto(editor, "A")).toBe(true);
  });

  it("Ctrl+Enter no título vai para depois do conteúdo; numa linha de dentro, fica dentro", async () => {
    const editor = await abrir(...A(), b("fora"));
    cursor(editor, 0);
    await fazer(() => editor.tf.insertExitBreak());
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "1 p dois", "0 p", "0 p fora"]);
    expect(linhaDe(editor)).toBe(3);
    expect(aberto(editor, "A")).toBe(false);

    await alternar(editor, "A");
    cursor(editor, 1);
    await fazer(() => editor.tf.insertExitBreak());
    expect(mapa(editor).slice(0, 4)).toEqual(["0 toggle A", "1 p um", "1 p", "1 p dois"]);
    expect(linhaDe(editor)).toBe(2);
  });
});

describe("o título de um toggle com conteúdo", () => {
  it("Backspace no começo não passa o conteúdo para o toggle de cima", async () => {
    const editor = await abrir(b("A", "toggle"), dentro("um"), b("B", "toggle"), dentro("deB"));
    await alternar(editor, "A");
    cursor(editor, 2, "start");
    await fazer(() => editor.tf.deleteBackward("character"));
    expect(mapa(editor)).toEqual(["0 toggle A", "1 p um", "0 toggle B", "1 p deB"]);
    // A tecla não fica sem resposta: o cursor sobe.
    expect(editor.selection!.anchor).toEqual({ path: [1, 0], offset: 2 });
  });

  it("Backspace também não o junta com o título de cima", async () => {
    for (const valor of [
      [b("A", "toggle"), b("B", "toggle"), dentro("deB")],
      [b("A", "toggle"), b("B", "toggle", { indent: 1 }), dentro("deB", 2), dentro("dois")],
    ]) {
      const editor = await abrir(...valor);
      await alternar(editor, "A");
      const antes = mapa(editor);
      cursor(editor, 1, "start");
      await fazer(() => editor.tf.deleteBackward("character"));
      expect(mapa(editor)).toEqual(antes);
      expect(editor.selection!.anchor).toEqual({ path: [0, 0], offset: 1 });
    }
  });

  it("toggle vazio acima sai, e o de baixo fica inteiro", async () => {
    const editor = await abrir(b("A", "toggle", {}, ""), b("B", "toggle"), dentro("deB"));
    cursor(editor, 1, "start");
    await fazer(() => editor.tf.deleteBackward("character"));
    expect(mapa(editor)).toEqual(["0 toggle B", "1 p deB"]);
  });

  it("Enter no começo de um toggle com marcador não põe a linha no toggle de cima", async () => {
    const editor = await abrir(
      b("C", "toggle", { indent: 1 }),
      b("B", "toggle", { indent: 2, listStyleType: "disc" }),
      dentro("deB", 3),
    );
    cursor(editor, 1, "start");
    await fazer(() => editor.tf.insertBreak());
    expect(mapa(editor)).toEqual(["1 toggle C", "1 p", "2 disc B", "3 p deB"]);
  });

  for (const digitado of ["- ", "1. ", "[] "]) {
    it(`"${digitado}" no começo leva o conteúdo junto, e desfazer volta`, async () => {
      const valor = [
        b("A", "toggle"),
        b("B", "toggle", { indent: 1 }),
        dentro("deB", 2),
        dentro("dois"),
      ];
      const editor = await abrir(...valor);
      await alternar(editor, "A");
      await alternar(editor, "B");
      const antes = mapa(editor);
      cursor(editor, 1, "start");
      await escrever(editor, digitado);
      expect(editor.children[1].listStyleType).toBeTruthy();
      expect(editor.children.map((n) => n.indent ?? 0)).toEqual([0, 2, 3, 1]);
      for (let i = 0; i < 5 && editor.children[1].listStyleType; i++) {
        await fazer(() => editor.tf.undo());
      }
      expect(editor.children.map((n) => n.indent ?? 0)).toEqual([0, 1, 2, 1]);
      expect(antes).toHaveLength(editor.children.length);
    });
  }

  it("o botão de lista também, com um toggle dentro do outro, e o segundo toque desfaz", async () => {
    const editor = await abrir(b("A", "toggle"), b("B", "toggle", { indent: 1 }), dentro("deB", 2));
    await alternar(editor, "A");
    await alternar(editor, "B");
    const antes = mapa(editor);
    editor.tf.select([]);
    await fazer(() => alternarLista(editor, { listStyleType: "disc" }));
    const [a, dentroDeA, dentroDeB] = editor.children.map((n) => Number(n.indent));
    expect(dentroDeA - 1).toBeGreaterThan(a);
    expect(dentroDeB - 1).toBeGreaterThan(dentroDeA);
    await fazer(() => alternarLista(editor, { listStyleType: "disc" }));
    expect(mapa(editor)).toEqual(antes);
  });

  it("fora de um toggle, Backspace continua juntando com a linha de cima", async () => {
    const editor = await abrir(b("antes"), b("B", "toggle"));
    cursor(editor, 1, "start");
    await fazer(() => editor.tf.deleteBackward("character"));
    await fazer(() => editor.tf.deleteBackward("character"));
    expect(editor.children).toHaveLength(1);
  });

  it("Enter no começo abre uma linha acima, e o título fica com o conteúdo", async () => {
    for (const abre of [false, true]) {
      const editor = await abrir(b("A", "toggle"), dentro("um"), b("fora"));
      if (abre) await alternar(editor, "A");
      cursor(editor, 0, "start");
      await fazer(() => editor.tf.insertBreak());
      expect(mapa(editor)).toEqual(["0 p", "0 toggle A", "1 p um", "0 p fora"]);
      expect(linhaDe(editor)).toBe(1);
      expect(aberto(editor, "A")).toBe(abre);
    }
  });
});
