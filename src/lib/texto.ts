/** Tira acento e cedilha: "Conceição" vira "Conceicao". Não mexe em maiúsculas. */
export function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
