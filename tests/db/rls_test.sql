-- Testes de segurança do banco. Cada bloco falha (raise) se a regra não for respeitada.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- helpers de teste
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', uid::text, false); execute 'set role authenticated'; end $$;
create function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(needle in sqlerrm) = 0 and needle <> '*' then raise exception 'erro inesperado em [%]: %', sql, sqlerrm; end if;
    return;
  end;
  raise exception 'ESPERAVA ERRO (%) e passou: %', needle, sql;
end $$;

-- 1. Cadastro sem convite é bloqueado
select pg_temp.expect_error($$insert into auth.users (id,email) values ('00000000-0000-0000-0000-00000000000a','x@x')$$, 'CONVITE_INVALIDO');
\echo ok 1 cadastro sem convite bloqueado

-- 2. Cadastro com convite beta: cria perfil Pro beta e consome o convite
insert into invites (code, uses_left, grants_beta) values ('BETA1', 1, true), ('FREE1', 5, false);
set role supabase_auth_admin;  -- como o Supabase Auth faz de verdade
insert into auth.users (id,email,raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111','a@a','{"invite_code":"beta1"}'),
  ('22222222-2222-2222-2222-222222222222','b@b','{"invite_code":"FREE1"}');
reset role;
do $$ begin
  if (select plan||is_beta::text from profiles where email='a@a') <> 'protrue' then raise exception 'beta não virou pro'; end if;
  if (select plan||is_beta::text from profiles where email='b@b') <> 'freefalse' then raise exception 'free errado'; end if;
  if (select uses_left from invites where code='BETA1') <> 0 then raise exception 'convite não consumido'; end if;
end $$;
select pg_temp.expect_error($$insert into auth.users (email,raw_user_meta_data) values ('c@c','{"invite_code":"BETA1"}')$$, 'CONVITE_INVALIDO');
\echo ok 2 convite cria perfil correto, consumido e não reutilizável

-- 3. Limite de usuários
update app_config set max_users = 2;
select pg_temp.expect_error($$insert into auth.users (email,raw_user_meta_data) values ('d@d','{"invite_code":"FREE1"}')$$, 'BETA_LOTADO');
update app_config set max_users = 50;
\echo ok 3 limite de usuários

-- 4. Isolamento: B não vê nem altera dados de A
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into materials (nome, peso_rolo, preco_rolo) values ('PLA A', 1000, 100);
insert into calculations (nome, quantidade, categoria, custo_total, preco, lucro, input) values ('calc A', 1, 'social', 10, 20, 5, '{}');
reset role;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin
  if (select count(*) from materials) <> 0 or (select count(*) from calculations) <> 0 then raise exception 'B viu dados de A'; end if;
  if (select count(*) from profiles) <> 1 then raise exception 'B viu outros perfis'; end if;
  update materials set preco_rolo = 0; delete from calculations;
end $$;
select pg_temp.expect_error($$insert into materials (user_id, nome, peso_rolo, preco_rolo) values ('11111111-1111-1111-1111-111111111111','x',1,1)$$, 'row-level security');
reset role;
do $$ begin
  if (select preco_rolo from materials where nome='PLA A') <> 100 then raise exception 'B alterou material de A'; end if;
  if (select count(*) from calculations) <> 1 then raise exception 'B apagou cálculo de A'; end if;
end $$;
\echo ok 4 isolamento entre usuários

-- 5. Usuário não altera o próprio plano / admin / status
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$update profiles set plan='pro'$$, 'permission denied');
select pg_temp.expect_error($$update profiles set is_admin=true$$, 'permission denied');
select pg_temp.expect_error($$update profiles set status='active', is_beta=true$$, 'permission denied');
update profiles set display_name = 'Bia', onboarded = true;
select pg_temp.expect_error($$select * from invites$$, 'permission denied');
select pg_temp.expect_error($$update app_config set max_users = null$$, 'permission denied');
reset role;
\echo ok 5 plano/admin/status protegidos

-- 6. Limites do plano Free (10 cálculos, 3 materiais, 1 impressora); Pro sem esse limite
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into calculations (nome, quantidade, categoria, custo_total, preco, lucro, input)
  select 'c'||g, 1, 'social', 1, 2, 1, '{}' from generate_series(1,10) g;
select pg_temp.expect_error($$insert into calculations (nome, quantidade, categoria, custo_total, preco, lucro, input) values ('c11',1,'social',1,2,1,'{}')$$, 'LIMITE_PLANO');
insert into printers (nome, potencia, valor_aquisicao, vida_util, manutencao_mensal, horas_mes) values ('A1', 95, 3500, 8000, 50, 180);
select pg_temp.expect_error($$insert into printers (nome, potencia, valor_aquisicao, vida_util, manutencao_mensal, horas_mes) values ('P2', 95, 3500, 8000, 50, 180)$$, 'LIMITE_PLANO');
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into calculations (nome, quantidade, categoria, custo_total, preco, lucro, input)
  select 'p'||g, 1, 'social', 1, 2, 1, '{}' from generate_series(1,15) g;
reset role;
\echo ok 6 limites Free no banco, Pro passa

-- 7. Validação de entrada no servidor
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$insert into materials (nome, peso_rolo, preco_rolo) values ('', 1000, 10)$$, 'check constraint');
select pg_temp.expect_error($$insert into materials (nome, peso_rolo, preco_rolo) values ('x', -5, 10)$$, 'check constraint');
select pg_temp.expect_error($$insert into calculations (nome, quantidade, categoria, custo_total, preco, lucro, input) values ('x',1,'hack',1,1,1,'{}')$$, 'check constraint');
select pg_temp.expect_error($$insert into feedback (kind, message) values ('sugestao', repeat('a', 3000))$$, 'check constraint');
-- user_id não pode ser trocado num update
update materials set user_id = '22222222-2222-2222-2222-222222222222' where nome = 'PLA A';
reset role;
do $$ begin if (select user_id from materials where nome='PLA A') <> '11111111-1111-1111-1111-111111111111' then raise exception 'dono trocado'; end if; end $$;
\echo ok 7 validação no servidor e dono imutável

-- 8. Admin: funções negadas a não-admin; liberadas ao admin
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$select admin_list_users()$$, 'NAO_AUTORIZADO');
select pg_temp.expect_error($$select admin_update_user('22222222-2222-2222-2222-222222222222','pro',true,'active')$$, 'NAO_AUTORIZADO');
select pg_temp.expect_error($$select admin_create_invite()$$, 'NAO_AUTORIZADO');
select pg_temp.expect_error($$select admin_list_feedback()$$, 'NAO_AUTORIZADO');
reset role;
update profiles set is_admin = true where email = 'a@a';
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare c text; begin
  if (select count(*) from admin_list_users()) <> 2 then raise exception 'admin não lista'; end if;
  perform admin_update_user('22222222-2222-2222-2222-222222222222','pro',true,'active', null);
  c := admin_create_invite(3, true, 'teste');
  if length(c) <> 12 then raise exception 'código inválido'; end if;
  if (admin_stats()->>'usuarios')::int <> 2 then raise exception 'stats'; end if;
end $$;
select pg_temp.expect_error($$select admin_update_user('11111111-1111-1111-1111-111111111111','pro',false,'suspended')$$, 'NAO_PODE_SUSPENDER');
reset role;
do $$ begin if (select plan from profiles where email='b@b') <> 'pro' then raise exception 'admin não liberou pro'; end if; end $$;
\echo ok 8 admin protegido e funcional

-- 9. Pro expirado volta a ter limites; suspensão bloqueia dados
update profiles set plan_expires_at = now() - interval '1 day' where email = 'b@b';
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$insert into calculations (nome, quantidade, categoria, custo_total, preco, lucro, input) values ('x',1,'social',1,2,1,'{}')$$, 'LIMITE_PLANO');
reset role;
update profiles set status = 'suspended' where email = 'b@b';
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin
  if (select count(*) from calculations) <> 0 then raise exception 'suspenso ainda vê dados'; end if;
  if (select status from profiles) <> 'suspended' then raise exception 'suspenso não vê o próprio status'; end if;
end $$;
select pg_temp.expect_error($$insert into feedback (kind, message) values ('outro','oi oi')$$, 'row-level security');
reset role;
\echo ok 9 expiração e suspensão

-- 10. Anônimo: nada além de check_invite
set role anon;
select pg_temp.expect_error($$select * from profiles$$, 'permission denied');
select pg_temp.expect_error($$select * from calculations$$, 'permission denied');
select pg_temp.expect_error($$select admin_stats()$$, 'permission denied');
do $$ begin
  if check_invite('nao-existe') <> 'invalido' then raise exception 'check_invite'; end if;
end $$;
reset role;
\echo ok 10 anônimo bloqueado

-- 11. Rate limit de feedback e exclusão de conta
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into feedback (kind, message) select 'sugestao', 'mensagem '||g from generate_series(1,10) g;
select pg_temp.expect_error($$insert into feedback (kind, message) values ('sugestao','mais uma')$$, 'LIMITE_FEEDBACK');
select delete_my_account();
reset role;
do $$ begin
  if exists (select 1 from profiles where email='a@a') or exists (select 1 from calculations where user_id='11111111-1111-1111-1111-111111111111')
  then raise exception 'conta não apagada em cascata'; end if;
end $$;
\echo ok 11 rate limit e exclusão de conta
\echo TODOS OS TESTES DE BANCO PASSARAM
