import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * A resposta do Claude, formatada: ele escreve em Markdown, e a tela mostra
 * negrito, títulos e listas em vez dos asteriscos.
 *
 * Nunca HTML cru — o texto nasce de arquivos de cliente que o Claude leu. O
 * `react-markdown` não monta HTML do texto (não há `rehype-raw` aqui), e
 * link só vale `http`/`https`/`mailto`, aberto em outra aba. Texto pela
 * metade, enquanto a resposta chega, só aparece imperfeito até completar.
 */

const SO_WEB = /^(https?:|mailto:)/i;

function urlSegura(url: string): string {
  const limpa = defaultUrlTransform(url);
  return SO_WEB.test(limpa) ? limpa : "";
}

const TITULO = "mt-3 mb-1 font-semibold first:mt-0";

const COMPONENTES: Components = {
  h1: ({ children }) => <h3 className={`${TITULO} text-base`}>{children}</h3>,
  h2: ({ children }) => <h3 className={`${TITULO} text-base`}>{children}</h3>,
  h3: ({ children }) => <h4 className={TITULO}>{children}</h4>,
  h4: ({ children }) => <h4 className={TITULO}>{children}</h4>,
  h5: ({ children }) => <h4 className={TITULO}>{children}</h4>,
  h6: ({ children }) => <h4 className={TITULO}>{children}</h4>,
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-primary/40 pl-3 text-muted-foreground">{children}</blockquote>
  ),
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded-xl bg-background px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
    ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-xl bg-background p-3 font-mono text-xs">{children}</pre>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b px-2 py-1 font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b px-2 py-1 align-top">{children}</td>,
  hr: () => <hr className="my-3 border-border" />,
  img: () => null,
};

export function TextoDoClaude({ texto }: { texto: string }) {
  return (
    <div className="break-words">
      <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTES} urlTransform={urlSegura} skipHtml>
        {texto}
      </Markdown>
    </div>
  );
}
