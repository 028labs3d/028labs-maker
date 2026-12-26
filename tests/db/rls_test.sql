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
-- 14. Google sem convite: entra como pendente e não vê nem grava nada
set role supabase_auth_admin;
insert into auth.users (id,email,raw_user_meta_data,raw_app_meta_data) values
  ('44444444-4444-4444-4444-444444444444','g@g','{"email_verified":true}','{"provider":"google"}');
reset role;
do $$ begin if (select status from profiles where email='g@g') <> 'pending' then raise exception 'google sem convite não ficou pendente'; end if; end $$;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.expect_error($$insert into materials (nome, peso_rolo, preco_rolo) values ('x', 1000, 1)$$, 'row-level security');
do $$ begin if (select count(*) from calculations) <> 0 or (select count(*) from user_settings) <> 0 then raise exception 'pendente enxerga dados'; end if; end $$;
select pg_temp.expect_error($$update profiles set status = 'active' where id = auth.uid()$$, 'permission denied');
reset role;
\echo ok 14 google sem convite fica pendente e bloqueado

-- 15. Resgate de convite: erro conta tentativa; 10 erros em 1h bloqueiam; convite certo libera
insert into invites (code, uses_left, grants_beta) values ('GOOGLE1', 1, true);
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin if resgatar_convite('ERRADO') <> 'invalido' then raise exception 'resgate errado aceito'; end if; end $$;
reset role;
update profiles set convite_falhas = 10, convite_falha_em = now() where email = 'g@g';
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.expect_error($$select resgatar_convite('GOOGLE1')$$, 'MUITAS_TENTATIVAS');
reset role;
update profiles set convite_falhas = 0 where email = 'g@g';
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin if resgatar_convite('google1') <> 'ok' then raise exception 'resgate certo recusado'; end if; end $$;
insert into materials (nome, peso_rolo, preco_rolo) values ('liberado', 1000, 1);
reset role;
do $$ begin
  if (select status||plan||is_beta::text from profiles where email='g@g') <> 'activeprotrue' then raise exception 'resgate não liberou como beta'; end if;
  if (select uses_left from invites where code='GOOGLE1') <> 0 then raise exception 'convite não consumido'; end if;
end $$;
set role anon;
select pg_temp.expect_error($$select resgatar_convite('GOOGLE1')$$, 'permission denied');
reset role;
\echo ok 15 resgate de convite com limite de tentativas

-- 16. E-mail não verificado no provedor social é recusado (cadastro e vínculo de identidade)
set role supabase_auth_admin;
select pg_temp.expect_error($$insert into auth.users (id,email,raw_user_meta_data,raw_app_meta_data) values ('55555555-5555-5555-5555-555555555555','n@n','{"email_verified":false}','{"provider":"google"}')$$, 'EMAIL_NAO_VERIFICADO');
select pg_temp.expect_error($$insert into auth.identities (user_id, provider, identity_data) values ('22222222-2222-2222-2222-222222222222','google','{}')$$, 'EMAIL_NAO_VERIFICADO');
insert into auth.identities (user_id, provider, identity_data) values ('22222222-2222-2222-2222-222222222222','google','{"email_verified":true}');
reset role;
\echo ok 16 provedor social exige e-mail verificado

-- 17. IDOR: um usuário não lê, altera nem apaga registro de outro, mesmo sabendo o id
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ declare alvo uuid; n int; begin
  reset role; select id into alvo from materials where user_id = '22222222-2222-2222-2222-222222222222' limit 1;
  if alvo is null then insert into materials (user_id, nome, peso_rolo, preco_rolo) values ('22222222-2222-2222-2222-222222222222','de b',1000,1) returning id into alvo; end if;
  perform pg_temp.as_user('44444444-4444-4444-4444-444444444444');
  if exists (select 1 from materials where id = alvo) then raise exception 'IDOR leitura'; end if;
  update materials set nome = 'roubado' where id = alvo; get diagnostics n = row_count; if n <> 0 then raise exception 'IDOR update'; end if;
  delete from materials where id = alvo; get diagnostics n = row_count; if n <> 0 then raise exception 'IDOR delete'; end if;
  reset role;
  if (select nome from materials where id = alvo) = 'roubado' then raise exception 'IDOR alterou'; end if;
end $$;
reset role;
\echo ok 17 IDOR bloqueado (leitura, alteração e exclusão)
\echo TODOS OS TESTES DE BANCO PASSARAM
