import * as Y from "yjs";

/**
 * O texto digitado dentro de pedaços soltos das Observações.
 *
 * Pedaço sem o começo da página não abre como documento — o Yjs espera o que
 * falta. Aqui se lê direto o que cada pedaço acrescenta, na ordem em que foi
 * digitado, sem o que a própria pessoa apagou depois. Serve para copiar, não
 * para remontar a página.
 *
 * Arquivo à parte porque traz o Yjs: quem usa importa sob demanda.
 */
export function textoDosPedacos(pedacos: Uint8Array[]): string {
  if (pedacos.length === 0) return "";
  const { structs, ds } = Y.decodeUpdate(Y.mergeUpdates(pedacos));

  let texto = "";
  for (const s of structs) {
    if (!(s instanceof Y.Item)) continue;
    if (s.content instanceof Y.ContentType) {
      if (texto) texto += "\n";
    } else if (s.content instanceof Y.ContentString) {
      const apagados = ds.clients.get(s.id.client) ?? [];
      texto += s.content.str
        .split("")
        .filter((_, i) => {
          const relogio = s.id.clock + i;
          return !apagados.some((d) => relogio >= d.clock && relogio < d.clock + d.len);
        })
        .join("");
    }
  }
  return texto.trim();
}
