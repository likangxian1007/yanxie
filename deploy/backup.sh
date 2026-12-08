#!/usr/bin/env bash
# Publish one complete, encrypted recovery point after pausing all study writers.
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/recovery-common.sh"

HOLD=${1:-}
case "$HOLD" in '' | --hold) ;; *) security_die '用法：backup.sh [--hold]' ;; esac
if [ "${YANXIE_OPERATION_LOCKED:-}" != 1 ]; then security_acquire_lock "$APP_ROOT"; fi
stage=''
stopped_app=''
stopped_kernels=()
published=0
backup_cleanup() {
  local result=$?
  trap - EXIT
  set +e
  if [ "$HOLD" != --hold ] || [ "$published" != 1 ]; then
    if [ -n "${stopped_kernels[0]:-}" ] && ! docker start "${stopped_kernels[@]}" >/dev/null; then
      printf '恢复原 Notebook 容器失败，请检查容器状态\n' >&2
      result=1
    fi
    if [ -n "$stopped_app" ] && ! docker start "$stopped_app" >/dev/null; then
      printf '恢复原应用容器失败，请检查容器状态\n' >&2
      result=1
    fi
  fi
  [ -z "$stage" ] || rm -rf -- "$stage"
  security_release_lock
  exit "$result"
}
trap backup_cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

security_check_recipient
security_preflight
recovery_check_engine_scope
recovery_database
app=$(recovery_container app)
storage=$(recovery_storage_volume)
if [ -n "$app" ]; then recovery_check_database_binding "$app"; fi
if [ "$YANXIE_SECURITY" = protected ]; then
  security_check_volume "$PGDATA"
  security_check_volume "$storage"
fi

umask 077
mkdir -p "$OUT"
chmod 700 "$OUT"
name=$(date -u '+recovery-%Y%m%dT%H%M%SZ')
stage=$(mktemp -d "$OUT/.$name.partial.XXXXXXXX")
if [ -n "$app" ] && [ "$(docker inspect --format '{{.State.Running}}' "$app")" = true ]; then
  stopped_app=$app
  docker stop -t 60 "$app" >/dev/null
fi
# Enumerate after stopping app so no new kernels/volumes can race the inventory.
notebooks=$(recovery_notebook_volumes)
if [ -n "$notebooks" ]; then
  while IFS= read -r volume; do
    [[ "$volume" =~ ^srh-nb-[a-z0-9][a-z0-9._-]*$ ]] || security_die 'Notebook 卷名称不受支持'
    [ "$YANXIE_SECURITY" != protected ] || security_check_volume "$volume"
    writers=$(docker ps --filter "volume=$volume" --format '{{.ID}} {{.Names}} {{.Label "srh.kind"}}')
    if [ -n "$writers" ]; then
      while read -r writer container kind; do
        [[ "$container" = srh-kernel-* && ( "$kind" = kernel || -z "$kind" ) ]] ||
          security_die 'Notebook 卷仍有外部容器正在挂载'
        stopped_kernels+=("$writer")
        docker stop -t 30 "$writer" >/dev/null
      done <<< "$writers"
    fi
    writers=$(docker ps -q --filter "volume=$volume")
    [ -z "$writers" ] || security_die 'Notebook 卷仍有外部容器正在挂载'
  done <<< "$notebooks"
fi
writers=$(docker ps -q --filter "volume=$storage")
[ -z "$writers" ] || security_die '文件卷仍有外部容器正在挂载'
clients=$(docker exec "$DB" sh -ec 'exec psql -X -A -t -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh \
  "select count(*) from pg_stat_activity where datname = current_database() and backend_type = 'client backend' and pid <> pg_backend_pid()")
[ "$clients" = 0 ] || security_die '数据库仍有其他客户端，请结束写入并重新备份'

encrypt() { age -r "$YANXIE_BACKUP_RECIPIENT" -o "$stage/$1.age"; }
docker exec "$DB" sh -ec 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' | encrypt database
recovery_volume_reader "$storage" 'exec tar -C /snapshot -czf - .' | encrypt files
names=()
index=0
for volume in $notebooks; do
  printf -v part 'notebook-%06d' "$index"
  recovery_volume_reader "$volume" 'exec tar -C /snapshot -czf - .' | encrypt "$part"
  names+=("$volume")
  index=$((index + 1))
done
python3 "$RECOVERY_TOOLS/recovery-manifest.py" write "$stage" ${names[@]+"${names[@]}"} | encrypt manifest

# Rename on the same filesystem. Only complete points appear under recovery-*.
python3 "$RECOVERY_TOOLS/recovery-manifest.py" publish "$stage" "$OUT/$name"
stage=''
published=1
printf '恢复点 -> %s\n' "$OUT/$name"
KEEP_DAYS=${KEEP_DAYS:-14}
if [[ "$KEEP_DAYS" =~ ^[0-9]+$ ]]; then
  find "$OUT" -mindepth 1 -maxdepth 1 -type d -name 'recovery-????????T??????Z' -mtime "+$KEEP_DAYS" \
    -exec rm -rf -- {} + || printf '已生成恢复点，旧恢复点清理失败\n' >&2
fi
