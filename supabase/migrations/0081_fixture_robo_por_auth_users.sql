-- 0081 — Fixture do robô de teste, ligada pelo e-mail de `auth.users`
--
-- A 0080 procurou as duas contas em `profiles.email` e não criou nada: no
-- banco de produção, o `profiles` da `teste-robo` guardou o e-mail com que a
-- conta nasceu (`robo@…`), e o login mudou depois para `teste-robo@…` sem o
-- perfil acompanhar. O vínculo aponta para `auth.users`, então é lá que o
-- e-mail se confere — é o mesmo com que a suíte faz login.
--
-- A 0080 fica como está: num banco novo ela acerta, e esta, rodando depois,
-- não duplica nada. O perfil desatualizado não se corrige aqui; é dado da
-- conta, não da fixture.

insert into public.claude_runner_grants (owner_id, runner_user_id)
select dono.id, robo.id
from auth.users dono, auth.users robo
where dono.email = 'teste-parceiro@duliconsulting.com'
  and robo.email = 'teste-robo@duliconsulting.com'
on conflict do nothing;
