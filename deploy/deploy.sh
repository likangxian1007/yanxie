#!/usr/bin/env bash
# 部署 / 更新（可重复执行）：拉取代码 → 升级前加密恢复点 → 构建 → 启动（启动时自动迁移）→ 健康检查 → 刷新反向代理。
# 用法（root，服务器上）：bash $APP_ROOT/tools/deploy/deploy.sh [分支或提交，默认 main]
#   第一次：REPO_URL=https://github.com/<your-org>/yanxie.git bash deploy/deploy.sh
# Start from a stable copy so checking out the release cannot replace the running tools.
set -euo pipefail

if [ -z "${SRH_DEPLOY_RUNNER:-}" ]; then
  runner=$(mktemp -d)
  cp -R "$(cd "$(dirname "$0")" && pwd)/." "$runner"
  SRH_DEPLOY_RUNNER="$runner" exec bash "$runner/deploy.sh" "$@"
fi

APP_ROOT=${APP_ROOT:-/opt/yanxie}
APP_DIR="$APP_ROOT/app"
ENV_FILE="$APP_ROOT/.env"
REF=${1:-${DEPLOY_REF:-main}}
# 第一次克隆时使用的仓库地址（必填，例如 https://github.com/<your-org>/yanxie.git）；已有检出时可不填
REPO_URL=${REPO_URL:-}
. "$SRH_DEPLOY_RUNNER/security.sh"

log() { printf '[deploy] %s\n' "$*"; }
cleanup() {
  local result=$?
  if [ "$result" -ne 0 ] && [ "${deployment_started:-0}" = 1 ]; then
    "${DC[@]}" stop app >/dev/null 2>&1 || log '请手动停止本次启动的应用'
    log '切换未完成，应用停止写入。按恢复手册核对恢复点及目标版本。'
  fi
  [ -z "${pending_tools:-}" ] || rm -rf -- "$pending_tools"
  security_release_lock
  rm -rf -- "$SRH_DEPLOY_RUNNER"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

[ -f "$ENV_FILE" ] || security_die '环境配置缺失，请先运行 bootstrap-server.sh'
# Honor the old lock too while a site first transitions from the old runner.
exec 9>"$APP_ROOT/.deploy.lock"
flock -n 9 || security_die '已有部署在进行'
security_acquire_lock "$APP_ROOT"

security_configure
PROJECT=${COMPOSE_PROJECT_NAME:-$(deployment_value COMPOSE_PROJECT_NAME)}
PROJECT=${PROJECT:-srh}
APP_PORT=${APP_PORT:-$(deployment_value APP_PORT)}
APP_PORT=${APP_PORT:-8787}
PUBLIC_PORT=${PUBLIC_PORT:-$(deployment_value PUBLIC_PORT)}
PROXY=${PROXY:-$(deployment_value PROXY)}
HEALTH_URL=${HEALTH_URL:-http://127.0.0.1:$APP_PORT/api/health}
security_preflight
if [ "$YANXIE_SECURITY" = protected ]; then
  [ "$PROXY" = external ] || security_die '正式保护档部署需要 PROXY=external，先由现有 HTTPS 代理接管站点'
  security_check_tls
  security_check_http
fi

if [ ! -e "$APP_DIR/.git" ]; then
  [ -n "$REPO_URL" ] || security_die "$APP_DIR 还没有仓库检出：请设置 REPO_URL（例如 REPO_URL=https://github.com/<your-org>/yanxie.git）"
  git clone -q "$REPO_URL" "$APP_DIR"
fi
git -C "$APP_DIR" fetch -q --prune origin
candidate=$(git -C "$APP_DIR" rev-parse --verify "origin/$REF^{commit}" 2>/dev/null ||
  git -C "$APP_DIR" rev-parse --verify "$REF^{commit}")
git -C "$APP_DIR" cat-file -e "$candidate:deploy/security.sh" ||
  security_die '目标版本不支持加密恢复点。回退旧版请按恢复手册使用独立目标。'

cd "$APP_DIR"
[ -z "$(git status --porcelain)" ] || security_die '发布检出含本地改动，请先核对后再部署'
git checkout -q --detach "$candidate"
BUILD_SHA=$(git rev-parse --short HEAD)
export BUILD_SHA
ln -sfn "$ENV_FILE" "$APP_DIR/.env"
DC=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f docker-compose.yml)
[ ! -f deploy/docker-compose.prod.yml ] || DC+=(-f deploy/docker-compose.prod.yml)
[ -z "$CREDENTIAL_KEYRING_FILE" ] || DC+=(-f deploy/compose.credentials.yml)
security_check_compose "${DC[@]}"
deployment_check_database "$PROJECT"
if [ "$DEPLOYMENT_HAS_DATA" = 1 ]; then security_check_recipient; fi

log "构建 $BUILD_SHA"
"${DC[@]}" build --pull
if [ -f deploy/kernel/build-env.sh ]; then
  KERNEL_ENVS=${KERNEL_ENVS:-$(deployment_value KERNEL_ENVS)}
  KERNEL_IMAGE_PREFIX=${KERNEL_IMAGE_PREFIX:-$(deployment_value KERNEL_IMAGE_PREFIX)}
  export KERNEL_IMAGE_PREFIX=${KERNEL_IMAGE_PREFIX:-srh-kernel}
  for env_id in ${KERNEL_ENVS:-general}; do
    log "构建计算环境 $env_id"
    bash deploy/kernel/build-env.sh "$env_id" >/dev/null || log "计算环境 $env_id 构建或自检失败，沿用旧镜像"
  done
fi
if [ "$DEPLOYMENT_HAS_DATA" = 1 ]; then
  "${DC[@]}" up -d --no-recreate --wait db
  log '暂停写入并保存升级前恢复点'
  COMPOSE_PROJECT_NAME="$PROJECT" APP_ROOT="$APP_ROOT" YANXIE_OPERATION_LOCKED=1 \
    YANXIE_STORAGE_VOLUME="$COMPOSE_STORAGE_VOLUME" \
    bash "$SRH_DEPLOY_RUNNER/backup.sh" --hold || security_die '备份失败，停止升级'
fi

deployment_started=1
# A file bind pins the existing inode. Recreate app so a rotated keyring
# installed by atomic rename is mounted on its new inode.
if [ -n "$CREDENTIAL_KEYRING_FILE" ]; then "${DC[@]}" rm -f app; fi
"${DC[@]}" up -d --remove-orphans
if [ -n "${MIGRATE_CMD:-}" ]; then
  "${DC[@]}" exec -T app sh -c "$MIGRATE_CMD"
fi

log "等待 $BUILD_SHA 就绪"
for _ in $(seq 1 60); do
  if curl -fs --max-time 5 -o /dev/null "$HEALTH_URL"; then
    APP_ROOT="$APP_ROOT" APP_DIR="$APP_DIR" PROXY="$PROXY" bash deploy/proxy.sh
    if [ -f deploy/kernel-firewall.sh ]; then
      bash deploy/kernel-firewall.sh >/dev/null || log '内核防火墙刷新失败，见 deploy/kernel-firewall.sh --status'
    fi
    if [ "$YANXIE_SECURITY" = protected ]; then
      security_public_health || security_die '公开 HTTPS 健康检查失败'
      security_check_http
    fi

    mkdir -p "$APP_ROOT/tools"
    pending_tools=$(mktemp -d "$APP_ROOT/tools/.deploy.XXXXXXXX")
    cp -R "$APP_DIR/deploy/." "$pending_tools"
    rm -rf -- "$APP_ROOT/tools/deploy"
    mv "$pending_tools" "$APP_ROOT/tools/deploy"
    pending_tools=''
    printf '%s %s\n' "$(date -Is)" "$BUILD_SHA" >> "$APP_ROOT/deploy-history.log"
    docker image prune -f --filter "label=com.docker.compose.project=$PROJECT" >/dev/null || true
    deployment_started=0
    log "上线成功：$BUILD_SHA"
    exit 0
  fi
  sleep 3
done

"${DC[@]}" ps
security_die "健康检查失败：$BUILD_SHA"
