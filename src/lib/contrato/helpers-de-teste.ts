import type { NoDoContrato } from "./nos";

/** Junta todos os `text` de um nó, inclusive o de peças aninhadas. */
export function textoDe(no: NoDoContrato): string {
  if (typeof no.text === "string") return no.text;
  return (no.children ?? []).map(textoDe).join("");
}

/** Todos os nós de um tipo, em qualquer profundidade, na ordem do texto. */
export function achar(corpo: NoDoContrato[], tipo: string): NoDoContrato[] {
  const achados: NoDoContrato[] = [];
  const ir = (n: NoDoContrato) => {
    if (n.type === tipo) achados.push(n);
    n.children?.forEach(ir);
  };
  corpo.forEach(ir);
  return achados;
}
