// @vitest-environment node

import { createServerClient } from "@supabase/ssr";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ALL_SECTIONS } from "@/features/settings/sections";

import { EMAILS, obrigatorio, SENHAS } from "../contas";
import { ACEITE, anonimoDeTeste, fichaCompleta } from "../ficha-de-teste";

/**
 * Cada tela principal abre, com sessão de verdade.
 *
 * Existe por causa de 18/set/2026: `/contatos` ficou fora do ar em produção
 * desde a Etapa 2 e ninguém viu. Tipos, lint, build e 110 testes passavam — o
 * erro (um ícone passado como função do servidor para o cliente) só existe na
 * hora em que a página é desenhada, e nada desenhava a página com login.
 *
 * Esta suíte desenha. Pede cada rota ao servidor já de pé, com os cookies de
 * uma sessão real, e exige `200`. O código HTTP é o sinal: procurar o texto da
 * tela de erro não serve, porque em desenvolvimento a tela é outra.
 *
 * Só leitura. A conta é `staff` da Duli: enxerga os dados reais e não grava
 * nada aqui.
 *
 * Precisa do servidor rodando (`bun run dev` ou `bun run start`). No CI ele é
 * construído e ligado antes deste passo.
 */

const BASE = process.env.FUMACA_URL ?? "http://localhost:3000";

let cookie = "";
let pessoaId: string | null = null;
let vistoId: string | null = null;

/**
 * Entra com uma conta de teste e devolve o cliente e o cabeçalho de cookie.
 *
 * Mesmo cliente que o app usa no servidor, com uma jarra de cookies em
 * memória: sai daqui exatamente o que o navegador guardaria.
 */
async function entrar(papel: "colaborador" | "parceiro") {
  const jarra = new Map<string, string>();
  const supabase = createServerClient(
    obrigatorio("NEXT_PUBLIC_SUPABASE_URL"),
    obrigatorio("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    {
      cookies: {
        getAll: () => [...jarra].map(([name, value]) => ({ name, value })),
        setAll: (lista) => {
          for (const { name, value } of lista) jarra.set(name, value);
        },
      },
    },
  );

  const { error } = await supabase.auth.signInWithPassword({
    email: EMAILS[papel],
    password: obrigatorio(SENHAS[papel]),
  });
  if (error) throw new Error(`Login da fumaça (${papel}) falhou: ${error.message}`);

  return {
    supabase,
    cookie: [...jarra].map(([nome, valor]) => `${nome}=${valor}`).join("; "),
  };
}

beforeAll(async () => {
  // Servidor fora do ar é falha, não pulo.
  try {
    await fetch(BASE, { redirect: "manual" });
  } catch {
    throw new Error(
      `Nenhum servidor em ${BASE}. Suba com \`bun run dev\` antes de rodar a fumaça.`,
    );
  }

  const sessao = await entrar("colaborador");
  const supabase = sessao.supabase;
  cookie = sessao.cookie;

  // Uma ficha e um visto reais: as telas de detalhe têm caminho de código
  // próprio, e são as que mais carregam junção.
  const [pessoa, visto] = await Promise.all([
    // Quem não é cliente: o perfil de cliente redireciona, e tem bloco próprio.
    supabase
      .from("people")
      .select("id")
      .is("deleted_at", null)
      .neq("lifecycle_stage", "client")
      .limit(1)
      .maybeSingle(),
    supabase.from("visa_types").select("id").limit(1).maybeSingle(),
  ]);
  // O erro vem antes do "não existe". Descartá-lo já escondeu a causa de uma
  // falha intermitente em 21/set: a suíte acusava "nenhum contato visível"
  // quando o problema era a leitura, não a ausência de contato.
  const falha = pessoa.error ?? visto.error;
  if (falha) throw new Error(`Fixture da fumaça ilegível: ${falha.message}`);
  pessoaId = pessoa.data?.id ?? null;
  vistoId = visto.data?.id ?? null;
}, 60_000);

const pedir = (rota: string, comSessao: boolean | string = true) =>
  fetch(`${BASE}${rota}`, {
    headers:
      comSessao === false ? {} : { cookie: comSessao === true ? cookie : comSessao },
    redirect: "manual",
  });

const TOPO = [
  "/",
  "/offline",
  "/contatos",
  "/contatos?view=excluidos",
  "/crm",
  "/crm/encerradas",
  "/crm/encerradas?q=a&situacao=ganha&pagina=2",
  "/clientes",
  "/clientes?q=a&pagina=2",
  "/projetos",
  "/projetos?q=a&status=filed",
  "/financeiro",
];

// Derivado do registro: seção nova entra no teste sem ninguém lembrar.
const CONFIGURACOES = ALL_SECTIONS.map((s) => `/configuracoes/${s.slug}`);

describe("cada tela abre com sessão", () => {
  it.each([...TOPO, ...CONFIGURACOES])("%s", async (rota) => {
    const resposta = await pedir(rota);
    expect(resposta.status).toBe(200);
  }, 60_000);

  it("a tela Início confere prazos e parcelas de verdade", async () => {
    // O 200 sozinho não prova nada aqui: consulta com erro vira o aviso
    // "Não foi possível conferir" e a página continua respondendo 200. É
    // justamente o erro que mais importa pegar — um painel de alertas que
    // falha em silêncio parece um painel dizendo que está tudo em dia.
    const resposta = await pedir("/");
    const html = await resposta.text();

    expect(resposta.status).toBe(200);
    expect(html).not.toContain("Não foi possível conferir prazos e parcelas");
    // O cartão Clientes leva à lista de Clientes, não a Projetos.
    expect(html).toContain("Viraram cliente com o Ganho");
    expect(html).toMatch(/href="\/clientes"[^>]*>(?:(?!<\/a>)[\s\S])*Viraram cliente com o Ganho/);
  }, 60_000);

  it("o quadro do CRM carrega de verdade", async () => {
    // Mesmo motivo da Início: leitura com erro vira aviso dentro da página,
    // e a página responde 200. O quadro junta negócio, contato, ficha de
    // cadastro e processo numa consulta só — é a que mais tem onde quebrar.
    const resposta = await pedir("/crm");
    const html = await resposta.text();

    expect(resposta.status).toBe(200);
    expect(html).not.toContain("Não foi possível carregar o funil");
  }, 60_000);

  it("ficha de contato", async () => {
    expect(pessoaId, "nenhum contato visível para a conta de teste").not.toBeNull();
    const resposta = await pedir(`/contatos/${pessoaId}`);
    expect(resposta.status).toBe(200);
    // Quem não é cliente tem o perfil enxuto: processos e financeiro moram
    // no perfil de cliente (CLI-3).
    const html = await resposta.text();
    expect(html).not.toContain("Novo processo");
    expect(html).toContain("ficam no perfil de cliente");
  }, 60_000);

  it("ficha de contato vinda do atalho do CRM", async () => {
    // Negócio que não é do contato: a ficha abre normal, sem o diálogo.
    const resposta = await pedir(
      `/contatos/${pessoaId}?novo-processo=${crypto.randomUUID()}`,
    );
    expect(resposta.status).toBe(200);
  }, 60_000);

  it("processo que não existe dá 404, não erro", async () => {
    // Desenha o caminho de código da tela do processo mesmo sem processo
    // real na conta de teste: consulta, RLS devolvendo vazio, `notFound`.
    const resposta = await pedir(`/projetos/${crypto.randomUUID()}`);
    expect(resposta.status).toBe(404);
  }, 60_000);

  it("detalhe de tipo de visto", async () => {
    expect(vistoId, "nenhum tipo de visto visível para a conta de teste").not.toBeNull();
    const resposta = await pedir(`/configuracoes/tipos-de-visto?visa=${vistoId}`);
    expect(resposta.status).toBe(200);
  }, 60_000);
});

describe("app instalável", () => {
  // Sem estas três respostas o app não instala, e o que o Estágio 2 guardar
  // no celular não sobrevive — o iPhone só preserva os dados de app que está
  // na tela de início.
  it("o manifesto abre sem sessão", async () => {
    const resposta = await pedir("/manifest.webmanifest", false);
    expect(resposta.status).toBe(200);
    const manifesto = await resposta.json();
    expect(manifesto.display).toBe("standalone");
    expect(manifesto.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
  });

  it("a tela de sem conexão abre sem sessão", async () => {
    // O service worker a entrega offline, quando não há como conferir login.
    expect((await pedir("/offline", false)).status).toBe(200);
  });

  it("o service worker nunca é guardado em cache", async () => {
    // O defeito do app antigo: `sw.js` em cache nunca se atualiza.
    const resposta = await pedir("/sw.js", false);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("cache-control")).toContain("no-store");
  });
});

describe("sem sessão", () => {
  it("manda para o login em vez de mostrar dado", async () => {
    // Prova que o `proxy.ts` continua protegendo. Uma tela que abrisse sem
    // sessão passaria no bloco de cima do mesmo jeito.
    const resposta = await pedir("/contatos", false);
    expect([302, 303, 307, 308]).toContain(resposta.status);
    expect(resposta.headers.get("location")).toContain("/login");
  });

  it("ficha de cadastro com token que não existe dá 404, sem login", async () => {
    // A única rota pública que fala com o banco. Sem o token certo ela não
    // mostra nada — e não manda o lead para uma tela de login.
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
    const resposta = await pedir(`/cadastro/${token}`, false);
    expect(resposta.status).toBe(404);
  });

  it("ficha de cadastro com endereço torto dá 404, sem consultar nada", async () => {
    const resposta = await pedir("/cadastro/abc", false);
    expect(resposta.status).toBe(404);
  });
});

/**
 * As telas de processo com um processo de verdade.
 *
 * A conta da Duli não tem processo, e lista vazia não desenha nada do que
 * importa — barra, selo, prazo, junções. Aqui o parceiro cria um contato
 * descartável e um processo dele, as telas são pedidas com a sessão dele, e
 * o contato é apagado no fim — a cascata leva o processo e o link junto.
 *
 * Descartável, e não "a primeira pessoa visível": desde a 0045, o processo
 * criado pela gestão torna cliente quem ainda não era, e isso não tem volta.
 */
describe("com um processo de verdade", () => {
  let sessao: Awaited<ReturnType<typeof entrar>>;
  let processoId: string | null = null;
  let pessoaDoParceiro: string | null = null;
  const SUFIXO = crypto.randomUUID().replace(/\D/g, "").slice(0, 8).padEnd(8, "0");
  const TITULO = `Processo da fumaça ${SUFIXO}`;

  beforeAll(async () => {
    sessao = await entrar("parceiro");
    const { supabase } = sessao;

    const [{ data: organizacao }, { data: visto }] = await Promise.all([
      supabase.from("organizations").select("id").eq("slug", "parceiro-teste").single(),
      supabase.from("visa_types").select("id").eq("name", "Visto do Parceiro").single(),
    ]);

    const { data: pessoa, error: erroPessoa } = await supabase
      .from("people")
      .insert({
        organization_id: organizacao!.id,
        full_name: `Contato da fumaça ${SUFIXO}`,
        email: `fumaca.${SUFIXO}@teste.dulihub`,
        phone_country_code: "+55",
        phone: `31${SUFIXO}0`,
        lifecycle_stage: "opportunity",
      })
      .select("id")
      .single();
    if (erroPessoa) throw new Error(`Contato da fumaça não criado: ${erroPessoa.message}`);
    pessoaDoParceiro = pessoa.id;

    const { data, error } = await supabase.rpc("criar_processo", {
      p_person: pessoa.id,
      p_visa_type: visto!.id,
      p_title: TITULO,
    });
    if (error) throw new Error(`criar_processo falhou: ${error.message}`);
    processoId = data;
  }, 60_000);

  afterAll(async () => {
    if (pessoaDoParceiro) await sessao.supabase.from("people").delete().eq("id", pessoaDoParceiro);
  });

  it.each(["dados", "financeiro", "projetos", "documentos", "notas", "xyz"])(
    "perfil do cliente na aba %s",
    async (aba) => {
      const resposta = await pedir(`/clientes/${pessoaDoParceiro}?aba=${aba}`, sessao.cookie);
      expect(resposta.status).toBe(200);
      expect(await resposta.text()).toContain(`Contato da fumaça ${SUFIXO}`);
    },
    60_000,
  );

  it("o endereço antigo do cliente leva ao perfil de cliente, com a query", async () => {
    const [comQuery, atalho] = await Promise.all([
      pedir(`/contatos/${pessoaDoParceiro}?x=1`, sessao.cookie),
      pedir(`/contatos/${pessoaDoParceiro}?novo-processo=n1`, sessao.cookie),
    ]);

    expect(comQuery.status).toBe(307);
    expect(comQuery.headers.get("location")).toBe(`/clientes/${pessoaDoParceiro}?x=1`);
    expect(atalho.status).toBe(307);
    expect(atalho.headers.get("location")).toBe(
      `/clientes/${pessoaDoParceiro}?aba=projetos&novo-processo=n1`,
    );
  }, 60_000);

  it("a ficha de cadastro abre para o lead, sem login, pelo link", async () => {
    // O caminho inteiro da porta pública: proxy liberando a rota, o cliente
    // anônimo chamando a função do banco, e o formulário desenhado.
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
    const { data: pessoa } = await sessao.supabase
      .from("people")
      .select("organization_id, full_name")
      .eq("id", pessoaDoParceiro!)
      .single();

    const { error } = await sessao.supabase
      .from("registration_forms")
      .insert({
        organization_id: pessoa!.organization_id,
        person_id: pessoaDoParceiro!,
        token,
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });
    if (error) throw new Error(`Link da fumaça não criado: ${error.message}`);

    const resposta = await pedir(`/cadastro/${token}`, false);
    expect(resposta.status).toBe(200);
    const html = await resposta.text();
    expect(html).toContain("Ficha de cadastro");
    expect(html).toContain("Dados do contratante");
    // Pré-preenchido com o que o lead já tinha dado: o nome.
    expect(html).toContain(pessoa!.full_name);
    // E fora dos buscadores: o endereço é a chave.
    expect(html).toContain("noindex");
  }, 60_000);

  it.each([
    ["lista", () => "/projetos"],
    ["tela do processo", () => `/projetos/${processoId}`],
    // O atalho do alerta de pasta atrasada, na tela Início.
    ["tela do processo aberta nos documentos", () => `/projetos/${processoId}?aba=documentos`],
    // O processo tornou o contato cliente: o perfil mora em /clientes.
    ["perfil do cliente", () => `/clientes/${pessoaDoParceiro}?aba=projetos`],
    ["CRM", () => "/crm"],
  ])("%s abre e mostra o processo", async (nome, rota) => {
    const resposta = await pedir(rota(), sessao.cookie);
    expect(resposta.status).toBe(200);
    const html = await resposta.text();
    if (nome !== "CRM") expect(html).toContain(TITULO);
    if (nome === "perfil do cliente") {
      // A aba Projetos aberta pela URL, com o diálogo de novo processo.
      expect(html).toContain("Novo processo");
      expect(html).toContain("Cliente desde");
    }
    if (nome === "tela do processo") {
      // Etapas copiadas do molde e o bloco do USCIS desenhados de verdade.
      // A sub-etapa não: o grupo nasce fechado (decisão de 18/set).
      expect(html).toContain("Etapa A");
      expect(html).toContain("Data prevista");
      // A barra de evolução conta etapas, e diz isso — em 3/out mostrava
      // pastas sem rótulo, e etapa concluída não movia nada.
      expect(html).toContain("Progresso do projeto");
      expect(html).toContain("etapas concluídas");
      // A aba existe e a página de observações foi criada sem erro — o
      // editor em si é do navegador e não vem no HTML.
      expect(html).toContain("Observações");
      expect(html).toContain("Recibo (receipt number)");
    }
  }, 60_000);
});

/**
 * A tela do lead, com um lead de verdade.
 *
 * Lead não é cliente: enquanto o negócio está no funil, a tela dele não
 * mostra processo nem financeiro (Renato, 3/out). O parceiro cria um contato
 * e um negócio, as telas são pedidas com a sessão dele, e o contato é apagado
 * no fim — a cascata leva o negócio junto.
 */
describe("com um lead de verdade", () => {
  let sessao: Awaited<ReturnType<typeof entrar>>;
  let leadId: string | null = null;
  let negocioId: string;
  let etapaDoMeio: string;
  const NOME = `Lead da fumaça ${crypto.randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    sessao = await entrar("parceiro");
    const { supabase } = sessao;

    const { data: membro } = await supabase
      .from("organization_members")
      .select("organization_id")
      .limit(1)
      .single();
    const org = membro!.organization_id;

    const { data: funil } = await supabase
      .from("pipelines")
      .select("id")
      .eq("organization_id", org)
      .eq("is_default", true)
      .single();
    const { data: etapas } = await supabase
      .from("pipeline_stages")
      .select("id, name, position, is_won, is_lost")
      .eq("pipeline_id", funil!.id)
      .order("position");
    const meio = etapas!.find((e) => !e.is_won && !e.is_lost)!;
    etapaDoMeio = meio.name;

    // Contato completo, como a equipe agora é obrigada a cadastrar (CON-8).
    const sufixo = crypto.randomUUID().replace(/\D/g, "").slice(0, 8).padEnd(8, "0");
    const { data: pessoa, error: erroPessoa } = await supabase
      .from("people")
      .insert({
        organization_id: org,
        full_name: NOME,
        email: `fumaca.${sufixo}@teste.dulihub`,
        phone_country_code: "+55",
        phone: `31${sufixo}`,
        lifecycle_stage: "opportunity",
      })
      .select("id")
      .single();
    if (erroPessoa) throw new Error(`Lead da fumaça não criado: ${erroPessoa.message}`);
    leadId = pessoa.id;

    const { data: negocio, error: erroNegocio } = await supabase
      .from("opportunities")
      .insert({
        organization_id: org,
        person_id: pessoa.id,
        pipeline_id: funil!.id,
        stage_id: meio.id,
        title: "Negócio da fumaça",
      })
      .select("id")
      .single();
    if (erroNegocio) throw new Error(`Negócio da fumaça não criado: ${erroNegocio.message}`);
    negocioId = negocio.id;
  }, 60_000);

  afterAll(async () => {
    if (!leadId) return;
    // A limpeza não falha calada: foi assim que pessoas de teste sobraram na 4b.
    const { error } = await sessao.supabase.from("people").delete().eq("id", leadId);
    if (error) throw new Error(`Lead da fumaça não apagado: ${error.message}`);
  });

  it("a tela do lead abre com o negócio, a trilha e as saídas", async () => {
    const resposta = await pedir(`/crm/${negocioId}`, sessao.cookie);
    expect(resposta.status).toBe(200);

    const html = await resposta.text();
    expect(html).toContain(NOME);
    expect(html).toContain("Negócio da fumaça");
    expect(html).toContain(etapaDoMeio);
    expect(html).toContain("Ganho");
    expect(html).toContain("Perdido");
    // A ficha de cadastro vem antes do contrato: mora na tela do lead.
    expect(html).toContain("Dados cadastrais");
    // A forma de pagamento vem no mesmo select do negócio (entrega 4a): se o
    // embutido falhasse, a página seria o aviso de erro, sem o cartão.
    expect(html).toContain("Forma de pagamento");
    expect(html).toContain("Definir forma de pagamento");
  }, 60_000);

  it("a tela do lead não tem processo nem financeiro", async () => {
    const html = await (await pedir(`/crm/${negocioId}`, sessao.cookie)).text();

    // Pelos ids das seções: "Financeiro" também é item do menu lateral.
    expect(html).not.toContain('id="processos"');
    expect(html).not.toContain('id="financeiro"');
    expect(html).not.toContain("Novo processo");
  }, 60_000);

  it("a ficha do contato de um lead é enxuta, e aponta para o negócio", async () => {
    const resposta = await pedir(`/contatos/${leadId}`, sessao.cookie);
    expect(resposta.status).toBe(200);

    const html = await resposta.text();
    expect(html).toContain(NOME);
    expect(html).not.toContain('id="processos"');
    expect(html).not.toContain('id="financeiro"');
    expect(html).not.toContain("Novo processo");
    // Em vez de um vazio, a tela diz quando eles chegam.
    expect(html).toContain("depois do Ganho");
    // O parceiro é a gestão da organização do lead: vê o atalho (CLI-11).
    expect(html).toContain("Marcar como cliente");
    expect(html).toContain(`/crm/${negocioId}`);
  }, 60_000);

  it("negócio que não existe dá 404, não erro", async () => {
    const resposta = await pedir(`/crm/${crypto.randomUUID()}`, sessao.cookie);
    expect(resposta.status).toBe(404);
  }, 60_000);

  it("o quadro leva o cartão para a tela do lead", async () => {
    const html = await (await pedir("/crm", sessao.cookie)).text();

    expect(html).toContain(`/crm/${negocioId}`);
  }, 60_000);

  // Por último: muda o lead (a forma vai pelo link, e os dados chegam).
  it("a forma vai pelo link da ficha: o cliente abre sem login, manda os dados e chega ao pagamento", async () => {
    const { supabase } = sessao;
    const { data: negocio } = await supabase
      .from("opportunities")
      .select("organization_id")
      .eq("id", negocioId)
      .single();
    const item = await supabase.from("opportunity_items").insert({
      organization_id: negocio!.organization_id,
      opportunity_id: negocioId,
      visa_name: "EB-2 NIW",
      amount: 6000,
      currency: "USD",
    });
    if (item.error) throw new Error(`Visto da fumaça não criado: ${item.error.message}`);

    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
      new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
    );
    const salvo = await supabase.rpc("salvar_forma_de_pagamento", {
      p_negocio: negocioId,
      p_forma: {
        partes: [
          {
            label: "Cartão",
            method: "cartao",
            currency: "BRL",
            total: 21527.76,
            installments_count: 1,
            usd_equivalent: 3900,
            parcelas: [{ number: 1, amount: 21527.76, due_on: dia }],
          },
        ],
      },
    });
    if (salvo.error) throw new Error(`Forma da fumaça não salva: ${salvo.error.message}`);
    const { data: forma } = await supabase
      .from("payment_plans")
      .select("updated_at")
      .eq("opportunity_id", negocioId)
      .single();
    const enviado = await supabase.rpc("enviar_forma_de_pagamento", {
      p_negocio: negocioId,
      p_versao: forma!.updated_at,
    });
    if (enviado.error) throw new Error(`Forma da fumaça não enviada: ${enviado.error.message}`);
    const token = enviado.data as string;

    // O lead: o cartão com a forma enviada e o link.
    const lead = await (await pedir(`/crm/${negocioId}`, sessao.cookie)).text();
    expect(lead).toContain("enviada");
    expect(lead).toContain("Copiar link");

    // Sem login: o passo 1, os dados pessoais.
    const passo1 = await pedir(`/cadastro/${token}`, false);
    expect(passo1.status).toBe(200);
    expect(await passo1.text()).toContain("Passo 1 de 2");

    const dados = await anonimoDeTeste().rpc("enviar_ficha_de_cadastro", {
      p_token: token,
      p_dados: fichaCompleta(NOME),
      p_consentimento: ACEITE,
    });
    if (dados.error) throw new Error(`Dados da fumaça não enviados: ${dados.error.message}`);

    // De novo, sem login: o pagamento, com a conversão.
    const passo2 = await pedir(`/cadastro/${token}`, false);
    expect(passo2.status).toBe(200);
    const html = (await passo2.text()).replaceAll("&nbsp;", " ").replaceAll(" ", " ");
    expect(html).toContain("Confirmo");
    expect(html).toContain("Há algo errado");
    expect(html).toContain("convertidos para");
  }, 60_000);
});
