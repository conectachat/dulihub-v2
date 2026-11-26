-- 0072 — o texto do contrato (contrato, etapa A; CTR-1, CTR-2, CTR-5)
--
-- O app monta o contrato padrão com a ficha conferida e a forma confirmada do
-- lead; a equipe vê a prévia, edita aquele contrato, gera de novo e baixa o
-- Word. Nada sai do app nesta etapa (o ZapSign é a etapa B).
--
-- As decisões de modelagem:
--
-- * Sem a tabela `contracts` do §8 do desenho (P1 do plano): na etapa A ela só
--   guardaria o id do negócio, e o §8 diz "proposta, não definitiva".
--   `contract_versions` aponta direto para o negócio, e o índice único parcial
--   `contract_versions_uma_aberta` garante uma versão não terminal (rascunho,
--   enviando, enviada) por negócio. Se a B precisar de linha por contrato, é
--   uma migration a mais.
-- * O banco guarda só o corpo (P2): as peças que o app calcula (os dados da
--   ficha, a cláusula de pagamento, o texto de cada visto) são nós do Plate
--   dentro do `body` — `campo_do_contrato`/`bloco_do_contrato` no modelo,
--   `peca_campo`/`peca_bloco` na versão, com o `hash` do que o app gerou.
--   "Editado à mão" é hash diferente, calculado na tela: não há cópia paralela
--   para guardar. O banco confere só que o corpo é lista de nós e o tamanho.
-- * O histórico registra gerar e gerar de novo; editar não (P10): cada Salvar
--   viraria uma linha no histórico.
-- * A versão só muda pelas três funções (`gerar_contrato`, `editar_contrato`,
--   `regerar_contrato`), `security invoker`, que ligam a marca
--   `dulihub.via_contrato` — guardando o valor anterior e devolvendo-o no fim
--   (P15 da 4b). O gatilho recusa o resto: o `update` de `status` pela API
--   forjaria um contrato assinado na etapa B. Sem policy de delete; o gatilho
--   de delete só deixa passar a cascata.
-- * A versão grava a resposta confirmada da forma (`plan_response_id`) e o
--   `updated_at` da pessoa (`person_updated_at`) de quando foi gerada. Com
--   eles, editar sabe se a ficha ou a forma mudaram depois ("use Gerar de
--   novo"), e gerar sabe se a tela leu o que está gravado agora. A versão que
--   a tela viu é o `updated_at` da versão, que vai e volta como texto (os
--   microssegundos contam, foco 1 da 4b).
-- * As duas chaves da versão são `on delete cascade`: o negócio e a resposta
--   só se apagam na cascata da pessoa, e com a ação padrão a ordem das
--   cascatas derrubava o delete da pessoa (a lição da 0066).
-- * O modelo (`contract_templates`), um por organização, grava-se pelo
--   cliente do navegador com RLS, só pela gestão (P9); o texto do contrato de
--   cada visto é uma coluna de `visa_types`, que já vai pela fila do espelho.

-- ------------------------------------------------------------- o modelo

create table public.contract_templates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  body            jsonb not null default '[]'::jsonb
                  constraint contract_templates_corpo check (jsonb_typeof(body) = 'array'),
  signer_name     text,
  signer_title    text,
  signer_email    text,
  -- A frase de cada método de pagamento na cláusula 3 (P4, P12): {pix: "…"}.
  method_phrases  jsonb not null default '{}'::jsonb
                  constraint contract_templates_frases check (jsonb_typeof(method_phrases) = 'object'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  unique (id, organization_id),
  -- Um modelo por organização.
  unique (organization_id)
);

comment on table public.contract_templates is
  'O modelo do contrato da organização (CTR-1): corpo com as peças, quem assina pela Duli e as frases por método.';

-- ------------------------------------------------- o texto de cada visto

alter table public.visa_types
  add column contract_text jsonb
  constraint visa_types_texto_do_contrato check (contract_text is null or jsonb_typeof(contract_text) = 'array');

comment on column public.visa_types.contract_text is
  'O texto do contrato deste visto (CTR-2), em nós do Plate. Nulo: o visto ainda não tem texto.';

-- ------------------------------------------------------- as versões

create table public.contract_versions (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  opportunity_id    uuid not null,
  number            integer not null check (number > 0),
  status            text not null default 'rascunho'
                    check (status in ('rascunho', 'enviando', 'enviada', 'assinada', 'recusada', 'cancelada')),
  body              jsonb not null
                    constraint contract_versions_corpo check (jsonb_typeof(body) = 'array'),
  -- A resposta confirmada da forma e a versão da pessoa de quando o contrato
  -- foi gerado (ou gerado de novo).
  plan_response_id  uuid not null,
  person_updated_at timestamptz not null,
  created_by        uuid references public.profiles(id) on delete set null,
  updated_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  unique (id, organization_id),
  unique (opportunity_id, number),

  constraint contract_versions_opportunity_same_org
    foreign key (opportunity_id, organization_id)
    references public.opportunities (id, organization_id) on delete cascade,

  constraint contract_versions_response_same_org
    foreign key (plan_response_id, organization_id)
    references public.payment_plan_responses (id, organization_id) on delete cascade
);

comment on table public.contract_versions is
  'As versões do contrato do negócio (CTR-5). Mudam só pelas funções do contrato; não se apagam.';

-- Uma versão não terminal por negócio (P1).
create unique index contract_versions_uma_aberta
  on public.contract_versions (opportunity_id)
  where status in ('rascunho', 'enviando', 'enviada');

create index contract_versions_response_idx on public.contract_versions (plan_response_id);
create index contract_templates_org_updated_idx on public.contract_templates (organization_id, updated_at);
create index contract_versions_org_updated_idx on public.contract_versions (organization_id, updated_at);

-- ------------------------------------------- updated_at e lápide nas duas

do $$
declare
  t text;
begin
  foreach t in array array['contract_templates', 'contract_versions']
  loop
    execute format(
      'create trigger %I before update on public.%I
       for each row execute function private.set_updated_at()',
      t || '_set_updated_at', t);
    execute format(
      'create trigger %I after delete on public.%I
       for each row execute function private.marcar_lapide()',
      t || '_marcar_lapide', t);
  end loop;
end $$;

-- ------------------------------------------------------------------- RLS

alter table public.contract_templates enable row level security;
alter table public.contract_versions enable row level security;

-- O modelo: membros leem (o lead monta o contrato com ele); só a gestão grava.
-- Sem delete: pela API apaga 0 linhas.
create policy contract_templates_select on public.contract_templates
  for select to authenticated
  using (organization_id in (select private.current_user_organizations()));

create policy contract_templates_insert on public.contract_templates
  for insert to authenticated
  with check ((select private.current_user_manages(organization_id)));

create policy contract_templates_update on public.contract_templates
  for update to authenticated
  using ((select private.current_user_manages(organization_id)))
  with check ((select private.current_user_manages(organization_id)));

-- As versões, como `payment_plans`: só membros (o cliente do portal não lê).
-- Quem mexe, e como, decidem as funções; o gatilho abaixo recusa o resto.
create policy contract_versions_select on public.contract_versions
  for select to authenticated
  using (organization_id in (select private.current_user_organizations()));

create policy contract_versions_insert on public.contract_versions
  for insert to authenticated
  with check (organization_id in (select private.current_user_organizations()));

create policy contract_versions_update on public.contract_versions
  for update to authenticated
  using (organization_id in (select private.current_user_organizations()))
  with check (organization_id in (select private.current_user_organizations()));

-- Sem delete: pela API apaga 0 linhas. O gatilho abaixo é a segunda camada.

-- ---------------------------------------------------------------- travas

create function private.contract_versions_so_pelas_funcoes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- As funções do contrato, e migration ou painel (sem usuário, 0036).
  if coalesce(current_setting('dulihub.via_contrato', true), '') = 'on'
     or (select auth.uid()) is null then
    return new;
  end if;

  -- A ação da chave quando o usuário é excluído (a lição da 0060): só anula
  -- `created_by` ou `updated_by`, e não mexe em mais nada.
  if tg_op = 'UPDATE'
     and pg_trigger_depth() > 1
     and (new.created_by is null or new.created_by is not distinct from old.created_by)
     and (new.updated_by is null or new.updated_by is not distinct from old.updated_by)
     and (to_jsonb(new) - 'created_by' - 'updated_by' - 'updated_at')
         = (to_jsonb(old) - 'created_by' - 'updated_by' - 'updated_at') then
    return new;
  end if;

  raise exception 'Mude o contrato pela tela do negócio.' using errcode = 'P0001';
end;
$$;

create function private.contract_versions_nao_se_apaga()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A cascata do negócio e da pessoa passa; sem usuário também (0036).
  if pg_trigger_depth() < 2 and (select auth.uid()) is not null then
    raise exception 'O contrato não se apaga.' using errcode = 'P0001';
  end if;
  return old;
end;
$$;

revoke execute on function private.contract_versions_so_pelas_funcoes() from public, anon, authenticated;
revoke execute on function private.contract_versions_nao_se_apaga() from public, anon, authenticated;

create trigger contract_versions_so_pelas_funcoes
  before insert or update on public.contract_versions
  for each row execute function private.contract_versions_so_pelas_funcoes();

create trigger contract_versions_nao_se_apaga
  before delete on public.contract_versions
  for each row execute function private.contract_versions_nao_se_apaga();

-- -------------------------------------------------------- conferências

-- O corpo que chega da tela: lista de nós, até 1 MB.
create function private.erro_do_corpo_do_contrato(p_corpo jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_corpo) is distinct from 'array' then 'O contrato veio num formato inválido.'
    when octet_length(p_corpo::text) > 1048576 then 'O contrato passou do tamanho máximo.'
  end
$$;

revoke execute on function private.erro_do_corpo_do_contrato(jsonb) from public, anon;
grant execute on function private.erro_do_corpo_do_contrato(jsonb) to authenticated;

-- Pode gerar (ou gerar de novo) o contrato deste negócio, com a ficha e a
-- forma que a tela leu? Na ordem do `oQueFaltaParaOContrato` da tela, até
-- onde o banco sabe; devolve a primeira frase, ou nulo. Sob a RLS de quem
-- chama: o negócio e o que é dele vêm das policies.
create function private.erro_do_contrato(p_negocio uuid, p_resposta uuid, p_pessoa_versao timestamptz)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_negocio  record;
  v_ficha    record;
  v_forma    text;
  v_resposta uuid;
  v_pessoa   timestamptz;
begin
  select o.organization_id, o.person_id, o.owner_id, o.status into v_negocio
  from public.opportunities o
  where o.id = p_negocio;
  if not found then
    return 'Negócio não encontrado.';
  end if;

  -- CRM-10: o dono do negócio ou a gestão.
  if v_negocio.owner_id is distinct from (select auth.uid())
     and not private.current_user_manages(v_negocio.organization_id) then
    return 'Só o dono do negócio ou a gestão mexem no contrato.';
  end if;

  if v_negocio.status <> 'open' then
    return 'O negócio está encerrado; reabra para mexer no contrato.';
  end if;

  -- A ficha recebida: o link mais recente com os dados, cancelado ou não — a
  -- regra de `fichaRecebida` (`features/cadastro/regras.ts`).
  select f.reviewed_at into v_ficha
  from public.registration_forms f
  where f.person_id = v_negocio.person_id
    and f.submitted_at is not null
  order by f.created_at desc
  limit 1;
  if not found then
    return 'Falta a ficha de cadastro do cliente.';
  end if;
  if v_ficha.reviewed_at is null then
    return 'Há uma ficha recebida por conferir. Confira antes de gerar o contrato.';
  end if;

  select pp.status into v_forma
  from public.payment_plans pp
  where pp.opportunity_id = p_negocio;
  if v_forma is distinct from 'confirmada' then
    return 'Falta a forma de pagamento confirmada.';
  end if;

  -- O que a tela leu é o que está gravado agora: a última confirmação (do
  -- cliente ou da equipe) e a versão da pessoa.
  select r.id into v_resposta
  from public.payment_plan_responses r
  join public.payment_plans pp on pp.id = r.plan_id
  where pp.opportunity_id = p_negocio
    and r.decision in ('confirmada', 'confirmada_pela_equipe')
  order by r.answered_at desc, r.created_at desc
  limit 1;

  select p.updated_at into v_pessoa
  from public.people p
  where p.id = v_negocio.person_id;

  if v_resposta is distinct from p_resposta or v_pessoa is distinct from p_pessoa_versao then
    return 'A ficha ou a forma mudaram enquanto você olhava. Atualize a página.';
  end if;

  return null;
end;
$$;

revoke execute on function private.erro_do_contrato(uuid, uuid, timestamptz) from public, anon;
grant execute on function private.erro_do_contrato(uuid, uuid, timestamptz) to authenticated;

-- ------------------------------------------------------------- as funções

create function public.gerar_contrato(
  p_negocio       uuid,
  p_corpo         jsonb,
  p_resposta      uuid,
  p_pessoa_versao timestamptz
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_negocio record;
  v_marca   text := coalesce(current_setting('dulihub.via_contrato', true), '');
  v_erro    text;
  v_numero  integer;
  v_id      uuid;
begin
  -- A RLS de quem chama vale: negócio de outra organização não aparece.
  select o.id, o.organization_id, o.person_id into v_negocio
  from public.opportunities o
  where o.id = p_negocio
  for share;
  if not found then
    raise exception 'Negócio não encontrado.' using errcode = 'P0001';
  end if;

  -- A forma, depois do negócio (a ordem das funções da forma): o Refazer não
  -- corre junto com o gerar.
  perform 1 from public.payment_plans pp where pp.opportunity_id = p_negocio for share;

  v_erro := coalesce(private.erro_do_corpo_do_contrato(p_corpo),
                     private.erro_do_contrato(p_negocio, p_resposta, p_pessoa_versao));
  if v_erro is not null then
    raise exception '%', v_erro using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.contract_versions v
    where v.opportunity_id = p_negocio and v.status = 'rascunho'
  ) then
    raise exception 'Este negócio já tem um contrato em rascunho.' using errcode = 'P0001';
  end if;

  select coalesce(max(v.number), 0) + 1 into v_numero
  from public.contract_versions v
  where v.opportunity_id = p_negocio;

  perform set_config('dulihub.via_contrato', 'on', true);

  begin
    insert into public.contract_versions
      (organization_id, opportunity_id, number, status, body, plan_response_id, person_updated_at,
       created_by, updated_by)
    values
      (v_negocio.organization_id, p_negocio, v_numero, 'rascunho', p_corpo, p_resposta, p_pessoa_versao,
       (select auth.uid()), (select auth.uid()))
    returning id into v_id;
  exception when unique_violation then
    -- Dois Gerar ao mesmo tempo: o segundo bate no índice de uma aberta.
    raise exception 'Este negócio já tem um contrato em rascunho.' using errcode = 'P0001';
  end;

  insert into public.activities (organization_id, person_id, opportunity_id, type, description, created_by)
  values (v_negocio.organization_id, v_negocio.person_id, p_negocio,
          'contrato', format('Contrato gerado (versão %s)', v_numero), (select auth.uid()));

  perform set_config('dulihub.via_contrato', v_marca, true);
  return v_id;
end;
$$;

create function public.editar_contrato(p_versao uuid, p_versao_lida timestamptz, p_corpo jsonb)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_negocio  record;
  v_versao   record;
  v_marca    text := coalesce(current_setting('dulihub.via_contrato', true), '');
  v_erro     text;
  v_forma    text;
  v_resposta uuid;
  v_pessoa   timestamptz;
  v_nova     timestamptz;
begin
  select o.id, o.organization_id, o.person_id, o.owner_id, o.status into v_negocio
  from public.contract_versions v
  join public.opportunities o on o.id = v.opportunity_id
  where v.id = p_versao;
  if not found then
    raise exception 'Negócio não encontrado.' using errcode = 'P0001';
  end if;

  -- Negócio, forma e versão, nessa ordem.
  perform 1 from public.opportunities o where o.id = v_negocio.id for share;
  perform 1 from public.payment_plans pp where pp.opportunity_id = v_negocio.id for share;

  select v.status, v.updated_at, v.plan_response_id, v.person_updated_at into v_versao
  from public.contract_versions v
  where v.id = p_versao
  for update;

  v_erro := private.erro_do_corpo_do_contrato(p_corpo);
  if v_erro is not null then
    raise exception '%', v_erro using errcode = 'P0001';
  end if;

  if v_negocio.owner_id is distinct from (select auth.uid())
     and not private.current_user_manages(v_negocio.organization_id) then
    raise exception 'Só o dono do negócio ou a gestão mexem no contrato.' using errcode = 'P0001';
  end if;
  if v_negocio.status <> 'open' then
    raise exception 'O negócio está encerrado; reabra para mexer no contrato.' using errcode = 'P0001';
  end if;
  if v_versao.status <> 'rascunho' then
    raise exception 'Só o contrato em rascunho se edita.' using errcode = 'P0001';
  end if;
  if v_versao.updated_at is distinct from p_versao_lida then
    raise exception 'O contrato mudou enquanto você olhava. Atualize a página.' using errcode = 'P0001';
  end if;

  -- A ficha e a forma de agora contra as que geraram a versão.
  select pp.status into v_forma
  from public.payment_plans pp
  where pp.opportunity_id = v_negocio.id;

  select r.id into v_resposta
  from public.payment_plan_responses r
  join public.payment_plans pp on pp.id = r.plan_id
  where pp.opportunity_id = v_negocio.id
    and r.decision in ('confirmada', 'confirmada_pela_equipe')
  order by r.answered_at desc, r.created_at desc
  limit 1;

  select p.updated_at into v_pessoa
  from public.people p
  where p.id = v_negocio.person_id;

  if v_forma is distinct from 'confirmada'
     or v_resposta is distinct from v_versao.plan_response_id
     or v_pessoa is distinct from v_versao.person_updated_at then
    raise exception 'A ficha ou a forma mudaram: use Gerar de novo.' using errcode = 'P0001';
  end if;

  perform set_config('dulihub.via_contrato', 'on', true);

  update public.contract_versions
  set body = p_corpo, updated_by = (select auth.uid())
  where id = p_versao
  returning updated_at into v_nova;

  perform set_config('dulihub.via_contrato', v_marca, true);
  -- No formato do PostgREST, que a tela devolve no próximo Salvar.
  return to_jsonb(v_nova) #>> '{}';
end;
$$;

create function public.regerar_contrato(
  p_versao        uuid,
  p_versao_lida   timestamptz,
  p_corpo         jsonb,
  p_resposta      uuid,
  p_pessoa_versao timestamptz
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_negocio record;
  v_versao  record;
  v_marca   text := coalesce(current_setting('dulihub.via_contrato', true), '');
  v_erro    text;
  v_nova    timestamptz;
begin
  select o.id, o.organization_id, o.person_id, o.owner_id, o.status into v_negocio
  from public.contract_versions v
  join public.opportunities o on o.id = v.opportunity_id
  where v.id = p_versao;
  if not found then
    raise exception 'Negócio não encontrado.' using errcode = 'P0001';
  end if;

  perform 1 from public.opportunities o where o.id = v_negocio.id for share;
  perform 1 from public.payment_plans pp where pp.opportunity_id = v_negocio.id for share;

  select v.number, v.status, v.updated_at into v_versao
  from public.contract_versions v
  where v.id = p_versao
  for update;

  v_erro := private.erro_do_corpo_do_contrato(p_corpo);
  if v_erro is not null then
    raise exception '%', v_erro using errcode = 'P0001';
  end if;

  if v_negocio.owner_id is distinct from (select auth.uid())
     and not private.current_user_manages(v_negocio.organization_id) then
    raise exception 'Só o dono do negócio ou a gestão mexem no contrato.' using errcode = 'P0001';
  end if;
  if v_negocio.status <> 'open' then
    raise exception 'O negócio está encerrado; reabra para mexer no contrato.' using errcode = 'P0001';
  end if;
  if v_versao.status <> 'rascunho' then
    raise exception 'Só o contrato em rascunho se edita.' using errcode = 'P0001';
  end if;
  if v_versao.updated_at is distinct from p_versao_lida then
    raise exception 'O contrato mudou enquanto você olhava. Atualize a página.' using errcode = 'P0001';
  end if;

  -- A ficha e a forma novas: as que a tela leu para montar o corpo.
  v_erro := private.erro_do_contrato(v_negocio.id, p_resposta, p_pessoa_versao);
  if v_erro is not null then
    raise exception '%', v_erro using errcode = 'P0001';
  end if;

  perform set_config('dulihub.via_contrato', 'on', true);

  update public.contract_versions
  set body              = p_corpo,
      plan_response_id  = p_resposta,
      person_updated_at = p_pessoa_versao,
      updated_by        = (select auth.uid())
  where id = p_versao
  returning updated_at into v_nova;

  insert into public.activities (organization_id, person_id, opportunity_id, type, description, created_by)
  values (v_negocio.organization_id, v_negocio.person_id, v_negocio.id,
          'contrato', format('Contrato gerado de novo (versão %s)', v_versao.number), (select auth.uid()));

  perform set_config('dulihub.via_contrato', v_marca, true);
  return to_jsonb(v_nova) #>> '{}';
end;
$$;

-- O último dia para assinar se o contrato for enviado hoje: o mesmo prazo do
-- link com a forma (3 dias úteis), e o dia de São Paulo um milissegundo antes
-- do fim — como `ultimoDiaDoLink`. A tela não conta dias úteis.
create function public.ultimo_dia_para_assinar()
returns date
language sql
stable
security invoker
set search_path = ''
as $$
  select ((private.fim_do_prazo_em_dias_uteis(now(), 3) - interval '1 millisecond')
          at time zone 'America/Sao_Paulo')::date
$$;

revoke execute on function public.gerar_contrato(uuid, jsonb, uuid, timestamptz) from public, anon;
revoke execute on function public.editar_contrato(uuid, timestamptz, jsonb) from public, anon;
revoke execute on function public.regerar_contrato(uuid, timestamptz, jsonb, uuid, timestamptz) from public, anon;
revoke execute on function public.ultimo_dia_para_assinar() from public, anon;
grant execute on function public.gerar_contrato(uuid, jsonb, uuid, timestamptz) to authenticated;
grant execute on function public.editar_contrato(uuid, timestamptz, jsonb) to authenticated;
grant execute on function public.regerar_contrato(uuid, timestamptz, jsonb, uuid, timestamptz) to authenticated;
grant execute on function public.ultimo_dia_para_assinar() to authenticated;
