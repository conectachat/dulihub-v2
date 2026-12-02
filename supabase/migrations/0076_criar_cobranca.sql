-- 0076 — criar_cobranca: a cobrança e as parcelas numa chamada, tudo-ou-nada
--
-- Parcelas editáveis (spec de 27/nov, critérios 1, 3, 8, 9, 14, 16). Até
-- aqui o aparelho subia a cobrança e cada parcela em `insert`s separados pelo
-- PostgREST: uma recusa no meio deixava cobrança sem parcela (I20), e a
-- cobrança nascia com a organização de quem clicou, não a do cliente — no
-- cliente de parceiro, a chave composta recusava (I24).
--
-- Agora uma função recebe a cobrança e a lista inteira de parcelas e grava
-- tudo na mesma transação. **A organização vem da pessoa**; a que o aparelho
-- manda (D3, só para a sobreposição mostrar a linha) é ignorada. `security
-- invoker`: a RLS de quem chama decide se ele enxerga a pessoa e se grava.
--
-- Confere antes de gravar: valores como **número no jsonb** (como a 0064),
-- maiores que zero, com no máximo dois decimais — sem essa conferência,
-- 333,335 + 333,335 + 333,33 somaria 1.000,00 e ficaria 1.000,01 na coluna
-- arredondada —, forma entre as cinco, de 1 a 36 parcelas, soma igual ao
-- total. Numera pela ordem dos vencimentos; empate fica na ordem da lista.
--
-- **Idempotente pelo id**: se a cobrança já existe e quem chama a enxerga,
-- devolve sucesso sem gravar nada, mesmo que o escritório já a tenha
-- renomeado ou dado baixa. É o critério da fila (chave repetida conta como
-- gravado): a fila reenvia depois de uma queda no meio da resposta, e recusar
-- envenenaria os itens que dependem da criação.
--
-- A porta lateral (o `insert` direto) continua aberta: o app de hoje grava
-- por ela. Fecha numa entrega seguinte.

create function public.criar_cobranca(p_cobranca jsonb, p_parcelas jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_formato constant text := 'A cobrança veio num formato inválido.';
  v_id      uuid := (p_cobranca ->> 'id')::uuid;
  v_org     uuid;
  v_parcela jsonb;
  v_valor   numeric;
  v_soma    numeric := 0;
begin
  if exists (select 1 from public.receivables r where r.id = v_id) then
    return v_id;
  end if;

  if jsonb_typeof(p_cobranca) is distinct from 'object'
     or jsonb_typeof(p_cobranca -> 'amount') is distinct from 'number'
     or coalesce(jsonb_typeof(p_cobranca -> 'list_amount'), 'null') not in ('number', 'null')
     or jsonb_typeof(p_parcelas) is distinct from 'array' then
    raise exception '%', c_formato using errcode = 'P0001';
  end if;

  if jsonb_array_length(p_parcelas) = 0 then
    raise exception 'A cobrança precisa de ao menos uma parcela.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_parcelas) > 36 then
    raise exception 'No máximo 36 parcelas.' using errcode = 'P0001';
  end if;

  for v_parcela in select value from jsonb_array_elements(p_parcelas) loop
    if jsonb_typeof(v_parcela) is distinct from 'object'
       or jsonb_typeof(v_parcela -> 'amount') is distinct from 'number'
       or jsonb_typeof(v_parcela -> 'due_on') is distinct from 'string'
       or (v_parcela ->> 'method') is null
       or (v_parcela ->> 'method') not in ('pix', 'boleto', 'cartao', 'transferencia', 'cripto') then
      raise exception '%', c_formato using errcode = 'P0001';
    end if;
  end loop;

  select p.organization_id into v_org
  from public.people p
  where p.id = (p_cobranca ->> 'person_id')::uuid;
  if not found then
    raise exception 'Cliente não encontrado.' using errcode = 'P0001';
  end if;

  for v_parcela in select value from jsonb_array_elements(p_parcelas) loop
    v_valor := (v_parcela ->> 'amount')::numeric;
    if v_valor <= 0 then
      raise exception 'Informe um valor maior que zero.' using errcode = 'P0001';
    end if;
    if v_valor <> round(v_valor, 2) then
      raise exception 'Valor com mais de dois decimais.' using errcode = 'P0001';
    end if;
    v_soma := v_soma + v_valor;
  end loop;

  -- Parcelas com dois decimais somam com dois decimais: o total que bate com a
  -- soma já passou pela mesma regra.
  if v_soma <> (p_cobranca ->> 'amount')::numeric then
    raise exception 'A soma das parcelas precisa fechar com o total.' using errcode = 'P0001';
  end if;

  insert into public.receivables
    (id, organization_id, person_id, project_id, title, amount, list_amount, currency, created_by)
  values (
    v_id, v_org, (p_cobranca ->> 'person_id')::uuid, (p_cobranca ->> 'project_id')::uuid,
    p_cobranca ->> 'title', (p_cobranca ->> 'amount')::numeric, (p_cobranca ->> 'list_amount')::numeric,
    coalesce(p_cobranca ->> 'currency', 'BRL'), (select auth.uid())
  );

  insert into public.installments (id, organization_id, receivable_id, number, amount, due_on, method)
  select (e.value ->> 'id')::uuid, v_org, v_id,
         row_number() over (order by (e.value ->> 'due_on')::date, e.ordem),
         (e.value ->> 'amount')::numeric, (e.value ->> 'due_on')::date, e.value ->> 'method'
  from jsonb_array_elements(p_parcelas) with ordinality as e(value, ordem);

  return v_id;
end;
$$;

revoke execute on function public.criar_cobranca(jsonb, jsonb) from public, anon;
grant execute on function public.criar_cobranca(jsonb, jsonb) to authenticated;
