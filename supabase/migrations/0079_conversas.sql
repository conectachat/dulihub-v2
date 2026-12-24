-- 0079 — Conversas com o Claude dentro do processo
--
-- Uma aba Conversas no processo, só para quem a abriu. A tela grava a mensagem
-- aqui; um serviço na VPS (`runner/`) entra no banco como um usuário-robô,
-- pega as pendentes, roda o Claude e grava a resposta. A RLS é a única porta,
-- inclusive para o robô — ele entra com e-mail e senha e a chave publishable,
-- nunca com a chave mestra.
--
-- **O robô não tem organização.** Ele não é membro de nada, então não enxerga
-- `people`, `projects`, `installments` nem nada do negócio: toda policy de lá
-- passa por `current_user_organizations()`, que para ele é vazia. O que ele
-- alcança é só o que estas policies abrem pelo vínculo `claude_runner_grants`
-- (dono → robô): as conversas desse dono, e nada além.
--
-- **Os vínculos e o sinal de vida não têm `organization_id`.** São uma
-- relação entre pessoas (quem autorizou qual robô), como `profiles`, e não
-- dado de negócio de uma organização. É a exceção, e fica aqui registrada.
-- Não há policy de escrita em `claude_runner_grants`: o vínculo nasce por
-- migration (0080 para o teste) ou pelo painel, nunca pela tela.
--
-- **`client_folder` mora na conversa**, digitado por quem a cria, para o robô
-- nunca precisar ler `projects` ou `people` para achar a pasta do cliente no
-- disco. Como vira caminho no disco, o banco recusa o que não é um nome de
-- pasta só (D6): barra, contrabarra, caractere de controle, `.`, `..`, espaço
-- nas pontas, vazio e mais de 200 caracteres. O serviço confere de novo.
--
-- **Gatilho no lugar de grant por coluna** (D4, D18). Dono e robô têm, cada
-- um, policy de `update` na conversa, mas mudam coisas diferentes: o dono só
-- corrige a pasta; o robô só grava o id da sessão do Claude. Nas mensagens, o
-- robô mexe no andamento (status, erro) e, na resposta dele, no texto; a
-- pergunta do dono não se reescreve. Grant por coluna não distingue o dono do
-- robô (os dois são `authenticated`), então quem decide é
-- `private.guarda_do_robo`, escrita como **lista do que pode mudar**: ela
-- compara a linha inteira menos as colunas permitidas, e uma coluna nova
-- nasce travada sem ninguém lembrar de travá-la.
--
-- Mensagem nova atualiza `conversations.updated_at` por um gatilho `security
-- definer` (D5), porque o dono não pode mudar a conversa além da pasta. O
-- gatilho guarda deixa passar porque só `updated_at` muda — e ele roda com o
-- `auth.uid()` de quem inseriu, dono ou robô.
--
-- `criar_conversa` grava a conversa e a primeira mensagem na mesma
-- transação, `security invoker`: a RLS decide as duas. Sem ela, uma recusa na
-- segunda deixaria uma conversa vazia que ninguém consegue apagar (não há
-- `delete`). A organização vem do processo, que quem chama só lê pela RLS.

-- ---------------------------------------------------------------- tabelas

create table public.claude_runner_grants (
  owner_id       uuid not null references auth.users (id) on delete cascade,
  runner_user_id uuid not null references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (owner_id, runner_user_id),
  check (owner_id <> runner_user_id)
);

create index claude_runner_grants_runner_idx on public.claude_runner_grants (runner_user_id);

create table public.claude_runner_status (
  runner_user_id uuid primary key references auth.users (id) on delete cascade,
  last_seen_at   timestamptz not null,
  version        text
);

create table public.conversations (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  project_id        uuid not null,
  user_id           uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title             text not null check (length(btrim(title)) > 0),
  client_folder     text not null check (
    client_folder ~ '^[^/\\[:cntrl:]]+$'
    and client_folder not in ('.', '..')
    and client_folder = btrim(client_folder)
    and length(btrim(client_folder)) > 0
    and length(client_folder) <= 200
  ),
  claude_session_id text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create index conversations_project_idx on public.conversations (project_id, organization_id);
create index conversations_user_idx on public.conversations (user_id);

create table public.conversation_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  organization_id uuid not null,
  role            text not null check (role in ('user', 'assistant')),
  text            text not null default '',
  status          text not null check (status in ('pending', 'running', 'done', 'error')),
  error           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A pergunta precisa de texto; a resposta nasce vazia e vai crescendo.
  check (role = 'assistant' or length(btrim(text)) > 0),
  foreign key (conversation_id, organization_id)
    references public.conversations (id, organization_id) on delete cascade
);

create index conversation_messages_conversation_idx
  on public.conversation_messages (conversation_id, created_at);
create index conversation_messages_status_idx
  on public.conversation_messages (status, created_at);

alter table public.claude_runner_grants  enable row level security;
alter table public.claude_runner_status  enable row level security;
alter table public.conversations         enable row level security;
alter table public.conversation_messages enable row level security;

-- ---------------------------------------------------------------- funções

-- Quem chama é o robô autorizado por este dono?
create function private.robo_de(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.claude_runner_grants g
    where g.owner_id = p_owner
      and g.runner_user_id = (select auth.uid())
  )
$$;

-- Quem chama tem um robô? Sem robô, a conversa ficaria na fila para sempre.
create function private.tem_robo()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.claude_runner_grants g
    where g.owner_id = (select auth.uid())
  )
$$;

revoke execute on function private.robo_de(uuid) from public, anon;
revoke execute on function private.tem_robo() from public, anon;
grant execute on function private.robo_de(uuid) to authenticated;
grant execute on function private.tem_robo() to authenticated;

-- A lista do que cada um pode mudar. Tudo o que não está na lista fica igual.
create function private.guarda_do_robo()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_table_name = 'conversations' then
    if v_uid is not null and v_uid = old.user_id then
      if to_jsonb(new) - 'client_folder' - 'updated_at'
         <> to_jsonb(old) - 'client_folder' - 'updated_at' then
        raise exception 'Da conversa, só a pasta do cliente se altera.' using errcode = 'P0001';
      end if;
    elsif v_uid is not null and private.robo_de(old.user_id) then
      if to_jsonb(new) - 'claude_session_id' - 'updated_at'
         <> to_jsonb(old) - 'claude_session_id' - 'updated_at' then
        raise exception 'O robô só altera o andamento da conversa.' using errcode = 'P0001';
      end if;
    else
      -- Ninguém mais passa pela policy; sem `auth.uid()` (chave mestra,
      -- painel) também não: mexer na conversa por fora é desligar a guarda
      -- de propósito, não por descuido.
      raise exception 'O robô só altera o andamento da conversa.' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- conversation_messages: role, conversa e organização nunca mudam; da
  -- pergunta só o andamento, da resposta também o texto.
  if old.role = 'user' then
    if to_jsonb(new) - 'status' - 'error' - 'updated_at'
       <> to_jsonb(old) - 'status' - 'error' - 'updated_at' then
      raise exception 'Mensagem enviada não se altera.' using errcode = 'P0001';
    end if;
  else
    if to_jsonb(new) - 'text' - 'status' - 'error' - 'updated_at'
       <> to_jsonb(old) - 'text' - 'status' - 'error' - 'updated_at' then
      raise exception 'Mensagem enviada não se altera.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- Mensagem nova sobe a conversa na lista. Definer: o dono não tem como
-- mudar a conversa além da pasta, e a guarda acima deixa passar porque só o
-- `updated_at` muda.
create function private.tocar_conversa()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

revoke execute on function private.guarda_do_robo() from public, anon, authenticated;
revoke execute on function private.tocar_conversa() from public, anon, authenticated;

-- ---------------------------------------------------------------- gatilhos
-- O nome fixa a ordem: a guarda antes do carimbo.

create trigger a_guarda_da_conversa
  before update on public.conversations
  for each row execute function private.guarda_do_robo();
create trigger b_set_updated_at
  before update on public.conversations
  for each row execute function private.set_updated_at();

create trigger a_guarda_da_mensagem
  before update on public.conversation_messages
  for each row execute function private.guarda_do_robo();
create trigger b_set_updated_at
  before update on public.conversation_messages
  for each row execute function private.set_updated_at();
create trigger c_tocar_conversa
  after insert on public.conversation_messages
  for each row execute function private.tocar_conversa();

-- ---------------------------------------------------------------- policies
-- Nenhuma é `to anon`. Nenhuma de `delete`.

create policy claude_runner_grants_select on public.claude_runner_grants
  for select to authenticated
  using (owner_id = (select auth.uid()) or runner_user_id = (select auth.uid()));

create policy claude_runner_status_select on public.claude_runner_status
  for select to authenticated
  using (
    runner_user_id = (select auth.uid())
    or exists (
      select 1 from public.claude_runner_grants g
      where g.runner_user_id = claude_runner_status.runner_user_id
        and g.owner_id = (select auth.uid())
    )
  );

create policy claude_runner_status_insert on public.claude_runner_status
  for insert to authenticated
  with check (
    runner_user_id = (select auth.uid())
    and exists (
      select 1 from public.claude_runner_grants g
      where g.runner_user_id = (select auth.uid())
    )
  );

create policy claude_runner_status_update on public.claude_runner_status
  for update to authenticated
  using (runner_user_id = (select auth.uid()))
  with check (
    runner_user_id = (select auth.uid())
    and exists (
      select 1 from public.claude_runner_grants g
      where g.runner_user_id = (select auth.uid())
    )
  );

create policy conversations_select on public.conversations
  for select to authenticated
  using (user_id = (select auth.uid()) or private.robo_de(user_id));

create policy conversations_insert on public.conversations
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.tem_robo()
    and private.current_user_manages(organization_id)
  );

-- As colunas que cada um muda ficam com `a_guarda_da_conversa`.
create policy conversations_update on public.conversations
  for update to authenticated
  using (user_id = (select auth.uid()) or private.robo_de(user_id))
  with check (user_id = (select auth.uid()) or private.robo_de(user_id));

create policy conversation_messages_select on public.conversation_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_messages.conversation_id
        and (c.user_id = (select auth.uid()) or private.robo_de(c.user_id))
    )
  );

-- O dono pergunta; nunca responde.
create policy conversation_messages_insert_dono on public.conversation_messages
  for insert to authenticated
  with check (
    role = 'user'
    and status = 'pending'
    and error is null
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_messages.conversation_id
        and c.user_id = (select auth.uid())
    )
  );

-- O robô responde; nunca pergunta. Pelo grant, e não por "conversa visível",
-- que deixaria o dono gravar resposta.
create policy conversation_messages_insert_robo on public.conversation_messages
  for insert to authenticated
  with check (
    role = 'assistant'
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_messages.conversation_id
        and private.robo_de(c.user_id)
    )
  );

create policy conversation_messages_update on public.conversation_messages
  for update to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_messages.conversation_id
        and private.robo_de(c.user_id)
    )
  )
  with check (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_messages.conversation_id
        and private.robo_de(c.user_id)
    )
  );

-- ---------------------------------------------------------------- criar_conversa

create function public.criar_conversa(
  p_project_id    uuid,
  p_client_folder text,
  p_title         text,
  p_text          text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  uuid;
begin
  select p.organization_id into v_org
  from public.projects p
  where p.id = p_project_id;
  if not found then
    raise exception 'Processo não encontrado.' using errcode = 'P0002';
  end if;

  insert into public.conversations (organization_id, project_id, title, client_folder)
  values (v_org, p_project_id, p_title, p_client_folder)
  returning id into v_id;

  insert into public.conversation_messages (conversation_id, organization_id, role, text, status)
  values (v_id, v_org, 'user', p_text, 'pending');

  return v_id;
end;
$$;

revoke execute on function public.criar_conversa(uuid, text, text, text) from public, anon;
grant execute on function public.criar_conversa(uuid, text, text, text) to authenticated;
