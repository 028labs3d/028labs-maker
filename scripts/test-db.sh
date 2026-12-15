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
$RUN $P -d t -f supabase/migrations/001_init.sql >/dev/null
$RUN $P -d t -t -A -f tests/db/rls_test.sql | grep -E "^(ok|TODOS)"
