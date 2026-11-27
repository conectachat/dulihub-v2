-- 0074 — registro de quem alterou cobrança e parcela (parcelas editáveis, spec §5)
--
-- Toda alteração em cobrança e parcela fica gravada com quem fez: criar
-- (manual ou pelo Ganho), editar parcelas, mudar o total, renomear, dar e
-- desfazer baixa, mudar vencimento, excluir. Decisão do Renato, 27/nov.
--
-- **Gatilho, e não cada tela gravando a sua**, para nenhum caminho escapar: a
-- fila do aparelho, o `ganhar_negocio`, as funções da reprogramação que vêm
-- depois (0075, 0076), um `update` direto pela API, a cascata da pessoa
-- excluída. Ninguém tem policy de `insert` aqui; só o gatilho escreve, como em
-- `deleted_rows` (0029), e por isso ele é `security definer` em `private`.
--
-- O gatilho **nunca recusa** a gravação que registra: a migration entra com o
-- app de hoje no ar, e nada que ele grava pode passar a cair. `update` que não
-- muda nada (fora `updated_at`) não grava linha; o que muda grava só as
-- colunas que mudaram, antes e depois.
--
-- **Sem nenhuma chave estrangeira** (revisão de 27/nov). Uma `on delete set
-- null` em `changed_by` faria a exclusão de um usuário dar `update` no
-- registro; a trava abaixo recusaria, e a exclusão inteira cairia — o defeito
-- que a 0060 consertou na forma de pagamento. Sem chave, nada de fora toca o
-- registro: ele sobrevive à exclusão da cobrança, da pessoa e do usuário.
-- Por isso o nome de quem fez vai **copiado** na hora (`changed_by_name`): o
-- usuário apagado continua aparecendo pelo nome. Sem nome no perfil, vai o
-- e-mail — em 27/nov nenhum perfil tem `full_name`, e a coluna é obrigatória;
-- sem `auth.uid()` (caminho sem login, que hoje não existe para cobrança),
-- "Sistema".
--
-- `person_id` **pode ser nulo** na linha de parcela: na exclusão da cobrança,
-- as parcelas saem em cascata depois do cabeçalho, e o gatilho da parcela já
-- não acha a cobrança para ler a pessoa. A tela lista por `receivable_id`,
-- que toda linha tem.
--
-- Ninguém altera nem apaga o registro, nem a gestão, por caminho nenhum: sem
-- policy de escrita, sem permissão de escrita para `anon`/`authenticated`, e
-- um gatilho que recusa `update`, `delete` e `truncate` até para quem passa
-- por cima da RLS. A equipe da organização lê.
--
-- E o `unique (receivable_id, number)` das parcelas passa a ser **adiável**,
-- com o mesmo nome e ainda imediato por padrão: fora de quem pedir
-- `set constraints ... deferred`, nada muda. É para a renumeração da
-- `reprogramar_cobranca` (0076) trocar os números de uma vez, sem número
-- intermediário (e sem linha intermediária neste registro).

-- ---------------------------------------------------------- receivable_changes

create table public.receivable_changes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  receivable_id   uuid not null,
  installment_id  uuid,
  person_id       uuid,
  operation       text not null check (operation in ('insert', 'update', 'delete')),
  before          jsonb,
  after           jsonb,
  changed_by      uuid,
  changed_by_name text not null,
  changed_at      timestamptz not null default now()
);

-- A leitura da tela: as alterações de uma cobrança, em ordem.
create index receivable_changes_cobranca_idx
  on public.receivable_changes (receivable_id, changed_at);

comment on table public.receivable_changes is
  'Quem alterou cobrança e parcela, e o quê. Escrita só por gatilho; ninguém altera nem apaga. Sem chave estrangeira, de propósito (0074).';
comment on column public.receivable_changes.installment_id is
  'Nulo na linha da cobrança.';
comment on column public.receivable_changes.person_id is
  'Nulo na parcela apagada junto com a cobrança: a cascata chega depois do cabeçalho.';
comment on column public.receivable_changes.changed_by_name is
  'Nome (ou e-mail) de quem fez, copiado na hora; "Sistema" sem login.';

alter table public.receivable_changes enable row level security;

create policy receivable_changes_select on public.receivable_changes
  for select to authenticated
  using (organization_id in (select private.current_user_organizations()));

revoke insert, update, delete, truncate on public.receivable_changes from anon, authenticated;

-- ------------------------------------------------------- ninguém altera nada

create or replace function private.registro_nao_se_altera()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'O registro de alterações não se altera.' using errcode = 'P0001';
end;
$$;

revoke execute on function private.registro_nao_se_altera() from public, anon, authenticated;

create trigger receivable_changes_nao_se_altera
  before update or delete on public.receivable_changes
  for each row execute function private.registro_nao_se_altera();

create trigger receivable_changes_nao_se_trunca
  before truncate on public.receivable_changes
  for each statement execute function private.registro_nao_se_altera();

-- ---------------------------------------------------------------- o gatilho

create or replace function private.registrar_alteracao_financeira()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- O carimbo não é alteração: `updated_at` muda em todo `update`.
  v_fora     constant text[] := array['created_at', 'updated_at'];
  v_linha    jsonb;
  v_antes    jsonb;
  v_depois   jsonb;
  v_cobranca uuid;
  v_parcela  uuid;
  v_pessoa   uuid;
  v_quem     uuid := (select auth.uid());
  v_nome     text;
begin
  if tg_op = 'INSERT' then
    v_linha  := to_jsonb(new);
    v_depois := v_linha - v_fora;
  elsif tg_op = 'DELETE' then
    v_linha := to_jsonb(old);
    v_antes := v_linha - v_fora;
  else
    v_linha := to_jsonb(new);
    select jsonb_object_agg(a.key, a.value), jsonb_object_agg(a.key, d.value)
      into v_antes, v_depois
    from jsonb_each(to_jsonb(old)) a
    join jsonb_each(v_linha) d on d.key = a.key
    where a.key <> all (v_fora)
      and a.value is distinct from d.value;

    -- Nada mudou de verdade: nada a registrar.
    if v_antes is null then
      return null;
    end if;
  end if;

  if tg_table_name = 'receivables' then
    v_cobranca := (v_linha ->> 'id')::uuid;
    v_pessoa   := (v_linha ->> 'person_id')::uuid;
  else
    v_parcela  := (v_linha ->> 'id')::uuid;
    v_cobranca := (v_linha ->> 'receivable_id')::uuid;
    -- Nulo quando a cobrança já saiu (a cascata da exclusão).
    select r.person_id into v_pessoa from public.receivables r where r.id = v_cobranca;
  end if;

  if v_quem is not null then
    select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.email), ''))
      into v_nome
    from public.profiles p
    where p.id = v_quem;
  end if;

  insert into public.receivable_changes
    (organization_id, receivable_id, installment_id, person_id, operation,
     before, after, changed_by, changed_by_name)
  values
    ((v_linha ->> 'organization_id')::uuid, v_cobranca, v_parcela, v_pessoa, lower(tg_op),
     v_antes, v_depois, v_quem, coalesce(v_nome, 'Sistema'));

  return null;
end;
$$;

revoke execute on function private.registrar_alteracao_financeira() from public, anon, authenticated;

create trigger receivables_registrar_alteracao
  after insert or update or delete on public.receivables
  for each row execute function private.registrar_alteracao_financeira();

create trigger installments_registrar_alteracao
  after insert or update or delete on public.installments
  for each row execute function private.registrar_alteracao_financeira();

-- ------------------------------------------------- o número adiável da parcela

alter table public.installments
  drop constraint installments_receivable_id_number_key,
  add constraint installments_receivable_id_number_key
    unique (receivable_id, number) deferrable initially immediate;
