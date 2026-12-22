import { z } from "zod";

/**
 * Validação da aba Conversas, pura e compartilhada.
 *
 * O nome da pasta vira caminho no disco da VPS, então a regra é a mesma do
 * banco (check de `client_folder` na 0079) e o serviço confere de novo antes
 * de montar o caminho. Aqui ela só existe para a frase sair em português antes
 * de chegar ao banco. O nome vai em NFC: o iPhone e o OneDrive podem mandar o
 * mesmo acento codificado de jeitos diferentes.
 */

export const MAXIMO_DA_PASTA = 200;
export const MAXIMO_DA_MENSAGEM = 20_000;

const CONTROLE = /[\u0000-\u001f\u007f]/;

export const esquemaPasta = z
  .string()
  .transform((s) => s.trim().normalize("NFC"))
  .superRefine((pasta, ctx) => {
    const erro = (message: string) => ctx.addIssue({ code: "custom", message });
    if (pasta.length === 0) return erro("Informe o nome da pasta do cliente.");
    if (CONTROLE.test(pasta)) return erro("O nome da pasta não pode ter quebra de linha.");
    if (/[/\\]/.test(pasta) || pasta === "." || pasta === "..") {
      return erro("O nome da pasta não pode ter barra nem ser “.” ou “..”.");
    }
    if (pasta.length > MAXIMO_DA_PASTA) {
      return erro(`O nome da pasta pode ter no máximo ${MAXIMO_DA_PASTA} caracteres.`);
    }
  });

const mensagem = z
  .string()
  .trim()
  .min(1, "Escreva a mensagem.")
  .max(MAXIMO_DA_MENSAGEM, "A mensagem pode ter no máximo 20 000 caracteres.");

export const esquemaNovaConversa = z.object({
  projetoId: z.string().uuid(),
  pasta: esquemaPasta,
  mensagem,
});

export const esquemaMensagem = z.object({
  conversaId: z.string().uuid(),
  mensagem,
});
