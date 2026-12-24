"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Link2, MessageCircle, Pencil, X } from "lucide-react";

import { AvisoDeDuplicado } from "@/components/aviso-de-duplicado";
import { CopiarTexto } from "@/components/copiar-texto";
import { FormularioDoCadastro } from "@/components/formulario-do-cadastro";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  cancelarLink,
  gerarLink,
  marcarConferida,
  salvarCadastro,
} from "@/features/cadastro/actions";
import type { CadastroDoContato } from "@/features/cadastro/queries";
import { comAviso } from "@/lib/avisar";
import { CAMPO_CONFIRMAR_PARECIDO } from "@/lib/parecidos";
import { enderecoDaPessoa } from "@/lib/pessoa";

/**
 * Os botões do cartão "Dados cadastrais" — a parte que precisa do navegador:
 * abrir o diálogo, copiar o link, chamar as ações.
 */

/**
 * Editar a ficha pela equipe. Nome, telefone e e-mail são obrigatórios; trocar
 * o e-mail ou o telefone para um que já existe pergunta antes (CON-4).
 */
export function EditarCadastro({
  personId,
  ficha,
  dependentes,
  fichaRecebidaId,
  semContato = false,
}: {
  personId: string;
  ficha: CadastroDoContato["ficha"];
  dependentes: CadastroDoContato["dependentes"];
  /** A ficha do cliente que a tela mostra agora. Nulo: nenhuma chegou. */
  fichaRecebidaId: string | null;
  /** Cliente de parceiro (PAR-7): a ficha sem e-mail, DDI e telefone. */
  semContato?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  // Congelada ao abrir: a página pode ser relida por baixo do diálogo, e o que
  // conta é a ficha que estava na tela quando os campos foram preenchidos.
  const [fichaVista, setFichaVista] = useState<string | null>(null);
  const [fichaNova, setFichaNova] = useState(false);
  const router = useRouter();

  function mudar(abrir: boolean) {
    if (abrir) setFichaVista(fichaRecebidaId);
    // Recusado porque a ficha chegou: ao fechar, a tela mostra os dados dela.
    else if (fichaNova) router.refresh();
    setFichaNova(false);
    setAberto(abrir);
  }

  return (
    <Dialog open={aberto} onOpenChange={mudar}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl">
          <Pencil className="mr-1 h-4 w-4" />
          Editar
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Dados cadastrais</DialogTitle>
          <DialogDescription>
            {semContato
              ? "O nome é obrigatório. O contato é o do parceiro."
              : "Nome, telefone e e-mail são obrigatórios. O cliente, pelo link, preenche tudo."}
          </DialogDescription>
        </DialogHeader>

        <FormularioDoCadastro
          modo="parcial"
          semContato={semContato}
          inicial={ficha}
          dependentes={dependentes}
          enviar={async (formData) => {
            const estado = await salvarCadastro(personId, formData, fichaVista);
            if (estado.fichaNova) setFichaNova(true);
            return estado;
          }}
          aoGravar={() => mudar(false)}
          aviso={(estado, { reenviarCom }) =>
            estado.parecidos?.length ? (
              // Edição: sem "Restaurar" — restaurar o outro deixaria dois
              // contatos ativos para a mesma pessoa; "Sim" só abre o existente.
              <AvisoDeDuplicado
                parecidos={estado.parecidos}
                modo="editar"
                aoUsarExistente={(id, estagio) => {
                  setAberto(false);
                  router.push(enderecoDaPessoa(id, estagio));
                }}
                aoGravarMesmoAssim={() => reenviarCom({ [CAMPO_CONFIRMAR_PARECIDO]: "1" })}
              />
            ) : null
          }
          rotuloDoEnvio="Salvar"
          rotuloEnviando="Salvando..."
          rodape={
            <Button type="button" variant="outline" onClick={() => mudar(false)}>
              Cancelar
            </Button>
          }
        />
      </DialogContent>
    </Dialog>
  );
}

/** Gera o link — o primeiro, ou um novo que mata o anterior. */
export function GerarLink({ personId, novo }: { personId: string; novo: boolean }) {
  return (
    <form action={comAviso(gerarLink)}>
      <input type="hidden" name="person_id" value={personId} />
      <SubmitButton
        pendente="Gerando..."
        size="sm"
        className="rounded-xl"
        icone={<Link2 className="h-4 w-4" />}
      >
        {novo ? "Gerar novo link" : "Gerar link da ficha"}
      </SubmitButton>
    </form>
  );
}

/** O link em aberto: o endereço, copiar, WhatsApp e cancelar. */
export function LinkAberto({
  id,
  url,
  whatsapp,
}: {
  id: string;
  url: string;
  /** Conversa do contato com a mensagem pronta. Nulo quando não há telefone. */
  whatsapp: string | null;
}) {
  return (
    <div className="space-y-2">
      <Input
        readOnly
        value={url}
        aria-label="Link da ficha de cadastro"
        className="rounded-xl font-mono text-xs"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        <CopiarTexto texto={url} rotulo="link da ficha">
          Copiar
        </CopiarTexto>
        {whatsapp ? (
          <Button asChild variant="outline" size="sm" className="rounded-xl">
            {/* Abre a conversa com o texto pronto; quem envia é a equipe. */}
            <a href={whatsapp} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="mr-1 h-4 w-4" />
              Abrir no WhatsApp
            </a>
          </Button>
        ) : null}
        <form action={comAviso(cancelarLink)}>
          <input type="hidden" name="id" value={id} />
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="rounded-xl text-muted-foreground"
          >
            <X className="mr-1 h-4 w-4" />
            Cancelar link
          </Button>
        </form>
      </div>
    </div>
  );
}

/** "Conferi": tira a ficha recebida dos avisos da tela Início. */
export function Conferir({ id }: { id: string }) {
  return (
    <form action={comAviso(marcarConferida)}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton
        pendente="Marcando..."
        size="sm"
        className="rounded-xl"
        icone={<Check className="h-4 w-4" />}
      >
        Conferi
      </SubmitButton>
    </form>
  );
}
