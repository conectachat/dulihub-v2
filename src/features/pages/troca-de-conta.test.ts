// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { beforeEach, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { filaDoUsuario } from "@/lib/local/sincronizador";
import { esquecerUsuarioLocal, usuarioLocal } from "@/lib/local/usuario";

import { clienteFalso, novoMundo, type Mundo } from "./supabase-falso";

/**
 * Outra pessoa entra na mesma aba, sem recarregar (S4, D3).
 *
 * Entrar e sair não recarregam o app, então o que está em memória atravessa a
 * troca. O provedor sabia da sessão nova e o depósito ainda abria o aparelho
 * da anterior: o texto dela subia em nome de quem entrou.
 */

let mundo: Mundo;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => clienteFalso(mundo) }));
const { ProvedorSupabase } = await import("./provedor-supabase");

const PAGINA = "11111111-1111-4111-8111-111111111111";
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const guardados = (quem: string) => filaDoUsuario(quem).observacoes.count();

async function abrir() {
  const doc = new Y.Doc();
  const provedor = new ProvedorSupabase({ doc, paginaId: PAGINA, organizationId: "org" });
  await provedor.abrir();
  return { doc, provedor };
}

beforeEach(async () => {
  mundo = novoMundo(PAGINA);
  mundo.usuario = "ana";
  esquecerUsuarioLocal();
  await usuarioLocal();
  for (const quem of ["ana", "bia"]) await filaDoUsuario(quem).observacoes.clear();
});

it("o texto parado da anterior não sobe em nome de quem entrou", async () => {
  const doc = new Y.Doc();
  doc.getText("t").insert(0, "da Ana");
  await filaDoUsuario("ana").observacoes.add({
    page_id: PAGINA,
    organization_id: "org",
    // O jsdom tem outro Uint8Array: a cópia volta igual do IndexedDB falso.
    update: Y.encodeStateAsUpdate(doc),
    criada_em: "2026-12-24T10:00:00Z",
  });

  mundo.usuario = "bia";
  const bia = await abrir();
  await esperar(50);
  expect(mundo.updates).toHaveLength(0);
  expect(bia.doc.getText("t").toString()).toBe("");
  expect(await guardados("ana")).toBe(1);
  bia.provedor.destroy();
});

it("o que quem entrou escreve fica guardado como dela", async () => {
  mundo.usuario = "bia";
  const bia = await abrir();
  mundo.usuario = null as never; // a sessão some: nada sobe, tudo fica guardado
  bia.doc.getText("t").insert(0, "da Bia");
  await esperar(50);
  expect(await guardados("bia")).toBe(1);
  expect(await guardados("ana")).toBe(0);
  bia.provedor.destroy();
});
