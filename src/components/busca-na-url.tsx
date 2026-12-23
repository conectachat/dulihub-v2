"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Botões de escolha única ao lado da busca; `valor` vazio tira a chave da URL. */
export type FiltroNaUrl = {
  chave: string;
  rotulo: string;
  opcoes: { valor: string; nome: string }[];
};

/** O endereço `base` com as mudanças; valor vazio tira a chave, e volta à primeira página. */
function comMudancas(base: string, mudancas: Record<string, string>): string {
  const sp = new URLSearchParams(base);
  for (const [chave, valor] of Object.entries(mudancas)) {
    if (valor) sp.set(chave, valor);
    else sp.delete(chave);
  }
  sp.delete("pagina");
  return sp.toString();
}

const termoDe = (endereco: string) => new URLSearchParams(endereco).get("q") ?? "";

/**
 * O campo de busca de uma lista, guardado na URL (`?q=`), na rota atual, com
 * um filtro opcional ao lado (`?<chave>=`).
 *
 * Estado na URL em vez de no componente: a busca sobrevive a recarregar a
 * página, pode ser compartilhada por link, e a lista continua sendo buscada
 * no servidor — o navegador nunca recebe o que o filtro escondeu.
 *
 * Buscar de novo tira o `?pagina=`: a busca nova pode ter uma página só.
 *
 * A URL só muda quando o servidor responde. Por isso cada navegação parte do
 * último endereço *pedido*, não do que está na barra: senão, digitar e clicar
 * num filtro antes da resposta perderia um dos dois.
 */
export function BuscaNaUrl({
  placeholder,
  rotulo,
  filtro,
}: {
  placeholder: string;
  rotulo: string;
  filtro?: FiltroNaUrl;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const naUrl = useSearchParams().toString();
  const [, startTransition] = useTransition();

  const [termo, setTermo] = useState(termoDe(naUrl));
  const [ultimaUrl, setUltimaUrl] = useState(naUrl);
  /** Endereços pedidos daqui que ainda não chegaram, do mais antigo ao mais novo. */
  const [pedidos, setPedidos] = useState<string[]>([]);

  // Ajuste durante a renderização e não em efeito — React refaz a renderização
  // na hora, antes de pintar.
  if (naUrl !== ultimaUrl) {
    setUltimaUrl(naUrl);
    const chegou = pedidos.indexOf(naUrl);
    if (chegou >= 0) {
      // Pedido daqui: o campo já está certo, ou adiante, se a digitação seguiu.
      setPedidos(pedidos.slice(chegou + 1));
    } else {
      // Veio de fora (voltar no navegador, um link): a URL manda.
      setPedidos([]);
      if (termoDe(naUrl) !== termoDe(ultimaUrl)) setTermo(termoDe(naUrl));
    }
  }

  const base = pedidos.at(-1) ?? naUrl;

  function navegar(mudancas: Record<string, string>) {
    const destino = comMudancas(base, mudancas);
    // Voltar ao endereço atual não muda a URL: não há chegada a esperar.
    setPedidos(destino === naUrl ? [] : [...pedidos, destino]);
    startTransition(() => router.push(destino ? `${pathname}?${destino}` : pathname));
  }

  // Espera a digitação parar antes de consultar o banco. `base` nas
  // dependências: endereço novo recomeça a espera, já partindo dele.
  useEffect(() => {
    if (termo === termoDe(base)) return;
    const timer = setTimeout(() => navegar({ q: termo }), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termo, base]);

  const escolhido = filtro ? (new URLSearchParams(base).get(filtro.chave) ?? "") : "";
  const marcada =
    filtro?.opcoes.find((o) => o.valor === escolhido)?.valor ?? filtro?.opcoes[0]?.valor;

  const campo = (
    <div className="relative w-full max-w-md">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={termo}
        onChange={(e) => setTermo(e.target.value)}
        placeholder={placeholder}
        className="pl-9"
        aria-label={rotulo}
      />
    </div>
  );
  if (!filtro) return campo;

  return (
    <div className="flex flex-wrap items-center gap-3">
      {campo}
      <div
        role="group"
        aria-label={filtro.rotulo}
        className="flex flex-wrap gap-1 rounded-2xl border p-1"
      >
        {filtro.opcoes.map(({ valor, nome }) => (
          <Button
            key={valor}
            type="button"
            size="sm"
            variant={valor === marcada ? "secondary" : "ghost"}
            aria-pressed={valor === marcada}
            // O termo vai junto: o clique não espera a digitação parar.
            onClick={() => navegar({ q: termo, [filtro.chave]: valor })}
          >
            {nome}
          </Button>
        ))}
      </div>
    </div>
  );
}
