#!/usr/bin/env bash
# Shared by the installer, production deploy, backup and restore. Sourced by callers.

security_die() { printf '[security] %s\n' "$*" >&2; exit 1; }

# Read only deployment settings requested by the caller. Compose remains responsible for secrets.
deployment_value() {
  local value
  value=$(sed -En "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*//p" "$ENV_FILE" | tail -n 1)
  value=${value%$'\r'}
  case "$value" in
    \"*) value=${value#\"}; value=${value%%\"*} ;;
    \'*) value=${value#\'}; value=${value%%\'*} ;;
    *) value=$(printf '%s\n' "$value" | sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//') ;;
  esac
  printf '%s\n' "$value"
}

security_configure() {
  local configured
  configured=$(deployment_value YANXIE_SECURITY)
  if [ -n "$configured" ] && [ -n "${YANXIE_SECURITY:-}" ] && [ "$configured" != "$YANXIE_SECURITY" ]; then
    security_die '请通过持久部署配置切换 YANXIE_SECURITY'
  fi
  YANXIE_SECURITY=${configured:-${YANXIE_SECURITY:-standard}}
  YANXIE_BACKUP_RECIPIENT=${YANXIE_BACKUP_RECIPIENT:-$(deployment_value YANXIE_BACKUP_RECIPIENT)}
  CREDENTIAL_KEYRING_FILE=${CREDENTIAL_KEYRING_FILE:-$(deployment_value CREDENTIAL_KEYRING_FILE)}
  PUBLIC_URL=${PUBLIC_URL:-$(deployment_value PUBLIC_URL)}
  case "$YANXIE_SECURITY" in
    standard | protected) ;;
    *) security_die 'YANXIE_SECURITY 必须为 standard 或 protected' ;;
  esac
  export YANXIE_SECURITY YANXIE_BACKUP_RECIPIENT CREDENTIAL_KEYRING_FILE PUBLIC_URL
}

security_check_recipient() {
  command -v age >/dev/null 2>&1 || security_die '备份需要 age。请先安装 age，再重试。'
  [[ "$YANXIE_BACKUP_RECIPIENT" =~ ^age1[ac-hj-np-z02-9]+$ ]] ||
    security_die '请配置离机生成的 age X25519 公钥 YANXIE_BACKUP_RECIPIENT'
  age -r "$YANXIE_BACKUP_RECIPIENT" </dev/null >/dev/null 2>&1 ||
    security_die 'YANXIE_BACKUP_RECIPIENT 不是有效的 age 公钥'
}

security_acquire_lock() {
  local path="$1/.yanxie-operation"
  if ! mkdir "$path" 2>/dev/null; then
    security_die "存在同实例的备份、恢复或部署锁：$path"
  fi
  OPERATION_LOCK=$path
  printf '%s\n' "$$" > "$OPERATION_LOCK/pid"
}

security_release_lock() {
  if [ -n "${OPERATION_LOCK:-}" ]; then
    rm -f "$OPERATION_LOCK/pid"
    rmdir "$OPERATION_LOCK"
  fi
}

security_check_keyring() {
  if [ -z "$CREDENTIAL_KEYRING_FILE" ]; then
    [ "$YANXIE_SECURITY" != protected ] ||
      security_die '保护档必须配置 CREDENTIAL_KEYRING_FILE，指向单独保管的宿主机密钥环文件'
    return 0
  fi
  [[ "$CREDENTIAL_KEYRING_FILE" = /* && -f "$CREDENTIAL_KEYRING_FILE" ]] ||
    security_die 'CREDENTIAL_KEYRING_FILE 必须是宿主机已有密钥环文件的绝对路径'
  python3 -I - "$CREDENTIAL_KEYRING_FILE" <<'PY' || security_die '密钥环需由应用用户 UID 1000 读取，禁止其他用户访问，并包含有效的活动密钥'
import json
import os
import re
import sys

filename = sys.argv[1]
try:
    info = os.lstat(filename)
    if os.path.islink(filename) or info.st_mode & 0o037 or not info.st_mode & 0o400 or info.st_uid != 1000:
        sys.exit(1)
    with open(filename, encoding="utf-8") as file:
        keyring = json.load(file)
    keys = keyring["keys"]
    assert keyring["active"] in keys
    assert isinstance(keys, dict)
    assert all(re.fullmatch(r"[0-9a-fA-F]{64}", key) for key in keys.values())
except (OSError, ValueError, KeyError, AssertionError, TypeError, AttributeError):
    sys.exit(1)
PY
}

# Every device branch from the filesystem must pass through dm-crypt. This also
# handles an LVM or RAID layer above encrypted devices and rejects ambiguous stores.
security_encrypted_device() {
  local path="/sys/dev/block/$1" uuid child seen=0
  [ -d "$path" ] || return 1
  if [ -r "$path/dm/uuid" ]; then
    read -r uuid < "$path/dm/uuid"
    [[ "$uuid" == CRYPT-* ]] && return 0
  fi
  for child in "$path"/slaves/*; do
    [ -r "$child/dev" ] || continue
    seen=1
    security_encrypted_device "$(cat "$child/dev")" || return 1
  done
  [ "$seen" = 1 ]
}

security_encrypted_path() {
  local dev fs
  # Btrfs can span devices that are not described by its mount's major:minor.
  # Limit the proven setup to single block-device filesystems.
  read -r dev fs < <(findmnt -nro MAJ:MIN,FSTYPE --target "$1") || return 1
  case "$fs" in ext4 | xfs) security_encrypted_device "$dev" ;; *) return 1 ;; esac
}

security_check_volume() {
  local details source
  details=$(docker volume inspect --format '{{.Driver}} {{len .Options}}' "$1") ||
    security_die '无法检查 Docker 数据卷'
  [ "$details" = 'local 0' ] ||
    security_die "保护档需要本地 Docker 命名卷，无法证明 $1 的后端加密"
  source=$(docker volume inspect --format '{{.Mountpoint}}' "$1")
  security_encrypted_path "$source" ||
    security_die "未能证明 Docker 数据卷 $1 位于加密块设备上"
}

security_check_protected_host() {
  local endpoint root driver swap device volume dirs subdir keyring
  [ "$(uname -s)" = Linux ] && [ "$(id -u)" = 0 ] ||
    security_die '保护档当前支持以 root 管理原生 Linux Docker，需读取实际挂载与块设备'
  endpoint=${DOCKER_HOST:-}
  if [ -z "$endpoint" ] || [ -n "${DOCKER_CONTEXT:-}" ]; then
    endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "${DOCKER_CONTEXT:-$(docker context show)}")
  fi
  case "$endpoint" in
    unix:///var/run/docker.sock | unix:///run/docker.sock) ;;
    *) security_die '保护档要求 Docker 使用本机系统 Docker socket' ;;
  esac
  dirs=$(docker info --format '{{.Driver}} {{.DockerRootDir}}')
  driver=${dirs%% *}
  root=${dirs#* }
  [ "$driver" = overlay2 ] ||
    security_die '保护档当前要求 Docker 使用 overlay2（关闭 containerd image store）'
  security_encrypted_path "$root" ||
    security_die 'Docker 数据目录及容器可写层未被证实位于 dm-crypt 上的 ext4/xfs 文件系统'
  for subdir in volumes overlay2; do
    [ ! -d "$root/$subdir" ] || security_encrypted_path "$root/$subdir" ||
      security_die 'Docker 卷目录与容器临时层也必须位于实际加密卷上'
  done
  [[ "$CREDENTIAL_KEYRING_FILE" = /* ]] && security_encrypted_path "$CREDENTIAL_KEYRING_FILE" ||
    security_die '密钥环文件必须位于已验证的加密卷'
  root=$(realpath -e "$root")
  keyring=$(realpath -e "$CREDENTIAL_KEYRING_FILE")
  case "$keyring" in "$root"/*) security_die '请将密钥环放在 Docker 数据目录之外' ;; esac
  while read -r swap _; do
    [ "$swap" != Filename ] || continue
    if [ -b "$swap" ]; then
      device=$(lsblk -dnro MAJ:MIN "$swap")
      security_encrypted_device "$device" || security_die '保护档要求禁用明文 swap'
    else
      security_encrypted_path "$swap" || security_die '保护档要求禁用明文 swap'
    fi
  done < /proc/swaps
  # The Docker root covers future dynamically created volumes. Check existing
  # volumes too so a separate plaintext mount or nonlocal driver cannot pass.
  for volume in $(docker volume ls -q --filter 'name=^srh-nb-'); do
    security_check_volume "$volume"
  done
}

security_check_public_url() {
  python3 -I - "$PUBLIC_URL" <<'PY' || security_die '保护档 PUBLIC_URL 必须是有效的 HTTPS 域名地址'
import sys
from urllib.parse import urlsplit

try:
    url = urlsplit(sys.argv[1])
    assert url.scheme == "https" and url.hostname and "." in url.hostname
    assert not url.username and not url.password and not url.query and not url.fragment
    assert not any(char.isspace() for char in sys.argv[1])
    _ = url.port
except (ValueError, AssertionError):
    sys.exit(1)
PY
}

security_check_tls() {
  # Before startup a configured external proxy may legitimately return 502.
  curl -sS --proto '=https' --connect-timeout 5 --max-time 12 -o /dev/null "$PUBLIC_URL" ||
    security_die '无法验证保护档公开入口的 TLS 证书'
}

security_public_health() {
  curl -fsS --proto '=https' --connect-timeout 5 --max-time 12 "${PUBLIC_URL%/}/api/health" |
    python3 -I -c 'import json,sys; sys.exit(json.load(sys.stdin).get("status") != "ok")'
}

security_check_http() {
  local address=${PUBLIC_URL#https://} code path port host endpoint
  host=${address%%/*}
  host=${host%%:*}
  path=${address#*/}
  [ "$path" != "$address" ] || path=''
  path=${path%/}
  path="${path:+/$path}/api/health"
  for port in 80 "${PUBLIC_PORT:-80}"; do
    for endpoint in "$host" localhost; do
      code=$(curl -s --connect-timeout 3 --max-time 6 -H "Host: $host" -o /dev/null -w '%{http_code}' "http://$endpoint:$port$path" || true)
      case "$code" in
        2* | 101) security_die '入口仍通过明文 HTTP 提供服务，请关闭明文入口或改为 HTTPS 跳转' ;;
      esac
    done
  done
}

security_check_compose() {
  # Consume resolved Compose configuration over a pipe, without persisting or
  # displaying the configuration (which also contains unrelated secrets).
  local volumes volume
  volumes=$("$@" config --format json 2>/dev/null | python3 -I -c '
import json, re, sys
from urllib.parse import unquote, urlsplit
try:
    config = json.load(sys.stdin)
    app = config["services"]["app"]
    app_env = app["environment"]
    assert app_env["STORAGE_DIR"] == "/data/storage"
    db = config["services"]["db"]
    db_env = db["environment"]
    assert not db.get("ports")
    uri = urlsplit(app_env["DATABASE_URL"])
    assert uri.scheme in {"postgres", "postgresql"} and uri.hostname == "db" and (uri.port or 5432) == 5432
    assert unquote(uri.path.lstrip("/")) == db_env["POSTGRES_DB"]
    assert unquote(uri.username or "") == db_env["POSTGRES_USER"]
    data_volumes = []
    for service, target in [("db", "/var/lib/postgresql/data"), ("app", "/data/storage")]:
        mounts = [entry for entry in config["services"][service]["volumes"] if entry["target"] == target]
        assert len(mounts) == 1 and mounts[0]["type"] == "volume"
        name = config["volumes"][mounts[0]["source"]]["name"]
        assert re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", name)
        data_volumes.append(name)
    assert len(set(data_volumes)) == 2
    keyring_dir = app_env["CREDENTIAL_KEYRING_DIR"]
    assert keyring_dir == "/data/credentials"
    keyring = [mount for mount in app["volumes"] if mount["target"] == keyring_dir]
    assert len(keyring) == 1 and keyring[0]["type"] == "volume"
    assert config["volumes"][keyring[0]["source"]]["name"] not in data_volumes
    print(*data_volumes, sep="\n")
    if app_env["YANXIE_SECURITY"] == "protected":
        assert all(port.get("host_ip") == "127.0.0.1" for port in app.get("ports", []))
        credential = [mount for mount in app["volumes"] if mount["target"] == "/run/yanxie/credential-keyring.json"]
        assert len(credential) == 1 and credential[0]["type"] == "bind" and credential[0]["read_only"]
        for service in ("app", "db", "press-renderer", "grobid"):
            for mount in config["services"].get(service, {}).get("volumes", []):
                if mount["target"] == "/run/yanxie/credential-keyring.json" and service == "app":
                    continue
                assert mount["type"] == "volume"
                definition = config["volumes"][mount["source"]]
                assert not definition.get("driver_opts")
                assert definition.get("driver") in (None, "local")
                print(definition["name"])
except (KeyError, ValueError, TypeError, AssertionError):
    sys.exit(1)
') || security_die '部署需要该实例自己的 Compose PostgreSQL 与数据卷，凭据需独立卷，保护档仅允许回环地址发布应用端口'
  COMPOSE_PGDATA_VOLUME=$(printf '%s\n' "$volumes" | sed -n '1p')
  COMPOSE_STORAGE_VOLUME=$(printf '%s\n' "$volumes" | sed -n '2p')
  if [ "$YANXIE_SECURITY" = protected ]; then
    for volume in $(printf '%s\n' "$volumes" | LC_ALL=C sort -u); do
      if docker volume inspect "$volume" >/dev/null 2>&1; then
        security_check_volume "$volume"
      fi
    done
  fi
}

deployment_container_volume() {
  docker inspect --type container --format '{{range .Mounts}}{{if eq .Destination "'"$2"'"}}{{if eq .Type "volume"}}{{.Name}}{{end}}{{end}}{{end}}' "$1"
}

deployment_check_database() {
  local project=$1 db app allocated
  db=$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=db)
  app=$(docker ps -aq --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=app)
  DEPLOYMENT_HAS_DATA=0
  if [ -n "$db" ] && [ -n "${COMPOSE_PGDATA_VOLUME:-}" ]; then
    [ "$(deployment_container_volume "$db" /var/lib/postgresql/data)" = "$COMPOSE_PGDATA_VOLUME" ] ||
      security_die '当前 PostgreSQL 卷与目标配置不一致，请先按恢复手册迁移'
  fi
  if [ -n "$app" ] && [ -n "${COMPOSE_STORAGE_VOLUME:-}" ]; then
    [ "$(deployment_container_volume "$app" /data/storage)" = "$COMPOSE_STORAGE_VOLUME" ] ||
      security_die '当前文件卷与目标配置不一致，请先按恢复手册迁移'
  fi
  if [ -n "$db" ]; then
    DEPLOYMENT_HAS_DATA=1
    return
  fi
  allocated=$(docker volume ls -q)
  if grep -Fxq "${COMPOSE_PGDATA_VOLUME:-${project}_pgdata}" <<< "$allocated"; then
    # The volume may have been provisioned externally before an initial install.
    # Check its contents without initializing PostgreSQL or populating the volume.
    local contents
    contents=$(docker run --rm --read-only --network none \
      --mount "type=volume,src=${COMPOSE_PGDATA_VOLUME:-${project}_pgdata},dst=/snapshot,readonly,volume-nocopy" \
      --entrypoint /bin/sh postgres:16-alpine -ec 'ls -A /snapshot')
    if [ -n "$contents" ]; then DEPLOYMENT_HAS_DATA=1; fi
  fi
}

security_check_existing_app() {
  local app
  app=$("$@" ps -aq app)
  [[ "$app" =~ ^[0-9a-f]+$ ]] || security_die '找不到现有应用容器，请运行安装或更新'
  docker inspect --format '{{json .Config.Env}}{{println}}{{json .Mounts}}' "$app" | python3 -I -c '
import json, os, sys
try:
    env = dict(entry.split("=", 1) for entry in json.loads(sys.stdin.readline()))
    mounts = json.loads(sys.stdin.readline())
    assert (env.get("YANXIE_SECURITY") or "standard") == os.environ["YANXIE_SECURITY"]
    for mount in mounts:
        if mount["Destination"] == "/run/yanxie/credential-keyring.json":
            assert mount["Type"] == "bind" and not mount["RW"]
            assert os.path.realpath(mount["Source"]) == os.path.realpath(os.environ["CREDENTIAL_KEYRING_FILE"])
            break
    else:
        assert not os.environ["CREDENTIAL_KEYRING_FILE"]
except (ValueError, KeyError, TypeError, AssertionError):
    sys.exit(1)
' || security_die '现有应用的档位或密钥挂载和配置不一致，请先运行安装或更新'
}

security_preflight() {
  command -v python3 >/dev/null 2>&1 || security_die '保护预检与恢复点需要 Python 3'
  security_check_keyring
  if [ "$YANXIE_SECURITY" = protected ]; then
    security_check_recipient
    security_check_public_url
    security_check_protected_host
  fi
}
