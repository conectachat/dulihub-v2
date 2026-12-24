-- 0080 — Fixture: o robô de teste das conversas
--
-- A `teste-robo@duliconsulting.com` faz na suíte de RLS o papel do serviço
-- das conversas (0079): sem organização nenhuma, como o robô de produção, e
-- autorizada só pela `teste-parceiro`. É ela quem prova que o robô enxerga as
-- conversas do dono que o autorizou e mais nada — nem `people`, nem
-- `projects`, nem `installments`.
--
-- Dado de teste, não de negócio. Ligada por e-mail e idempotente, como a
-- 0015: rodar antes de a conta existir só não cria o vínculo, sem erro; rodar
-- de novo depois completa.

insert into public.claude_runner_grants (owner_id, runner_user_id)
select dono.id, robo.id
from public.profiles dono, public.profiles robo
where dono.email = 'teste-parceiro@duliconsulting.com'
  and robo.email = 'teste-robo@duliconsulting.com'
on conflict do nothing;
