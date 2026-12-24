-- 0082 — compactar a página sem perder o que não se viu
--
-- `compactar_pagina` (0024/0025) é a única operação que apaga texto das
-- Observações, e apagava demais em dois casos:
--
-- - **Duas pessoas compactando juntas.** A segunda gravava o snapshot dela
--   por cima do da primeira, que já tinha levado embora os pedaços: o que só
--   a primeira tinha lido sumia. Agora o snapshot tem versão, e quem chega
--   com a versão velha não grava nem apaga nada.
-- - **Pedaço de id menor que aparece depois.** O id sai na hora do insert e a
--   linha só aparece no commit; "apague até o id N" levava junto pedaço que
--   ninguém tinha lido. Agora se apaga por lista: só o que está no snapshot.
--
-- A versão também avisa quem ficou offline: se ela mudou, os pedaços que
-- faltam podem estar dentro do snapshot, e é preciso relê-lo.
--
-- **Abrir não é editar.** Compactar acontece ao abrir a página, e carimbava
-- data e autor de quem só foi ler. A função deixa de tocar em `content` e
-- `updated_by`, e o gatilho da data não dispara quando a versão muda.
--
-- A assinatura antiga sai: é ela que perde texto. Aba com o app de antes
-- recebe erro de função inexistente, que já ignora (a página fica como está).
--
-- Testes: `tests/rls/paginas.test.ts`.

alter table public.project_pages
  add column snapshot_version bigint not null default 0;

comment on column public.project_pages.snapshot_version is
  'Sobe a cada compactação. Quem compacta com a versão velha não grava nem apaga.';

drop trigger project_pages_set_updated_at on public.project_pages;
create trigger project_pages_set_updated_at
  before update on public.project_pages
  for each row
  when (new.snapshot_version = old.snapshot_version)
  execute function private.set_updated_at();

drop function public.compactar_pagina(uuid, bytea, bigint, jsonb);

create function public.compactar_pagina(
  p_page     uuid,
  p_snapshot bytea,
  p_ids      bigint[],
  p_versao   bigint
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  nova bigint;
begin
  -- Zero linhas: outra pessoa compactou antes, a página não existe ou não é
  -- sua (a RLS a esconde). Nos três casos, nada a fazer.
  update public.project_pages
  set snapshot         = p_snapshot,
      snapshot_version = snapshot_version + 1
  where id = p_page and snapshot_version = p_versao
  returning snapshot_version into nova;

  if nova is null then
    return null;
  end if;

  perform set_config('app.compactando', 'on', true);

  delete from public.project_page_updates
  where page_id = p_page and id = any (p_ids);

  perform set_config('app.compactando', 'off', true);
  return nova;
end;
$$;

revoke execute on function public.compactar_pagina(uuid, bytea, bigint[], bigint) from public, anon;
grant execute on function public.compactar_pagina(uuid, bytea, bigint[], bigint) to authenticated;

-- A página não se apaga pela API: levaria o texto inteiro sem deixar rastro.
-- Sai só com o processo, pela cascata, que não passa pela RLS.
drop policy project_pages_all on public.project_pages;

create policy project_pages_select on public.project_pages
  for select to authenticated
  using (organization_id in (select private.current_user_organizations()));

create policy project_pages_insert on public.project_pages
  for insert to authenticated
  with check (organization_id in (select private.current_user_organizations()));

create policy project_pages_update on public.project_pages
  for update to authenticated
  using (organization_id in (select private.current_user_organizations()))
  with check (organization_id in (select private.current_user_organizations()));

-- Ninguém escreve em nome de outro.
drop policy project_page_updates_insert on public.project_page_updates;

create policy project_page_updates_insert on public.project_page_updates
  for insert to authenticated
  with check (
    organization_id in (select private.current_user_organizations())
    and created_by = (select auth.uid())
  );
