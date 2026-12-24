"use client";

import { useSyncExternalStore } from "react";

/**
 * O navegador está com rede? Acompanha os eventos `online`/`offline`.
 *
 * `useSyncExternalStore`, e não `useState` acertado num efeito: ler
 * `navigator.onLine` na montagem e gravar em estado é o `setState` dentro de
 * `useEffect` que esta base não aceita. No servidor, e na primeira pintura,
 * vale "com rede" — é o caso comum, e o botão não pisca desabilitado.
 */
function assinar(avisar: () => void) {
  window.addEventListener("online", avisar);
  window.addEventListener("offline", avisar);
  return () => {
    window.removeEventListener("online", avisar);
    window.removeEventListener("offline", avisar);
  };
}

export function useComInternet(): boolean {
  return useSyncExternalStore(
    assinar,
    () => navigator.onLine,
    () => true,
  );
}
