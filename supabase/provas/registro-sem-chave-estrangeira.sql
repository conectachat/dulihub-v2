-- Prova do registro de alterações sem chave estrangeira (0074, spec §5,
-- critério 15).
--
-- Roda no SQL Editor (ou pelo conector) como `postgres`. Não deixa nada no
-- banco: tudo acontece num bloco que termina em `raise exception`, e o erro
-- desfaz a transação inteira — o usuário "Prova…", o perfil dele, o cliente,
-- a cobrança, a parcela e as linhas do registro. O resultado vem na própria
-- mensagem do erro. Usa a organização de teste (`parceiro-teste`).
--
-- Por que não está na suíte de RLS: a suíte entra como usuário autenticado,
-- que não exclui usuário — e a conta de teste não se apaga pela API. O que
-- importa aqui é o defeito da 0060: uma chave `on delete set null` em
-- `changed_by` faria a exclusão do usuário dar `update` no registro, a trava
-- recusaria, e a exclusão inteira cairia. Sem chave, o usuário sai e o
-- registro fica como estava, com o nome copiado.
--
-- Esperado depois da 0074, numa linha:
--   fks=[0] linhas_antes=[2] exclusao=[passou] linhas_depois=[2]
--   quem_depois=[prova-registro@teste.dulihub] update=[O registro de alterações não se altera.]
--   delete=[O registro de alterações não se altera.]

do $$
declare
  v_org uuid; v_user uuid := gen_random_uuid(); v_pessoa uuid; v_cobranca uuid;
  r_fks int; r_antes int; r_exclusao text; r_depois int; r_quem text; r_update text; r_delete text;
begin
  perform set_config('lock_timeout', '3s', true);

  -- Nenhuma chave estrangeira na tabela.
  select count(*) into r_fks
  from information_schema.table_constraints
  where table_schema = 'public' and table_name = 'receivable_changes'
    and constraint_type = 'FOREIGN KEY';

  select id into v_org from public.organizations where slug = 'parceiro-teste';

  -- Um usuário só desta prova; o perfil nasce pelo gatilho da 0001.
  insert into auth.users (id, aud, role, email)
  values (v_user, 'authenticated', 'authenticated', 'prova-registro@teste.dulihub');

  -- O cliente nasce sem usuário (como `postgres`): o que se prova é a
  -- cobrança, e cliente direto só a gestão cria.
  insert into public.people (organization_id, full_name, email, phone_country_code, phone, lifecycle_stage)
  values (v_org, 'Prova do registro (desfeita)', 'prova-registro-cliente@teste.dulihub', '+55', '31999990074', 'client')
  returning id into v_pessoa;

  -- Como se fosse ele pela API: o gatilho lê `auth.uid()`.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  insert into public.receivables (organization_id, person_id, title, amount)
  values (v_org, v_pessoa, 'Prova do registro', 100)
  returning id into v_cobranca;
  insert into public.installments (organization_id, receivable_id, number, amount, due_on)
  values (v_org, v_cobranca, 1, 100, date '2026-12-10');

  select count(*) into r_antes from public.receivable_changes where changed_by = v_user;

  -- Excluir o usuário que tem linhas no registro.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  begin
    delete from auth.users where id = v_user;
    r_exclusao := 'passou';
  exception when others then r_exclusao := sqlerrm; end;

  select count(*), max(changed_by_name) into r_depois, r_quem
  from public.receivable_changes where changed_by = v_user;

  -- Nem o `postgres`, que passa por cima da RLS, mexe no registro.
  begin
    update public.receivable_changes set changed_by_name = 'Forjado' where changed_by = v_user;
    r_update := 'passou';
  exception when others then r_update := sqlerrm; end;
  begin
    delete from public.receivable_changes where changed_by = v_user;
    r_delete := 'passou';
  exception when others then r_delete := sqlerrm; end;

  raise exception 'PROVA fks=[%] linhas_antes=[%] exclusao=[%] linhas_depois=[%] quem_depois=[%] update=[%] delete=[%]',
    r_fks, r_antes, r_exclusao, r_depois, r_quem, r_update, r_delete;
end $$;
