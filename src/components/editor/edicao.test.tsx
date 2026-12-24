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
  ampliarSelecao,
  fimDoToggleFechado,
  moverParaDepoisDe,
  mudarRecuoDaSelecao,
} from "@/components/editor/regras-do-toggle";
import {
  insertBlock,
  podeTransformar,
  setBlockType,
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
      await fazer(() => moverParaDepoisDe(editor, ["x", "y"], editor.children[fim].id as string));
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
