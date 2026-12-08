#!/usr/bin/env bash
# Real age, PostgreSQL 16 and BusyBox tar. All Docker operations use a fixture.
set -euo pipefail

TOOLS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[ "$(id -u)" != 0 ] || { printf 'Run as an unprivileged user.\n' >&2; exit 2; }
PG_BINDIR=${PG_BINDIR:-$(pg_config --bindir)}
export PATH="$PG_BINDIR:$PATH"
for tool in age age-keygen busybox initdb pg_ctl createdb psql; do
  command -v "$tool" >/dev/null || { printf 'Missing test dependency: %s\n' "$tool" >&2; exit 2; }
done
[[ "$(pg_ctl --version)" =~ [[:space:]]16\. ]] ||
  { printf 'Set PG_BINDIR to the PostgreSQL 16 bin directory.\n' >&2; exit 2; }

umask 077
test_root=$(mktemp -d "${TMPDIR:-/tmp}/srh-recovery-test.XXXXXXXX")
postgres_instances=()
clean_up() {
  local status=$? instance
  for instance in "${postgres_instances[@]}"; do
    pg_ctl -D "$instance/pg" -w stop -m immediate >/dev/null || status=1
  done
  if [ "$status" = 0 ]; then
    rm -rf -- "$test_root"
  else
    printf 'Test failed. Fixture data retained at %s\n' "$test_root" >&2
  fi
  exit "$status"
}
trap clean_up EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir "$test_root/bin" "$test_root/injected-bin"
ln -s "$TOOLS/tests/recovery-docker.py" "$test_root/bin/docker"
export PATH="$test_root/bin:$PATH"
[ "$(command -v docker)" = "$test_root/bin/docker" ]
unset DOCKER_HOST DOCKER_CONTEXT YANXIE_SECURITY YANXIE_STORAGE_VOLUME
unset DOCKER_FIXTURE_CONFIG_DATABASE DOCKER_FIXTURE_CONFIG_KEYS
unset YANXIE_BACKUP_RECIPIENT YANXIE_ENV_FILE CREDENTIAL_KEYRING_FILE
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS PGPASSWORD
export PGPORT=5432 PGUSER=srh PGDATABASE=srh COMPOSE_PROJECT_NAME=srh

age-keygen -o "$test_root/identity" 2>/dev/null
age-keygen -o "$test_root/wrong-identity" 2>/dev/null
recipient=$(age-keygen -y "$test_root/identity")

create_fixture() {
  export APP_ROOT="$test_root/$1"
  export PGHOST="$APP_ROOT/sock" DOCKER_FIXTURE_ROOT="$APP_ROOT"
  export DOCKER_FIXTURE_DATABASE=$2 DOCKER_FIXTURE_STORAGE=$3
  mkdir -p "$PGHOST" "$APP_ROOT/volumes/$2" "$APP_ROOT/volumes/$3"
  initdb -U srh -A trust --no-locale -D "$APP_ROOT/pg" >/dev/null
  pg_ctl -D "$APP_ROOT/pg" -w -l "$APP_ROOT/pg.log" \
    -o "-h '' -k '$PGHOST' -p $PGPORT -c max_connections=12 -c shared_buffers=16MB" start >/dev/null
  postgres_instances+=("$APP_ROOT")
  createdb srh
  printf 'YANXIE_SECURITY=standard\nYANXIE_BACKUP_RECIPIENT=%s\n' "$recipient" > "$APP_ROOT/.env"
}

check_deployment_data() (
  ENV_FILE="$APP_ROOT/.env"
  . "$TOOLS/security.sh"
  security_configure
  security_check_compose docker compose
  deployment_check_database srh
  test "$COMPOSE_PGDATA_VOLUME" = "$DOCKER_FIXTURE_DATABASE"
  test "$COMPOSE_STORAGE_VOLUME" = "$DOCKER_FIXTURE_STORAGE"
  test "$DEPLOYMENT_HAS_DATA" = "$1"
)

expect_failure() {
  if "$@"; then
    printf 'Expected failure: %s\n' "$*" >&2
    return 1
  fi
}

create_fixture source archive_db project_uploads
check_deployment_data 0  # Custom pre-created empty volume is an initial install.
printf '16\n' > "$APP_ROOT/volumes/$DOCKER_FIXTURE_DATABASE/PG_VERSION"
check_deployment_data 1  # Downed Compose stack with data in an external volume.
printf true > "$APP_ROOT/d111.state"
printf true > "$APP_ROOT/a111.state"
check_deployment_data 1  # Legacy app and running database.
export DOCKER_FIXTURE_CONFIG_DATABASE=unrelated_db
expect_failure check_deployment_data 1
unset DOCKER_FIXTURE_CONFIG_DATABASE
export DOCKER_FIXTURE_CONFIG_KEYS="$DOCKER_FIXTURE_STORAGE"
expect_failure check_deployment_data 1
unset DOCKER_FIXTURE_CONFIG_KEYS

psql -v ON_ERROR_STOP=1 -q -c \
  "create table research_samples(id bigint primary key, contents text); insert into research_samples values (17, 'fixture database entry')"
mkdir "$APP_ROOT/volumes/$DOCKER_FIXTURE_STORAGE/uploads" "$APP_ROOT/volumes/srh-nb-prj_fixture" \
  "$APP_ROOT/volumes/srh-nb-prj_dormant"
printf 'fixture file bytes\n' > "$APP_ROOT/volumes/$DOCKER_FIXTURE_STORAGE/uploads/paper.txt"
printf 'fixture running notebook bytes\n' > "$APP_ROOT/volumes/srh-nb-prj_fixture/result.txt"
printf 'fixture dormant notebook bytes\n' > "$APP_ROOT/volumes/srh-nb-prj_dormant/result.txt"
printf true > "$APP_ROOT/b111.state"

export REAL_AGE FAIL_MARKER="$test_root/fail-triggered"
REAL_AGE=$(command -v age)
cat > "$test_root/injected-bin/age" <<'AGE'
#!/usr/bin/env bash
for arg in "$@"; do
  if [[ "$arg" == */files.age ]]; then
    : > "$FAIL_MARKER"
    exit 73
  fi
done
exec "$REAL_AGE" "$@"
AGE
chmod +x "$test_root/injected-bin/age"
export YANXIE_BACKUP_DIR="$test_root/failure"
PATH="$test_root/injected-bin:$PATH" expect_failure bash "$TOOLS/backup.sh" --hold
[ -f "$FAIL_MARKER" ]
[ -d "$YANXIE_BACKUP_DIR" ]
[ "$(cat "$APP_ROOT/a111.state")$(cat "$APP_ROOT/b111.state")" = truetrue ]
[ -z "$(find "$YANXIE_BACKUP_DIR" -mindepth 1 -print -quit)" ]
[ ! -e "$APP_ROOT/.yanxie-operation" ]

export YANXIE_BACKUP_DIR="$test_root/scheduled"
bash "$TOOLS/backup.sh"
[ "$(cat "$APP_ROOT/a111.state")$(cat "$APP_ROOT/b111.state")" = truetrue ]

export YANXIE_BACKUP_DIR="$test_root/cutover"
bash "$TOOLS/backup.sh" --hold
[ "$(cat "$APP_ROOT/a111.state")$(cat "$APP_ROOT/b111.state")" = falsefalse ]
point=$(find "$YANXIE_BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name 'recovery-*')
[ "$(find "$point" -type f -name '*.age' | wc -l)" -eq 5 ]
[ -z "$(find "$point" -type f ! -name '*.age' -print -quit)" ]

create_fixture target srh_pgdata target_uploads
printf true > "$APP_ROOT/d111.state"
export YANXIE_STORAGE_VOLUME="$DOCKER_FIXTURE_STORAGE"
expect_failure bash "$TOOLS/restore.sh" --empty-target "$point" "$test_root/wrong-identity"
cp -r "$point" "$test_root/corrupt"
printf 'bad' >> "$test_root/corrupt/files.age"
expect_failure bash "$TOOLS/restore.sh" --empty-target "$test_root/corrupt" "$test_root/identity"
[ -z "$(find "$APP_ROOT/volumes/$DOCKER_FIXTURE_STORAGE" -mindepth 1 -print -quit)" ]
[ -z "$(psql -At -c "select to_regclass('public.research_samples')")" ]

bash "$TOOLS/restore.sh" --empty-target "$point" "$test_root/identity"
[ "$(psql -Atq -c 'select contents from research_samples where id=17')" = 'fixture database entry' ]
cmp "$test_root/source/volumes/project_uploads/uploads/paper.txt" \
  "$APP_ROOT/volumes/$DOCKER_FIXTURE_STORAGE/uploads/paper.txt"
for notebook in srh-nb-prj_fixture srh-nb-prj_dormant; do
  cmp "$test_root/source/volumes/$notebook/result.txt" "$APP_ROOT/volumes/$notebook/result.txt"
done
expect_failure bash "$TOOLS/restore.sh" --empty-target "$point" "$test_root/identity"
printf 'Recovery checks passed using real PostgreSQL 16, age and BusyBox, with a Docker fixture.\n'
