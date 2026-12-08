#!/usr/bin/env bash
# Restore into empty, offline target volumes and a freshly initialized PostgreSQL.
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/recovery-common.sh"

[ "$#" = 3 ] && [ "$1" = --empty-target ] ||
  security_die '用法：restore.sh --empty-target <恢复点目录> <age 离机身份文件>'
point=$2
identity=$3
[ -d "$point" ] && [ -f "$identity" ] && [ -f "$point/manifest.age" ] && [ ! -L "$point/manifest.age" ] ||
  security_die '缺少恢复点清单或 age 身份文件'
command -v age >/dev/null 2>&1 || security_die '恢复需要 age'
security_acquire_lock "$APP_ROOT"
trap security_release_lock EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

security_preflight
recovery_check_engine_scope
recovery_database
app=$(recovery_container app --no-trunc)
[ -z "$app" ] || security_die '请停止目标实例的 app，并保持停止直到恢复完成'
storage=$(recovery_storage_volume)
if [ "$YANXIE_SECURITY" = protected ]; then
  security_check_volume "$storage"
  security_check_volume "$PGDATA"
fi

decrypt() { age -d -i "$identity" "$point/$1.age"; }
notebooks=$(decrypt manifest | python3 "$RECOVERY_TOOLS/recovery-manifest.py" verify "$point")
parts=(database files)
index=0
for volume in $notebooks; do
  printf -v part 'notebook-%06d' "$index"
  parts+=("$part")
  index=$((index + 1))
done
for part in "${parts[@]}"; do decrypt "$part" >/dev/null; done

empty_volume() {
  local writers
  writers=$(docker ps -q --filter "volume=$1")
  [ -z "$writers" ] || security_die '恢复目标文件卷仍有容器挂载'
  recovery_volume_reader "$1" 'contents=$(ls -A /snapshot); test -z "$contents"' ||
    security_die '恢复目标文件卷并非空卷'
}
db_tables=$(docker exec "$DB" sh -ec 'exec psql -X -A -t -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh \
  "select count(*) from pg_namespace where nspname !~ '^pg_' and nspname not in ('public', 'information_schema') union all select count(*) from pg_class where relnamespace = 'public'::regnamespace")
[ "$db_tables" = $'0\n0' ] || security_die '恢复目标 PostgreSQL 必须是未执行应用迁移的新数据库'
empty_volume "$storage"
for volume in $notebooks; do
  docker volume inspect "$volume" >/dev/null 2>&1 || docker volume create "$volume" >/dev/null
  [ "$YANXIE_SECURITY" != protected ] || security_check_volume "$volume"
  empty_volume "$volume"
done

decrypt files | recovery_volume_writer "$storage"
index=0
for volume in $notebooks; do
  printf -v part 'notebook-%06d' "$index"
  decrypt "$part" | recovery_volume_writer "$volume"
  index=$((index + 1))
done
decrypt database | docker exec -i "$DB" sh -ec \
  'exec pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
printf '恢复完成。按手册校验密钥环和数据，再启动目标应用。\n'
