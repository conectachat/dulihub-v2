-- Prova do registro de alterações: sem chave estrangeira, e quem fez é o
-- login (0074, 0075; spec §5, critério 15).
--
-- Roda no SQL Editor (ou pelo conector) como `postgres`. Não deixa nada no
-- banco: tudo acontece num bloco que termina em `raise exception`, e o erro
-- desfaz a transação inteira — os usuários "Prova…", os perfis, o cliente, a
-- cobrança, a parcela e as linhas do registro. O resultado vem na própria
-- mensagem do erro. Usa a organização de teste (`parceiro-teste`).
--
-- Por que não está na suíte de RLS: a suíte entra como usuário autenticado,
-- que não exclui usuário, não cria usuário sem e-mail e não usa a chave
-- secreta. O que se prova aqui:
--   - nenhuma chave estrangeira: excluir o usuário não toca o registro (o
--     defeito da 0060 seria a exclusão inteira cair);
--   - o `service_role` não escreve no registro (0075);
--   - o nome trocado no perfil não entra: vale o e-mail de login (0075);
--   - com login e sem e-mail (o token de um usuário já excluído: não há
--     linha em `auth.users`), o uid em texto; "Sistema" só sem login (0075);
--   - nem o `postgres` altera ou apaga uma linha.
--
-- Esperado depois da 0075, numa linha:
--   fks=[0] service_role=[insert=f update=f delete=f truncate=f]
--   linhas_antes=[2] quem=[prova-registro@teste.dulihub] sem_email=[<uid>=<uid>]
--   sem_login=[Sistema] exclusao=[passou] linhas_depois=[2]
--   quem_depois=[prova-registro@teste.dulihub]
--   update=[O registro de alterações não se altera.]
--   delete=[O registro de alterações não se altera.]

do $$
declare
  v_org uuid; v_user uuid := gen_random_uuid(); v_sem_usuario uuid := gen_random_uuid();
  v_pessoa uuid; v_cobranca uuid;
  r_fks int; r_sr text; r_antes int; r_quem text; r_sem_email text; r_sem_login text;
  r_exclusao text; r_depois int; r_quem_depois text; r_update text; r_delete text;
begin
  perform set_config('lock_timeout', '3s', true);

  -- Nenhuma chave estrangeira na tabela.
  select count(*) into r_fks
  from information_schema.table_constraints
  where table_schema = 'public' and table_name = 'receivable_changes'
    and constraint_type = 'FOREIGN KEY';

  -- A chave secreta não escreve no registro.
  r_sr := format('insert=%s update=%s delete=%s truncate=%s',
    has_table_privilege('service_role', 'public.receivable_changes', 'INSERT'),
    has_table_privilege('service_role', 'public.receivable_changes', 'UPDATE'),
    has_table_privilege('service_role', 'public.receivable_changes', 'DELETE'),
    has_table_privilege('service_role', 'public.receivable_changes', 'TRUNCATE'));

  select id into v_org from public.organizations where slug = 'parceiro-teste';

  -- Um usuário só desta prova; o perfil nasce pelo gatilho da 0001.
  insert into auth.users (id, aud, role, email)
  values (v_user, 'authenticated', 'authenticated', 'prova-registro@teste.dulihub');

  -- O usuário se renomeia no perfil, como pela API (`profiles_update_self`).
  update public.profiles set full_name = 'Nome forjado' where id = v_user;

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

  select count(*), max(changed_by_email) into r_antes, r_quem
  from public.receivable_changes where changed_by = v_user;

  -- Com login e sem e-mail — o token de quem já foi excluído, sem linha em
  -- `auth.users` (usuário sem e-mail não nasce: `profiles.email` é
  -- obrigatório): o uid em texto, nunca "Sistema".
  perform set_config('request.jwt.claim.sub', v_sem_usuario::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_sem_usuario, 'role', 'authenticated')::text, true);
  update public.receivables set title = 'Prova do registro 2' where id = v_cobranca;
  select v_sem_usuario::text || '=' || max(changed_by_email) into r_sem_email
  from public.receivable_changes where changed_by = v_sem_usuario;

  -- Sem login: "Sistema".
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  update public.receivables set title = 'Prova do registro 3' where id = v_cobranca;
  select changed_by_email into r_sem_login
  from public.receivable_changes
  where receivable_id = v_cobranca and changed_by is null
  order by changed_at desc, seq desc limit 1;

  -- Excluir o usuário que tem linhas no registro.
  begin
    delete from auth.users where id = v_user;
    r_exclusao := 'passou';
  exception when others then r_exclusao := sqlerrm; end;

  select count(*), max(changed_by_email) into r_depois, r_quem_depois
  from public.receivable_changes where changed_by = v_user;

  -- Nem o `postgres`, que passa por cima da RLS, mexe no registro.
  begin
    update public.receivable_changes set changed_by_email = 'Forjado' where changed_by = v_user;
    r_update := 'passou';
  exception when others then r_update := sqlerrm; end;
  begin
    delete from public.receivable_changes where changed_by = v_user;
    r_delete := 'passou';
  exception when others then r_delete := sqlerrm; end;

  raise exception 'PROVA fks=[%] service_role=[%] linhas_antes=[%] quem=[%] sem_email=[%] sem_login=[%] exclusao=[%] linhas_depois=[%] quem_depois=[%] update=[%] delete=[%]',
    r_fks, r_sr, r_antes, r_quem, r_sem_email, r_sem_login, r_exclusao, r_depois, r_quem_depois, r_update, r_delete;
end $$;
