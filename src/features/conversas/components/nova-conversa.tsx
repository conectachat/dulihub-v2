"use client";

import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { SEM_INTERNET, type EstadoDaNovaConversa } from "../regras";

/**
 * "+ Nova conversa": a pasta do cliente e a primeira pergunta.
 *
 * A pasta vem preenchida com a da conversa mais recente do processo — quase
 * sempre é o mesmo cliente. A `key` nova a cada abertura é do `FormDialog`.
 */
export function NovaConversa({
  projetoId,
  pastaSugerida,
  comInternet,
  criarConversa,
  aoCriar,
}: {
  projetoId: string;
  pastaSugerida: string;
  comInternet: boolean;
  criarConversa: (
    anterior: EstadoDaNovaConversa,
    dados: FormData,
  ) => Promise<EstadoDaNovaConversa>;
  /** Abre a conversa recém-criada. */
  aoCriar: (conversaId: string) => void;
}) {
  async function criarEAbrir(
    anterior: EstadoDaNovaConversa,
    dados: FormData,
  ): Promise<EstadoDaNovaConversa> {
    const resposta = await criarConversa(anterior, dados);
    if (resposta.ok && resposta.conversaId) aoCriar(resposta.conversaId);
    return resposta;
  }

  return (
    <FormDialog<EstadoDaNovaConversa>
      acao={criarEAbrir}
      titulo="Nova conversa"
      descricao="O Claude lê a pasta do cliente no OneDrive e só escreve na _Claude."
      salvar="Enviar"
      pendente="Enviando..."
      podeSalvar={comInternet}
      gatilho={<Button>+ Nova conversa</Button>}
    >
      <input type="hidden" name="projetoId" value={projetoId} />

      <div className="space-y-2">
        <Label htmlFor="nova-conversa-pasta">Nome da pasta do cliente</Label>
        <Input
          id="nova-conversa-pasta"
          name="pasta"
          defaultValue={pastaSugerida}
          required
          maxLength={200}
          autoComplete="off"
          className="rounded-xl"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="nova-conversa-mensagem">Mensagem</Label>
        <Textarea
          id="nova-conversa-mensagem"
          name="mensagem"
          required
          rows={5}
          className="rounded-xl"
        />
      </div>

      {comInternet ? null : <p className="text-sm text-warning">{SEM_INTERNET}</p>}
    </FormDialog>
  );
}
