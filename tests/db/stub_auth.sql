-- Stub mínimo do Supabase (só para testes locais): papéis, auth.users e auth.uid() iguais aos reais.
create role anon nologin;
create role authenticated nologin;
create schema auth;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{"provider":"email"}');
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id) on delete cascade, provider text not null, identity_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;
-- Papel que o Supabase Auth usa para gravar usuários (não é superusuário).
create role supabase_auth_admin nologin;
grant usage on schema auth to supabase_auth_admin;
grant insert, select, delete on auth.users to supabase_auth_admin;
grant insert, select on auth.identities to supabase_auth_admin;
