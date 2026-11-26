import { formatarDia, telefoneCompleto } from "@/lib/formatar";
import type { Tables } from "@/lib/supabase/database.types";

import { dataPorExtenso } from "./extenso";
import type { CampoDoContrato } from "./nos";

export type PessoaDoContrato = Pick<
  Tables<"people">,
  | "full_name"
  | "tax_id"
  | "national_id"
  | "national_id_issuer"
  | "email"
  | "phone_country_code"
  | "phone"
  | "address_street"
  | "address_number"
  | "address_complement"
  | "address_district"
  | "address_city"
  | "address_state"
  | "address_postal_code"
  | "marital_status"
  | "nationality"
  | "job_title"
>;

export type Assinante = { nome: string; cargo: string };

const SEM_DADO = "—";

const preenchido = (v: string | null | undefined) => v?.trim() || null;
const ouTravessao = (v: string | null | undefined) => preenchido(v) ?? SEM_DADO;

/** "Rua Exemplo 10, apto 5, Centro, Navegantes, SC, 88372-500"; o que falta fica de fora. */
export function enderecoDoContrato(p: PessoaDoContrato): string {
  const ruaENumero = [preenchido(p.address_street), preenchido(p.address_number)].filter(Boolean).join(" ");
  const partes = [
    ruaENumero,
    preenchido(p.address_complement),
    preenchido(p.address_district),
    preenchido(p.address_city),
    preenchido(p.address_state),
    preenchido(p.address_postal_code),
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(", ") : SEM_DADO;
}

/** Os campos do contrato: dado da ficha, o assinante e as duas datas (`AAAA-MM-DD`). */
export function camposDoContrato(
  p: PessoaDoContrato,
  assinante: Assinante,
  dia: { hoje: string; validoAte: string },
): Record<CampoDoContrato, string> {
  return {
    nome: ouTravessao(p.full_name),
    cpf: ouTravessao(p.tax_id),
    rg: ouTravessao(p.national_id),
    orgao_expedidor: ouTravessao(p.national_id_issuer),
    email: ouTravessao(p.email),
    telefone: telefoneCompleto(p.phone_country_code, p.phone) ?? SEM_DADO,
    endereco: enderecoDoContrato(p),
    estado_civil: ouTravessao(p.marital_status),
    nacionalidade: ouTravessao(p.nationality),
    profissao: ouTravessao(p.job_title),
    data_do_contrato: dataPorExtenso(dia.hoje),
    valido_ate: formatarDia(dia.validoAte),
    assinante_nome: assinante.nome,
    assinante_cargo: assinante.cargo,
  };
}
