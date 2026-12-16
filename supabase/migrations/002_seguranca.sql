-- 028Labs Maker — ajustes da auditoria de segurança (rode uma vez no SQL Editor, depois do 001).
-- Pode rodar de novo sem problema: só substitui funções e revoga uma permissão.

-- 1) Limites do plano sem corrida: duas gravações simultâneas do mesmo usuário contavam o mesmo total
--    e passavam juntas (ex.: 12 orçamentos no Free). A trava por usuário+tabela serializa a contagem
--    até o fim da transação.
create or replace function public.enforce_plan_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n int;
  lim int;
begin
  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || new.user_id::text));
  execute format('select count(*) from %I where user_id = $1', tg_table_name) into n using new.user_id;
  lim := case
    when public.is_pro(new.user_id) then case tg_table_name when 'calculations' then 5000 else 500 end -- teto anti-abuso
    else case tg_table_name when 'calculations' then 10 when 'materials' then 3 else 1 end
  end;
  if n >= lim then
    raise exception 'LIMITE_PLANO:%:%', tg_table_name, lim using errcode = 'P0001';
  end if;
  return new;
end $$;

-- 2) Mesma corrida no limite de feedback (10 por 24h).
create or replace function public.enforce_feedback_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('feedback:' || new.user_id::text));
  if (select count(*) from feedback where user_id = new.user_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'LIMITE_FEEDBACK' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- create or replace mantém as permissões antigas; as funções de gatilho não são chamadas pela API.
revoke all on function public.enforce_plan_limits(), public.enforce_feedback_rate() from public, anon, authenticated;

-- 3) is_pro(uuid) respondia sobre QUALQUER usuário a quem estivesse logado. O site não a chama;
--    ela só é usada dentro do banco (gatilhos e admin_stats, que rodam como dono).
revoke execute on function public.is_pro(uuid) from authenticated;
