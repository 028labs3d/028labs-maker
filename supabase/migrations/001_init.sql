-- 028Labs Maker — esquema inicial (Supabase Postgres).
-- Rode uma vez no SQL Editor do Supabase. Segurança: RLS em todas as tabelas, GRANTs explícitos
-- (exigidos em projetos criados após 30/05/2026), plano/admin/status nunca graváveis pelo usuário.

-- ============ CONFIGURAÇÃO GLOBAL DO BETA (1 linha) ============
create table public.app_config (
  id int primary key default 1 check (id = 1),
  invite_only boolean not null default true,     -- cadastro só com convite
  max_users int check (max_users is null or max_users >= 0) default 50
);
insert into public.app_config (id) values (1);

create table public.invites (
  code text primary key,
  uses_left int not null default 1 check (uses_left >= 0),
  grants_beta boolean not null default true,     -- beta tester ganha Pro grátis
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);

-- ============ PERFIS ============
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text check (char_length(display_name) <= 80),
  plan text not null default 'free' check (plan in ('free', 'pro')),
  plan_period text check (plan_period in ('monthly', 'annual')),   -- preparado para assinaturas
  plan_expires_at timestamptz,                                     -- null = sem expiração
  is_beta boolean not null default false,
  is_admin boolean not null default false,
  status text not null default 'active' check (status in ('active', 'suspended')),
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

-- ============ DADOS DO MAKER ============
create table public.user_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 32768),
  updated_at timestamptz not null default now()
);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 80),
  tipo text not null default '' check (char_length(tipo) <= 30),
  marca text not null default '' check (char_length(marca) <= 60),
  peso_rolo numeric not null check (peso_rolo > 0 and peso_rolo <= 100000),     -- g
  preco_rolo numeric not null check (preco_rolo >= 0 and preco_rolo <= 100000), -- R$
  created_at timestamptz not null default now()
);

create table public.printers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 80),
  potencia numeric not null check (potencia >= 0 and potencia <= 5000),                 -- W médios
  valor_aquisicao numeric not null check (valor_aquisicao >= 0 and valor_aquisicao <= 1000000),
  vida_util numeric not null check (vida_util > 0 and vida_util <= 1000000),           -- horas
  manutencao_mensal numeric not null check (manutencao_mensal >= 0 and manutencao_mensal <= 100000),
  horas_mes numeric not null check (horas_mes > 0 and horas_mes <= 744),
  created_at timestamptz not null default now()
);

create table public.calculations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 120),
  quantidade int not null check (quantidade between 1 and 100000),
  categoria text not null check (categoria in ('social', 'minima', 'ecommerce')),
  custo_total numeric not null check (custo_total >= 0 and custo_total < 1e9),
  preco numeric not null check (preco >= 0 and preco < 1e9),
  lucro numeric not null check (lucro > -1e9 and lucro < 1e9),
  input jsonb not null check (jsonb_typeof(input) = 'object' and pg_column_size(input) <= 32768),
  created_at timestamptz not null default now()
);
create index calculations_user_created on public.calculations (user_id, created_at desc);
create index materials_user on public.materials (user_id);
create index printers_user on public.printers (user_id);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('sugestao', 'problema', 'outro')),
  message text not null check (char_length(message) between 3 and 2000),
  page text check (char_length(page) <= 200),
  created_at timestamptz not null default now()
);
create index feedback_user_created on public.feedback (user_id, created_at desc);

-- ============ FUNÇÕES AUXILIARES (rodam com privilégio do dono, sempre filtrando por auth.uid()) ============
create function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active');
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and is_admin);
$$;

create function public.is_pro(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = uid and plan = 'pro'
                 and (plan_expires_at is null or plan_expires_at > now()));
$$;

-- Limites do plano aplicados no banco (o frontend só mostra a mensagem).
create function public.enforce_plan_limits() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n int;
  lim int;
begin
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
create trigger calculations_limit before insert on public.calculations for each row execute function public.enforce_plan_limits();
create trigger materials_limit before insert on public.materials for each row execute function public.enforce_plan_limits();
create trigger printers_limit before insert on public.printers for each row execute function public.enforce_plan_limits();

-- Rate limit do feedback: 10 por 24h por usuário.
create function public.enforce_feedback_rate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from feedback where user_id = new.user_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'LIMITE_FEEDBACK' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger feedback_rate before insert on public.feedback for each row execute function public.enforce_feedback_rate();

-- user_id é imutável (evita "doar" registros a outro usuário).
create function public.keep_user_id() returns trigger language plpgsql as $$
begin new.user_id := old.user_id; return new; end $$;
create trigger materials_keep_owner before update on public.materials for each row execute function public.keep_user_id();
create trigger printers_keep_owner before update on public.printers for each row execute function public.keep_user_id();
create trigger calculations_keep_owner before update on public.calculations for each row execute function public.keep_user_id();

-- ============ CADASTRO CONTROLADO (convite + limite de usuários) ============
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cfg app_config;
  inv invites;
  total int;
begin
  select * into cfg from app_config where id = 1 for update;  -- serializa cadastros simultâneos
  select count(*) into total from profiles;
  if cfg.max_users is not null and total >= cfg.max_users then
    raise exception 'BETA_LOTADO';
  end if;
  update invites set uses_left = uses_left - 1
   where code = upper(trim(coalesce(new.raw_user_meta_data ->> 'invite_code', ''))) and uses_left > 0
  returning * into inv;
  if cfg.invite_only and inv.code is null then
    raise exception 'CONVITE_INVALIDO';
  end if;
  insert into profiles (id, email, is_beta, plan)
  values (new.id, new.email, coalesce(inv.grants_beta, false),
          case when coalesce(inv.grants_beta, false) then 'pro' else 'free' end);
  insert into user_settings (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Checagem pública do convite (só responde sim/não; códigos têm 48 bits aleatórios).
create function public.check_invite(code text) returns text
language plpgsql stable security definer set search_path = public as $$
declare cfg app_config;
begin
  select * into cfg from app_config where id = 1;
  if cfg.max_users is not null and (select count(*) from profiles) >= cfg.max_users then return 'lotado'; end if;
  if not cfg.invite_only then return 'ok'; end if;
  if exists (select 1 from invites i where i.code = upper(trim(check_invite.code)) and i.uses_left > 0) then return 'ok'; end if;
  return 'invalido';
end $$;

-- Exclusão da própria conta (LGPD). Apaga tudo em cascata.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'NAO_AUTENTICADO'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ============ ADMINISTRAÇÃO (autorização verificada no banco) ============
create function public.assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'NAO_AUTORIZADO' using errcode = '42501'; end if;
end $$;

create function public.admin_stats() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return json_build_object(
    'usuarios', (select count(*) from profiles),
    'beta', (select count(*) from profiles where is_beta),
    'pro', (select count(*) from profiles where is_pro(id)),
    'suspensos', (select count(*) from profiles where status = 'suspended'),
    'feedbacks', (select count(*) from feedback),
    'calculos', (select count(*) from calculations),
    'config', (select row_to_json(c) from app_config c));
end $$;

create function public.admin_list_users()
returns table (id uuid, email text, plan text, plan_expires_at timestamptz, is_beta boolean,
               is_admin boolean, status text, created_at timestamptz, calculos bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return query
    select p.id, p.email, p.plan, p.plan_expires_at, p.is_beta, p.is_admin, p.status, p.created_at,
           (select count(*) from calculations c where c.user_id = p.id)
      from profiles p order by p.created_at desc;
end $$;

create function public.admin_update_user(target uuid, new_plan text, new_is_beta boolean,
                                         new_status text, new_expires_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  if target = auth.uid() and new_status <> 'active' then raise exception 'NAO_PODE_SUSPENDER_A_SI_MESMO'; end if;
  update profiles set plan = new_plan, is_beta = new_is_beta, status = new_status, plan_expires_at = new_expires_at
   where id = target;
  if not found then raise exception 'USUARIO_NAO_ENCONTRADO'; end if;
end $$;

create function public.admin_list_feedback()
returns table (id uuid, email text, kind text, message text, page text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return query select f.id, p.email, f.kind, f.message, f.page, f.created_at
                 from feedback f join profiles p on p.id = f.user_id order by f.created_at desc limit 500;
end $$;

create function public.admin_create_invite(uses int default 1, beta boolean default true, note text default null)
returns text language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  perform assert_admin();
  if uses < 1 or uses > 1000 then raise exception 'USOS_INVALIDOS'; end if;
  insert into invites (code, uses_left, grants_beta, note) values (c, uses, beta, note);
  return c;
end $$;

create function public.admin_list_invites() returns setof public.invites
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return query select * from invites order by created_at desc;
end $$;

create function public.admin_set_config(new_invite_only boolean, new_max_users int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_admin();
  update app_config set invite_only = new_invite_only, max_users = new_max_users where id = 1;
end $$;

-- ============ RLS ============
alter table public.app_config enable row level security;
alter table public.invites enable row level security;
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.materials enable row level security;
alter table public.printers enable row level security;
alter table public.calculations enable row level security;
alter table public.feedback enable row level security;
-- app_config e invites: sem políticas = ninguém acessa pela API (só via funções acima).

create policy profiles_own_read on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_own_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy settings_own on public.user_settings for all to authenticated
  using (user_id = auth.uid() and public.is_active()) with check (user_id = auth.uid() and public.is_active());
create policy materials_own on public.materials for all to authenticated
  using (user_id = auth.uid() and public.is_active()) with check (user_id = auth.uid() and public.is_active());
create policy printers_own on public.printers for all to authenticated
  using (user_id = auth.uid() and public.is_active()) with check (user_id = auth.uid() and public.is_active());
create policy calculations_own on public.calculations for all to authenticated
  using (user_id = auth.uid() and public.is_active()) with check (user_id = auth.uid() and public.is_active());
create policy feedback_own_read on public.feedback for select to authenticated using (user_id = auth.uid());
create policy feedback_own_insert on public.feedback for insert to authenticated
  with check (user_id = auth.uid() and public.is_active());

-- ============ GRANTS EXPLÍCITOS ============
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, onboarded) on public.profiles to authenticated;  -- plan/admin/status: nunca
grant select, update on public.user_settings to authenticated;
grant select, insert, update, delete on public.materials, public.printers, public.calculations to authenticated;
grant select, insert on public.feedback to authenticated;

grant execute on function public.is_active(), public.is_admin(), public.is_pro(uuid),
  public.delete_my_account(), public.admin_stats(), public.admin_list_users(),
  public.admin_update_user(uuid, text, boolean, text, timestamptz), public.admin_list_feedback(),
  public.admin_create_invite(int, boolean, text), public.admin_list_invites(),
  public.admin_set_config(boolean, int) to authenticated;
grant execute on function public.check_invite(text) to anon, authenticated;

-- Para virar admin (rode no SQL Editor, depois de se cadastrar):
--   update public.profiles set is_admin = true, plan = 'pro' where email = 'seu@email';
-- Primeiro convite (sem admin ainda):
--   insert into public.invites (code, uses_left, grants_beta, note) values ('PRIMEIRO-ACESSO', 1, true, 'dono');
