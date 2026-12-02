-- 0075 — o registro guarda o login de quem fez, não o nome editável
--
-- Revisão da 0074 (27/nov). Quatro acertos no registro de alterações:
--
-- 1. **Quem fez vem de `auth.users.email`, não de `profiles`.** A 0074
--    copiava `profiles.full_name` (ou o e-mail do perfil), e cada um edita o
--    próprio perfil (`profiles_update_self`): bastava se renomear antes de
--    mexer na cobrança para o registro permanente mostrar outra pessoa. O
--    e-mail de login não se muda pela API, e o gatilho (`security definer`)
--    lê ali. A coluna passa a se chamar `changed_by_email`, que é o que ela
--    guarda; `changed_by` continua sendo a identidade. A tela mostra o nome
--    atual do perfil quando `changed_by` ainda existe, e o e-mail guardado
--    quando o usuário foi apagado.
--    As linhas que já existiam ficam como estão: em 28/nov nenhum perfil tem
--    nome, e todas (164) já guardavam exatamente o e-mail de login. Não há o
--    que corrigir — e o registro não se altera.
-- 2. **Com login, nunca "Sistema".** "Sistema" fica só para quando não há
--    `auth.uid()`. Usuário sem e-mail (hoje não existe) grava o próprio uid
--    como texto, para a linha não parecer escrita pelo sistema.
-- 3. **Nem o `service_role` escreve.** A chave secreta passava por cima da
--    RLS e ainda tinha `insert`: dava para forjar uma linha inteira. Sem
--    `insert`, `update`, `delete` e `truncate` para ele, quem escreve é só o
--    gatilho, que roda como o dono da função. Nada no repositório usa a chave
--    secreta para gravar aqui.
-- 4. **Ordem estável: `seq`.** Linhas da mesma transação têm o mesmo
--    `changed_at` (o `now()` é o do começo dela), e na exclusão em cascata as
--    parcelas são gravadas antes do cabeçalho. Quem lê ordena por
--    `(changed_at, seq)`; o índice da leitura da tela passa a incluir `seq`.

-- ------------------------------------------------------------------- colunas

alter table public.receivable_changes
  rename column changed_by_name to changed_by_email;

alter table public.receivable_changes
  add column seq bigint generated always as identity;

drop index public.receivable_changes_cobranca_idx;
create index receivable_changes_cobranca_idx
  on public.receivable_changes (receivable_id, changed_at, seq);

comment on column public.receivable_changes.changed_by_email is
  'E-mail de login (auth.users) de quem fez, copiado na hora; o uid em texto se não houver e-mail; "Sistema" sem login. Nunca o nome do perfil, que o usuário edita.';
comment on column public.receivable_changes.seq is
  'Ordem de gravação. Ler por (changed_at, seq): changed_at se repete dentro da mesma transação.';

-- ------------------------------------------------------------- service_role

revoke insert, update, delete, truncate on public.receivable_changes from service_role;

-- ---------------------------------------------------------------- o gatilho

-- A mesma da 0074, trocando só de onde vem quem fez.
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
  v_login    text;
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

  -- O login, que ninguém troca pela API; nunca o nome do perfil.
  if v_quem is null then
    v_login := 'Sistema';
  else
    select nullif(btrim(u.email), '') into v_login from auth.users u where u.id = v_quem;
    v_login := coalesce(v_login, v_quem::text);
  end if;

  insert into public.receivable_changes
    (organization_id, receivable_id, installment_id, person_id, operation,
     before, after, changed_by, changed_by_email)
  values
    ((v_linha ->> 'organization_id')::uuid, v_cobranca, v_parcela, v_pessoa, lower(tg_op),
     v_antes, v_depois, v_quem, v_login);

  return null;
end;
$$;

revoke execute on function private.registrar_alteracao_financeira() from public, anon, authenticated;
