import Link from "next/link";
import { FolderKanban } from "lucide-react";

import { BuscaNaUrl } from "@/components/busca-na-url";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listarProcessos } from "@/features/projects/queries";
import { STATUS_DO_PROCESSO } from "@/features/projects/schema";
import { filtrarProcessos, filtroPedido } from "@/features/projects/regras";
import { formatarDia, hojeEmSaoPaulo } from "@/lib/formatar";
import { contagemDaLista } from "@/lib/paginacao";
import { enderecoDaPessoa } from "@/lib/pessoa";

import { BarraDeProgresso, SeloDoStatus } from "./partes";

export const metadata = { title: "Projetos — Duli Hub" };

const FILTRO_DE_STATUS = {
  chave: "status",
  rotulo: "Filtrar por status",
  opcoes: [
    { valor: "", nome: "Todos" },
    ...Object.entries(STATUS_DO_PROCESSO).map(([valor, nome]) => ({ valor, nome })),
  ],
};

/**
 * A lista de processos, com busca e filtro de status na URL (PRO-6). A lista
 * vem inteira, como a RLS deixa, e o filtro é aplicado aqui no servidor.
 */
export default async function ProjetosPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[] }>;
}) {
  const filtro = filtroPedido(await searchParams);
  const { processos: todos, error } = await listarProcessos();
  const processos = filtrarProcessos(todos, filtro);
  const contagem = contagemDaLista({
    total: processos.length,
    pagina: 1,
    naPagina: processos.length,
    substantivo: { singular: "processo", plural: "processos" },
  });

  // Compara com o prazo como texto: os dois são `AAAA-MM-DD`.
  const hoje = hojeEmSaoPaulo();

  return (
    <main className="space-y-6 p-6">
      <PageHeader
        title="Projetos"
        description="Processos de visto em andamento: etapas, pastas e prazos."
      />

      {!error && todos.length > 0 ? (
        <BuscaNaUrl
          placeholder="Buscar por cliente ou processo..."
          rotulo="Buscar processos"
          filtro={FILTRO_DE_STATUS}
        />
      ) : null}

      {error ? (
        <QueryError title="Não foi possível carregar os processos" detalhe={error} />
      ) : todos.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="Nenhum processo ainda."
          hint="O processo nasce do Ganho no CRM, ou no perfil do cliente, em Projetos › Novo processo."
        />
      ) : processos.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="Nenhum processo encontrado."
          hint="Confira o nome ou escolha outro status."
          action={
            <Link href="/projetos" className="text-sm font-medium text-primary hover:underline">
              Limpar filtros
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{contagem}</p>
          <div className="rounded-3xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Processo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Progresso</TableHead>
                  <TableHead>Próximo prazo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {processos.map((p) => {
                  const atrasado = p.proximoPrazo !== null && p.proximoPrazo < hoje;
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        {p.person ? (
                          <Link
                            href={enderecoDaPessoa(p.person.id, "client", "projetos")}
                            className="hover:underline"
                          >
                            {p.person.full_name}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/projetos/${p.id}`}
                          className="font-medium hover:underline"
                        >
                          {p.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {p.visto?.name ?? "Tipo de visto removido"}
                        </p>
                      </TableCell>
                      <TableCell>
                        <SeloDoStatus status={p.status} />
                      </TableCell>
                      <TableCell>
                        <BarraDeProgresso progresso={p.progresso} />
                      </TableCell>
                      <TableCell
                        className={atrasado ? "font-medium text-destructive" : undefined}
                      >
                        {p.proximoPrazo ? formatarDia(p.proximoPrazo) : "—"}
                        {atrasado ? " · vencido" : ""}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </main>
  );
}
