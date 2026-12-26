#!/usr/bin/env bash
# Sobe um Postgres temporário, aplica stub do Supabase + migração e roda os testes de RLS.
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
DIR=$(mktemp -d); PORT=${PGPORT_TEST:-$((50000 + RANDOM % 10000))}
trap '"$PGBIN/pg_ctl" -D "$DIR" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
RUN=""; [ "$(id -u)" = 0 ] && { chown -R postgres "$DIR"; RUN="runuser -u postgres --"; }
$RUN "$PGBIN/initdb" -D "$DIR" -U postgres >/dev/null
$RUN "$PGBIN/pg_ctl" -D "$DIR" -o "-p $PORT -k $DIR" -l "$DIR/log" start -w >/dev/null || { cat "$DIR/log"; exit 1; }
P="psql -h $DIR -p $PORT -U postgres -X -q -v ON_ERROR_STOP=1"
$RUN $P -c 'create database t' >/dev/null
$RUN $P -d t -f tests/db/stub_auth.sql >/dev/null
for f in supabase/migrations/*.sql; do $RUN $P -d t -f "$f" >/dev/null; done
$RUN $P -d t -f supabase/migrations/003_login_google.sql >/dev/null 2>&1 && echo "ok 0 migração 003 roda duas vezes (idempotente)"
$RUN $P -d t -t -A -f tests/db/rls_test.sql | grep -E "^(ok|TODOS)"

# Corrida nos limites do plano: 2 gravações simultâneas de um usuário Free com 2 de 3 materiais -> só 1 pode passar.
U=33333333-3333-3333-3333-333333333333
$RUN $P -d t >/dev/null <<SQL
insert into invites (code, uses_left, grants_beta) values ('CORRIDA', 1, false);
set role supabase_auth_admin;
insert into auth.users (id, email, raw_user_meta_data) values ('$U', 'corrida@teste.dev', '{"invite_code":"CORRIDA"}');
reset role;
insert into materials (user_id, nome, peso_rolo, preco_rolo) values ('$U', 'm1', 1000, 1), ('$U', 'm2', 1000, 1);
SQL
GRAVA="select set_config('request.jwt.claim.sub', '$U', false); set role authenticated; begin;
insert into materials (nome, peso_rolo, preco_rolo) values ('simultaneo', 1000, 1); select pg_sleep(1); commit;"
( echo "$GRAVA" | $RUN $P -d t >/dev/null 2>&1 & echo "$GRAVA" | $RUN $P -d t >/dev/null 2>&1 & wait ) || true
N=$($RUN $P -d t -t -A -c "select count(*) from materials where user_id = '$U'")
[ "$N" = 3 ] && echo "ok 12 limite do plano resiste a gravações simultâneas" || { echo "FALHOU corrida: $N materiais (limite 3)"; exit 1; }
OUT=$($RUN $P -d t -t -A -c "select set_config('request.jwt.claim.sub', '$U', false); set role authenticated; select public.is_pro('$U')" 2>&1 || true)
echo "$OUT" | grep -q "permission denied" && echo "ok 13 is_pro não responde sobre outros usuários" || { echo "FALHOU is_pro exposta: $OUT"; exit 1; }
