import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hojeEmSaoPaulo } from "@/lib/formatar";

import { camposDoContrato, enderecoDoContrato, type PessoaDoContrato } from "./dados";

const pessoa: PessoaDoContrato = {
  full_name: "Maria Silva",
  tax_id: "123.456.789-00",
  national_id: "12.345.678-9",
  national_id_issuer: "SSP/SC",
  email: "maria@exemplo.com",
  phone_country_code: "+55",
  phone: "(47) 99999-0000",
  address_street: "Rua Exemplo",
  address_number: "10",
  address_complement: "apto 5",
  address_district: "Centro",
  address_city: "Navegantes",
  address_state: "SC",
  address_postal_code: "88372-500",
  marital_status: "Solteira",
  nationality: "Brasileira",
  job_title: "Designer",
};

const vazia: PessoaDoContrato = {
  full_name: "Maria Silva",
  tax_id: null,
  national_id: null,
  national_id_issuer: null,
  email: null,
  phone_country_code: null,
  phone: null,
  address_street: null,
  address_number: null,
  address_complement: null,
  address_district: null,
  address_city: null,
  address_state: null,
  address_postal_code: null,
  marital_status: null,
  nationality: null,
  job_title: null,
};

const assinante = { nome: "Fulana Duli", cargo: "Diretora" };
const dia = { hoje: "2026-11-13", validoAte: "2026-11-18" };

describe("enderecoDoContrato", () => {
  it("junta tudo", () => {
    expect(enderecoDoContrato(pessoa)).toBe("Rua Exemplo 10, apto 5, Centro, Navegantes, SC, 88372-500");
  });

  it("pula o complemento ausente", () => {
    const esperado = "Rua Exemplo 10, Centro, Navegantes, SC, 88372-500";
    expect(enderecoDoContrato({ ...pessoa, address_complement: null })).toBe(esperado);
    expect(enderecoDoContrato({ ...pessoa, address_complement: "  " })).toBe(esperado);
  });

  it("sem nada, travessão", () => {
    expect(enderecoDoContrato(vazia)).toBe("—");
  });
});

describe("camposDoContrato", () => {
  it("preenche os campos da pessoa, do assinante e das datas", () => {
    const c = camposDoContrato(pessoa, assinante, dia);
    expect(c).toMatchObject({
      nome: "Maria Silva",
      cpf: "123.456.789-00",
      rg: "12.345.678-9",
      orgao_expedidor: "SSP/SC",
      email: "maria@exemplo.com",
      telefone: "+55 (47) 99999-0000",
      estado_civil: "Solteira",
      nacionalidade: "Brasileira",
      profissao: "Designer",
      assinante_nome: "Fulana Duli",
      assinante_cargo: "Diretora",
      data_do_contrato: "13 de novembro de 2026",
      valido_ate: "18/11/2026",
    });
    expect(c.endereco).toBe("Rua Exemplo 10, apto 5, Centro, Navegantes, SC, 88372-500");
  });

  it("dado ausente vira travessão", () => {
    const c = camposDoContrato(vazia, assinante, dia);
    expect(c.rg).toBe("—");
    expect(c.cpf).toBe("—");
    expect(c.telefone).toBe("—");
    expect(c.endereco).toBe("—");
  });

  describe("à noite em São Paulo", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-11-14T01:30:00Z"));
    });
    afterEach(() => vi.useRealTimers());

    it("usa o dia de São Paulo, não o de UTC", () => {
      expect(hojeEmSaoPaulo()).toBe("2026-11-13");
      const c = camposDoContrato(pessoa, assinante, { hoje: hojeEmSaoPaulo(), validoAte: "2026-11-18" });
      expect(c.data_do_contrato).toBe("13 de novembro de 2026");
    });
  });
});
