-- 003 — Login com Google (beta fechado) e policies RLS explícitas por operação.
-- Idempotente: pode rodar mais de uma vez. Não apaga nem altera dados existentes.
-- Tabelas de dados já têm user_id NOT NULL (FK em profiles → auth.users, ON DELETE CASCADE), índices por
-- usuário e o gatilho que impede trocar o dono (001). Não há registro órfão possível: por isso não há backfill.

-- 1. Quem entra pelo Google sem convite fica "pendente": sem acesso a nada até resgatar um convite.
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check check (status in ('active', 'suspended', 'pending'));
alter table public.profiles add column if not exists convite_falhas int not null default 0;
alter table public.profiles add column if not exists convite_falha_em timestamptz;

-- 2. Cadastro: e-mail/senha continua exigindo convite; Google sem convite vira pendente.
--    O limite de usuários conta só quem tem acesso (pendente não ocupa vaga).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg app_config;
  inv invites;
  total int;
  social boolean := coalesce(new.raw_app_meta_data ->> 'provider', 'email') <> 'email';
begin
  select * into cfg from app_config where id = 1 for update;  -- serializa cadastros simultâneos
  update invites set uses_left = uses_left - 1
   where code = upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', ''))) and uses_left > 0
  returning * into inv;
  if cfg.invite_only and inv.code is null then
    if not social then raise exception 'CONVITE_INVALIDO'; end if;
    insert into profiles (id, email, status) values (new.id, coalesce(new.email, ''), 'pending');
    insert into user_settings (user_id) values (new.id);
    return new;
  end if;
  select count(*) into total from profiles where status <> 'pending';
  if cfg.max_users is not null and total >= cfg.max_users then
    raise exception 'BETA_LOTADO';
  end if;
  insert into profiles (id, email, is_beta, plan)
  values (new.id, coalesce(new.email, ''), coalesce(inv.grants_beta, false),
          case when coalesce(inv.grants_beta, false) then 'pro' else 'free' end);
  insert into user_settings (user_id) values (new.id);
  return new;
end $$;

-- 3. Provedor social só com e-mail verificado (impede tomar conta alheia com e-mail não confirmado).
--    A mensagem não leva o e-mail: o log do Auth registra só o código.
create or replace function public.exigir_email_verificado() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(new);  -- serve para auth.users e auth.identities sem citar campo que só um deles tem
        dados jsonb := case tg_table_name when 'identities' then r -> 'identity_data' else r -> 'raw_user_meta_data' end;
        prov text := coalesce(case tg_table_name when 'identities' then r ->> 'provider' else r -> 'raw_app_meta_data' ->> 'provider' end, 'email');
begin
  if prov <> 'email' and coalesce(dados ->> 'email_verified', 'false') <> 'true' then
    raise exception 'EMAIL_NAO_VERIFICADO';
  end if;
  return new;
end $$;
revoke all on function public.exigir_email_verificado() from public, anon, authenticated;
drop trigger if exists exigir_email_verificado on auth.users;
create trigger exigir_email_verificado before insert on auth.users
  for each row execute function public.exigir_email_verificado();
-- Vínculo de nova identidade a uma conta existente (mesmo e-mail): mesma regra.
do $$ begin
  if to_regclass('auth.identities') is not null then
    execute 'drop trigger if exists exigir_email_verificado on auth.identities';
    execute 'create trigger exigir_email_verificado before insert on auth.identities for each row execute function public.exigir_email_verificado()';
  end if;
exception when insufficient_privilege then
  raise notice 'Sem permissão para gatilho em auth.identities: o vínculo fica com a regra padrão do Supabase (só e-mail verificado).';
end $$;

-- 4. Resgatar convite depois de entrar pelo Google. Até 10 tentativas erradas por hora (anti força bruta).
create or replace function public.resgatar_convite(codigo text) returns text
language plpgsql security definer set search_path = public as $$
declare p profiles; cfg app_config; inv invites; total int;
begin
  select * into p from profiles where id = auth.uid() for update;
  if p.id is null then raise exception 'NAO_AUTENTICADO'; end if;
  if p.status <> 'pending' then return 'ok'; end if;
  if p.convite_falhas >= 10 and p.convite_falha_em > now() - interval '1 hour' then raise exception 'MUITAS_TENTATIVAS'; end if;
  select * into cfg from app_config where id = 1 for update;
  update invites set uses_left = uses_left - 1 where code = upper(trim(coalesce(codigo, ''))) and uses_left > 0 returning * into inv;
  if inv.code is null then
    update profiles set convite_falhas = case when convite_falha_em > now() - interval '1 hour' then convite_falhas + 1 else 1 end,
      convite_falha_em = now() where id = p.id;
    return 'invalido';  -- retorna (não lança) para a contagem de falhas ficar gravada
  end if;
  select count(*) into total from profiles where status <> 'pending';
  if cfg.max_users is not null and total >= cfg.max_users then raise exception 'BETA_LOTADO'; end if;
  update profiles set status = 'active', is_beta = inv.grants_beta, plan = case when inv.grants_beta then 'pro' else 'free' end,
    convite_falhas = 0, convite_falha_em = null where id = p.id;
  return 'ok';
end $$;
revoke all on function public.resgatar_convite(text) from public, anon;
grant execute on function public.resgatar_convite(text) to authenticated;

-- 5. Policies explícitas por operação, com (select auth.uid()) avaliado uma vez por consulta.
do $$ declare t text; begin
  foreach t in array array['materials', 'printers', 'calculations', 'user_settings'] loop
    execute format('drop policy if exists %I on public.%I', case t when 'user_settings' then 'settings_own' else t || '_own' end, t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id and (select public.is_active()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id and (select public.is_active()))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id and (select public.is_active())) with check ((select auth.uid()) = user_id and (select public.is_active()))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id and (select public.is_active()))', t || '_delete', t);
  end loop;
end $$;
-- user_settings: o app só lê e atualiza (a linha nasce no cadastro); insert/delete continuam sem grant.
