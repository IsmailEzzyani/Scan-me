#!/bin/sh
set -eu

DB_PW="${POSTGRES_PASSWORD:-postgres}"

psql -v ON_ERROR_STOP=1 --username supabase_admin --dbname "$POSTGRES_DB" <<SQL
do \$\$ begin
  execute format('alter role authenticator with login password %L', '${DB_PW}');
  execute format('alter role supabase_auth_admin with login createrole createdb password %L', '${DB_PW}');
end \$\$;
SQL

PGOPTIONS="-c search_path=public,extensions" psql -v ON_ERROR_STOP=1 --username supabase_admin --dbname "$POSTGRES_DB" \
  -f /opt/supabase-init/migrations/0001_init.sql \
  -f /opt/supabase-init/migrations/0002_rls.sql \
  -f /opt/supabase-init/migrations/0004_job_queue.sql \
  -f /opt/supabase-init/migrations/0005_hardening.sql \
  -f /opt/supabase-init/migrations/0006_phase0_foundation.sql \
  -f /opt/supabase-init/seed.sql

psql -v ON_ERROR_STOP=1 --username supabase_admin --dbname "$POSTGRES_DB" <<SQL
grant usage on schema public, extensions to postgres, anon, authenticated, service_role;
grant all on all tables in schema public to postgres, service_role;
grant all on all sequences in schema public to postgres, service_role;
grant all on all routines in schema public to postgres, service_role;
grant select on all tables in schema public to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
SQL
