#!/usr/bin/env bash
# Shared Docker operations for backup and restore. Neither script sources .env.
RECOVERY_TOOLS=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$RECOVERY_TOOLS/security.sh"
APP_ROOT=${APP_ROOT:-/opt/yanxie}
ENV_FILE=${YANXIE_ENV_FILE:-$APP_ROOT/.env}
OUT=${YANXIE_BACKUP_DIR:-$APP_ROOT/backups}
PROJECT=${COMPOSE_PROJECT_NAME:-}
[ -f "$ENV_FILE" ] || security_die '找不到实例环境配置'
PROJECT=${PROJECT:-$(deployment_value COMPOSE_PROJECT_NAME)}
PROJECT=${PROJECT:-srh}
security_configure
YANXIE_STORAGE_VOLUME=${YANXIE_STORAGE_VOLUME:-$(deployment_value YANXIE_STORAGE_VOLUME)}

recovery_container() {
  docker ps "${2:--a}" -q --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=$1"
}

recovery_volume() {
  docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.volume=$1"
}

recovery_storage_volume() {
  local app volume
  app=$(recovery_container app)
  if [ -n "$app" ]; then
    [[ "$app" =~ ^[0-9a-f]+$ ]] || security_die '需要该实例唯一的 Compose app 容器'
    volume=$(deployment_container_volume "$app" /data/storage)
    [ -z "${YANXIE_STORAGE_VOLUME:-}" ] || [ "$volume" = "$YANXIE_STORAGE_VOLUME" ] ||
      security_die '指定的文件卷与应用实际挂载不一致'
  else
    volume=${YANXIE_STORAGE_VOLUME:-$(recovery_volume storage)}
  fi
  [[ "$volume" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] ||
    security_die '需要该实例唯一的 /data/storage 命名卷'
  docker volume inspect "$volume" >/dev/null ||
    security_die '文件卷不存在，请先准备指定的 Compose 文件卷'
  printf '%s\n' "$volume"
}

recovery_database() {
  DB=$(recovery_container db --no-trunc)
  [[ "$DB" =~ ^[0-9a-f]+$ ]] || security_die '需要运行该实例唯一的 Compose db 容器'
  IMAGE=$(docker inspect --type container --format '{{.Image}}' "$DB")
  [ "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$DB")" = 0 ] ||
    security_die '请关闭 PostgreSQL 对外端口后保存或恢复'
  PGDATA=$(deployment_container_volume "$DB" /var/lib/postgresql/data)
  [ -n "$PGDATA" ] || security_die 'PostgreSQL 未挂载命名卷'
  docker exec "$DB" sh -ec '
    pg_isready -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"
    data=$(psql -X -A -t -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "show data_directory")
    case "$(readlink -f "$data")" in
      /var/lib/postgresql/data | /var/lib/postgresql/data/*) ;;
      *) exit 1 ;;
    esac
  ' || security_die 'PostgreSQL 未就绪或实际数据目录位于卷外'
}

recovery_check_database_binding() {
  local app=$1
  # Resolve the runtime app URL against the actual database container so a legacy
  # external DATABASE_URL cannot accidentally yield an unrelated empty backup.
  docker inspect "$app" "$DB" --format '{{json .Config.Env}}' | python3 -I -c '
import json, sys
from urllib.parse import unquote, urlsplit

try:
    app, db = [dict(item.split("=", 1) for item in json.loads(line)) for line in sys.stdin]
    assert app.get("STORAGE_DIR", "/data/storage") == "/data/storage"
    uri = urlsplit(app["DATABASE_URL"])
    assert uri.scheme in {"postgres", "postgresql"} and uri.hostname == "db" and (uri.port or 5432) == 5432
    assert unquote(uri.path.lstrip("/")) == db["POSTGRES_DB"]
    assert unquote(uri.username or "") == db["POSTGRES_USER"]
except (ValueError, TypeError, KeyError, AssertionError):
    sys.exit(1)
' || security_die '运行中的应用使用了非本 Compose PostgreSQL，无法生成完整恢复点'
}

recovery_check_engine_scope() {
  local projects
  projects=$(docker ps -a --format '{{.Image}} {{.Label "com.docker.compose.project"}}')
  if printf '%s\n' "$projects" | awk -v project="$PROJECT" '$1 ~ /^srh-app([:@]|$)/ && $2 != project {found=1} END {exit !found}'; then
    security_die 'Notebook 卷使用 Docker 全局命名。备份或恢复前请为该实例使用独占 Docker 引擎。'
  fi
}

recovery_notebook_volumes() {
  docker volume ls -q --filter 'name=^srh-nb-' | LC_ALL=C sort
}

recovery_volume_reader() {
  docker run --rm --network none --read-only \
    --mount "type=volume,src=$1,dst=/snapshot,readonly,volume-nocopy" \
    --entrypoint /bin/sh "$IMAGE" -ec "$2"
}

recovery_volume_writer() {
  docker run --rm -i --network none --read-only --security-opt no-new-privileges \
    --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
    --mount "type=volume,src=$1,dst=/snapshot,volume-nocopy" \
    --entrypoint /bin/tar "$IMAGE" -C /snapshot -xzpf -
}
