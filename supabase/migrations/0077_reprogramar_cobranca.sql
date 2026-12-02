-- 0077 — reprogramar_cobranca: o plano inteiro de parcelas numa chamada
--
-- Parcelas editáveis (spec de 27/nov, critérios 4, 5, 6, 8, 11, 13, 14, 17, e
-- "Concorrência"). O Renato deu baixa em 15.500 Pix e não tinha como corrigir
-- para 16.000 Pix + 15.000 Cartão. Agora "Editar parcelas" manda **o plano
-- completo desejado** e esta função grava tudo na mesma transação: id que já
-- existe é atualizado, id novo é criado, parcela da cobrança fora da lista sai.
-- O total muda só se `p_amount` mudar (gesto explícito na tela).
--
-- Trava a cobrança **e as parcelas dela** antes de conferir: a baixa é um
-- `update` direto na parcela, que não passa pela cobrança; travando só o
-- cabeçalho, uma baixa no meio passaria despercebida e a função removeria
-- uma parcela que acabou de ser paga.
--
-- Confere como a `criar_cobranca` (0076), com as mesmas frases: números no
-- jsonb, no máximo dois decimais, maiores que zero, de 1 a 36, forma entre as
-- cinco, soma igual a `p_amount`. E mais: ids repetidos ou de **outra**
-- cobrança são recusados (formato inválido); parcela paga não sai e não muda
-- de vencimento (valor e forma, sim — `paid_on` e `paid_rate` a função nunca
-- toca); parcela com anexo que sai cai na recusa da 0048 como ela vem; total
-- acima do valor de tabela cai no `check` da 0033.
--
-- Renumera pela ordem dos vencimentos (empate: a ordem da lista) com o
-- `unique (receivable_id, number)` adiado (0074): cada parcela é atualizada
-- **uma vez**, já com o número final, e o registro de alterações não mostra
-- número intermediário.
--
-- Grava **uma** atividade `parcelas_alteradas` no histórico do cliente, com a
-- hora da edição no aparelho (`p_ocorrido_em`), e só se algo mudou: o mesmo
-- plano reenviado pela fila não grava a segunda. Renumeração sozinha (sem
-- valor, forma, vencimento, inclusão ou remoção) não conta como mudança.
--
-- `security invoker`: a RLS de quem chama decide; outra organização não
-- enxerga a cobrança e recebe "Cobrança não encontrada.". A organização que o
-- aparelho manda em cada parcela (D3) é ignorada: a nova nasce com a da
-- cobrança.

create function public.reprogramar_cobranca(
  p_id uuid,
  p_amount numeric,
  p_parcelas jsonb,
  p_ocorrido_em timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_formato  constant text := 'A cobrança veio num formato inválido.';
  c_metodos  constant text[] := array['pix', 'boleto', 'cartao', 'transferencia', 'cripto'];
  c_rotulos  constant text[] := array['Pix', 'Boleto', 'Cartão', 'Transferência', 'Cripto'];
  -- 15500 → "15,500.00" → (troca , e .) "15.500,00".
  c_mascara  constant text := 'FM999,999,999,990.00';
  v_cobranca public.receivables;
  v_simbolo  text;
  v_parcela  jsonb;
  v_valor    numeric;
  v_soma     numeric := 0;
  v_numero   integer;
  v_p        record;
  v_de       text[];
  v_para     text[];
  v_mudancas text[] := '{}';
  v_saidas   text[];
begin
  select * into v_cobranca from public.receivables r where r.id = p_id for update;
  if not found then
    raise exception 'Cobrança não encontrada.' using errcode = 'P0001';
  end if;
  perform 1 from public.installments i where i.receivable_id = p_id for update;

  if jsonb_typeof(p_parcelas) is distinct from 'array' then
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
       or jsonb_typeof(v_parcela -> 'id') is distinct from 'string'
       or jsonb_typeof(v_parcela -> 'amount') is distinct from 'number'
       or jsonb_typeof(v_parcela -> 'due_on') is distinct from 'string'
       or (v_parcela ->> 'method') is null
       or (v_parcela ->> 'method') <> all (c_metodos) then
      raise exception '%', c_formato using errcode = 'P0001';
    end if;
  end loop;

  -- Id repetido, ou de parcela de outra cobrança: não é um plano desta.
  if (select count(distinct e ->> 'id') from jsonb_array_elements(p_parcelas) e) <> jsonb_array_length(p_parcelas)
     or exists (
       select 1
       from jsonb_array_elements(p_parcelas) e
       join public.installments i on i.id = (e ->> 'id')::uuid
       where i.receivable_id <> p_id
     ) then
    raise exception '%', c_formato using errcode = 'P0001';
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

  if v_soma is distinct from p_amount then
    raise exception 'A soma das parcelas precisa fechar com o total.' using errcode = 'P0001';
  end if;

  select i.number into v_numero
  from public.installments i
  where i.receivable_id = p_id
    and i.paid_on is not null
    and not exists (select 1 from jsonb_array_elements(p_parcelas) e where (e ->> 'id')::uuid = i.id)
  order by i.number
  limit 1;
  if found then
    raise exception 'A parcela % já foi paga — desfaça a baixa antes de removê-la.', v_numero using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_parcelas) e
    join public.installments i on i.id = (e ->> 'id')::uuid
    where i.paid_on is not null and i.due_on <> (e ->> 'due_on')::date
  ) then
    raise exception 'Parcela paga não muda de vencimento.' using errcode = 'P0001';
  end if;

  -- ------------------------------------------------------------ gravação

  v_simbolo := case v_cobranca.currency when 'USD' then 'US$ ' else 'R$ ' end;

  if p_amount <> v_cobranca.amount then
    v_mudancas := v_mudancas || format('total de %s para %s',
      v_simbolo || translate(to_char(v_cobranca.amount, c_mascara), ',.', '.,'),
      v_simbolo || translate(to_char(p_amount, c_mascara), ',.', '.,'));
  end if;

  set constraints public.installments_receivable_id_number_key deferred;

  -- A recusa da 0048 (anexo) cai aqui e desfaz tudo.
  with saiu as (
    delete from public.installments i
    where i.receivable_id = p_id
      and not exists (select 1 from jsonb_array_elements(p_parcelas) e where (e ->> 'id')::uuid = i.id)
    returning i.number
  )
  select coalesce(array_agg(format('parcela %s removida', s.number) order by s.number), '{}')
    into v_saidas
  from saiu s;

  for v_p in
    select n.*, i.id is not null as existe,
           i.number as numero_antes, i.amount as valor_antes, i.due_on as vencimento_antes, i.method as forma_antes
    from (
      select (e.value ->> 'id')::uuid as id,
             (e.value ->> 'amount')::numeric as amount,
             (e.value ->> 'due_on')::date as due_on,
             e.value ->> 'method' as method,
             (row_number() over (order by (e.value ->> 'due_on')::date, e.ordem))::integer as number
      from jsonb_array_elements(p_parcelas) with ordinality as e(value, ordem)
    ) n
    left join public.installments i on i.id = n.id
    order by n.number
  loop
    if not v_p.existe then
      insert into public.installments (id, organization_id, receivable_id, number, amount, due_on, method)
      values (v_p.id, v_cobranca.organization_id, p_id, v_p.number, v_p.amount, v_p.due_on, v_p.method);
      v_mudancas := v_mudancas || format('parcela %s incluída: %s %s em %s', v_p.number,
        v_simbolo || translate(to_char(v_p.amount, c_mascara), ',.', '.,'),
        c_rotulos[array_position(c_metodos, v_p.method)],
        to_char(v_p.due_on, 'DD/MM/YYYY'));
      continue;
    end if;

    if (v_p.number, v_p.amount, v_p.due_on, v_p.method)
       is distinct from (v_p.numero_antes, v_p.valor_antes, v_p.vencimento_antes, v_p.forma_antes) then
      update public.installments
      set number = v_p.number, amount = v_p.amount, due_on = v_p.due_on, method = v_p.method
      where id = v_p.id;
    end if;

    v_de := '{}';
    v_para := '{}';
    if v_p.amount <> v_p.valor_antes then
      v_de := v_de || (v_simbolo || translate(to_char(v_p.valor_antes, c_mascara), ',.', '.,'));
      v_para := v_para || (v_simbolo || translate(to_char(v_p.amount, c_mascara), ',.', '.,'));
    end if;
    if v_p.method <> v_p.forma_antes then
      v_de := v_de || c_rotulos[array_position(c_metodos, v_p.forma_antes)];
      v_para := v_para || c_rotulos[array_position(c_metodos, v_p.method)];
    end if;
    if v_p.due_on <> v_p.vencimento_antes then
      v_de := v_de || (case when cardinality(v_de) > 0 then 'em ' else '' end || to_char(v_p.vencimento_antes, 'DD/MM/YYYY'));
      v_para := v_para || (case when cardinality(v_para) > 0 then 'em ' else '' end || to_char(v_p.due_on, 'DD/MM/YYYY'));
    end if;
    if cardinality(v_de) > 0 then
      v_mudancas := v_mudancas || format('parcela %s de %s para %s', v_p.number,
        array_to_string(v_de, ' '), array_to_string(v_para, ' '));
    end if;
  end loop;

  set constraints public.installments_receivable_id_number_key immediate;

  if p_amount <> v_cobranca.amount then
    update public.receivables set amount = p_amount where id = p_id;
  end if;

  v_mudancas := v_mudancas || v_saidas;
  if cardinality(v_mudancas) > 0 then
    insert into public.activities (organization_id, person_id, type, description, occurred_at, created_by)
    values (
      v_cobranca.organization_id, v_cobranca.person_id, 'parcelas_alteradas',
      format('Parcelas de %s alteradas: %s.', v_cobranca.title, array_to_string(v_mudancas, '; ')),
      p_ocorrido_em, (select auth.uid())
    );
  end if;
end;
$$;

revoke execute on function public.reprogramar_cobranca(uuid, numeric, jsonb, timestamptz) from public, anon;
grant execute on function public.reprogramar_cobranca(uuid, numeric, jsonb, timestamptz) to authenticated;
