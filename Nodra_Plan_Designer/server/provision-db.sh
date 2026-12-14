#!/bin/sh
set -eu
export PGPASSWORD="$(cat /keys/postgres)"
{
  printf "SELECT format('CREATE ROLE designer LOGIN PASSWORD %%L', '%s') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='designer')\n" "$(cat /keys/app)"
  echo '\gexec'
  echo 'GRANT CREATE ON SCHEMA public TO designer;'
} | psql -X -v ON_ERROR_STOP=1 -U postgres -d nodra_plan_designer
