import type { FormaParaOCliente } from "@/lib/forma-do-cliente";

import type { PessoaDoContrato } from "./dados";

/**
 * Os três planos de pagamento do "Ver exemplo" (§5.1) e a pessoa que assina
 * neles. Tudo inventado: serve para a gestão conferir como o modelo se
 * comporta, sem dado de cliente nenhum.
 */
export const EXEMPLOS: { titulo: string; forma: FormaParaOCliente }[] = [
  {
    titulo: "Só Pix parcelado, de dólar convertido",
    forma: {
      vistos: [{ visa_name: "Visto de exemplo", amount: 6000, currency: "USD" }],
      partes: [
        {
          label: "Pix",
          method: "pix",
          currency: "BRL",
          total: 35857.91,
          usd_equivalent: 6000,
          parcelas: [
            { number: 1, amount: 8964.47, due_on: "2026-12-16" },
            { number: 2, amount: 8964.48, due_on: "2027-01-16" },
            { number: 3, amount: 8964.48, due_on: "2027-02-16" },
            { number: 4, amount: 8964.48, due_on: "2027-03-16" },
          ],
        },
      ],
    },
  },
  {
    titulo: "Dólar à vista por transferência e reais no cartão",
    forma: {
      vistos: [{ visa_name: "Visto de exemplo", amount: 6000, currency: "USD" }],
      partes: [
        {
          label: "Transferência",
          method: "transferencia",
          currency: "USD",
          total: 2100,
          usd_equivalent: null,
          parcelas: [{ number: 1, amount: 2100, due_on: "2026-12-16" }],
        },
        {
          label: "Cartão",
          method: "cartao",
          currency: "BRL",
          total: 21527.76,
          usd_equivalent: 3900,
          parcelas: [{ number: 1, amount: 21527.76, due_on: "2026-12-16" }],
        },
      ],
    },
  },
  {
    titulo: "Só reais em boletos",
    forma: {
      vistos: [{ visa_name: "Visto de exemplo", amount: 30000, currency: "BRL" }],
      partes: [
        {
          label: "Boleto",
          method: "boleto",
          currency: "BRL",
          total: 30000,
          usd_equivalent: null,
          parcelas: [
            { number: 1, amount: 10000, due_on: "2026-12-16" },
            { number: 2, amount: 10000, due_on: "2027-01-16" },
            { number: 3, amount: 10000, due_on: "2027-02-16" },
          ],
        },
      ],
    },
  },
];

export const PESSOA_DE_EXEMPLO: PessoaDoContrato = {
  full_name: "Maria Exemplo",
  tax_id: "000.000.000-00",
  national_id: "0.000.000",
  national_id_issuer: "SSP/SC",
  email: "maria@exemplo.com",
  phone_country_code: "55",
  phone: "00000000000",
  address_street: "Rua Exemplo",
  address_number: "10",
  address_complement: "apto 5",
  address_district: "Centro",
  address_city: "Cidade Exemplo",
  address_state: "SC",
  address_postal_code: "00000-000",
  marital_status: "Solteira",
  nationality: "Brasileira",
  job_title: "Engenheira",
};
