#!/usr/bin/env bash
# 研协一键安装 / 更新（Docker Compose）。可重复执行：已有安装时只更新代码并重启，数据保留。
#
#   curl -fsSL https://raw.githubusercontent.com/likangxian1007/yanxie/main/install.sh | bash
#   或在仓库目录里：bash install.sh
#
# 子命令：install（默认）| update | status | logs | stop | start | backup | uninstall | help
# 支持 Linux（x86_64 / arm64）、macOS 与 Windows（Docker Desktop + Git Bash 或 WSL）。
# 全程问答都有默认值；不想交互时用环境变量预先填好，并设 YANXIE_YES=1：
#   LLM_API_KEY  ADMIN_EMAIL  YANXIE_ACCESS=local|lan|domain  DOMAIN  YANXIE_LITE=0|1
#   YANXIE_SECURITY=standard|protected  YANXIE_BACKUP_RECIPIENT  CREDENTIAL_KEYRING_FILE
#   YANXIE_COMPUTE=0|1  LOCAL_LLM_BASE_URL  LOCAL_LLM_MODEL  APP_PORT  YANXIE_DIR  YANXIE_REPO  YANXIE_KERNEL=0|1
set -euo pipefail

# Windows Git Bash：不要把 /opt/... 这类容器内路径参数改写成 Windows 路径
case "$(uname -s)" in MINGW* | MSYS* | CYGWIN*) export MSYS_NO_PATHCONV=1 ;; esac

YANXIE_REPO=${YANXIE_REPO:-https://github.com/likangxian1007/yanxie.git}
YANXIE_BRANCH=${YANXIE_BRANCH:-main}
CMD=${1:-install}

# ---------- 输出 ----------
if [ -t 1 ]; then
  B=$'\033[1m'; G=$'\033[32m'; Y=$'\033[33m'; R=$'\033[31m'; C=$'\033[36m'; D=$'\033[2m'; N=$'\033[0m'
else
  B=''; G=''; Y=''; R=''; C=''; D=''; N=''
fi
STEP=0
step() { STEP=$((STEP + 1)); printf '\n%s[%d] %s%s\n' "$B$C" "$STEP" "$*" "$N"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '    %s!%s %s\n' "$Y" "$N" "$*"; }
die() {
  printf '\n%s✗ %s%s\n' "$R" "$*" "$N" >&2
  exit 1
}
hint() { printf '    %s%s%s\n' "$D" "$*" "$N"; }

# 交互：通过管道运行（curl | bash）时 stdin 是脚本本身，问答从 /dev/tty 读
TTY=''
if [ "${YANXIE_YES:-0}" != 1 ] && { : </dev/tty; } 2>/dev/null; then TTY=/dev/tty; fi
ask() { # ask 变量名 "问题" 默认值
  local __var=$1 __q=$2 __def=${3:-} __ans=''
  if [ -n "$TTY" ]; then
    if [ -n "$__def" ]; then printf '    %s %s[%s]%s: ' "$__q" "$D" "$__def" "$N" >/dev/tty
    else printf '    %s: ' "$__q" >/dev/tty; fi
    IFS= read -r __ans </dev/tty || true
  fi
  [ -n "$__ans" ] || __ans=$__def
  printf -v "$__var" '%s' "$__ans"
}
ask_secret() { # 输入不回显
  local __var=$1 __q=$2 __ans=''
  if [ -n "$TTY" ]; then
    printf '    %s: ' "$__q" >/dev/tty
    IFS= read -rs __ans </dev/tty || true
    printf '\n' >/dev/tty
  fi
  printf -v "$__var" '%s' "$__ans"
}
yes_no() { # yes_no "问题" y|n → 返回 0 表示是
  local __a
  ask __a "$1 (y/n)" "$2"
  case "$__a" in y | Y | yes | YES | 是) return 0 ;; *) return 1 ;; esac
}
rand_hex() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex "$1"
  else head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; fi
}
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
env_get() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 | tr -d "\"'" || true; }

# ---------- 定位安装目录 ----------
locate_repo() {
  local here
  here=$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)
  if [ -f "$here/docker-compose.yml" ] && [ -f "$here/install.sh" ]; then
    APP_DIR=$here
  elif [ -f ./docker-compose.yml ] && [ -f ./install.sh ]; then
    APP_DIR=$(pwd)
  else
    APP_DIR=${YANXIE_DIR:-$HOME/yanxie}
  fi
}

compose() {
  local project=${COMPOSE_PROJECT_NAME:-$(env_get COMPOSE_PROJECT_NAME)}
  project=${project:-yanxie}
  if [ -n "${CREDENTIAL_KEYRING_FILE:-}" ]; then
    local files=(-f docker-compose.yml)
    [ ! -f docker-compose.override.yml ] || files+=(-f docker-compose.override.yml)
    docker compose -p "$project" "${files[@]}" -f deploy/compose.credentials.yml "$@"
  else
    docker compose -p "$project" "$@"
  fi
}

setup_security() {
  ENV_FILE="$APP_DIR/.env"
  . "$APP_DIR/deploy/security.sh"
  security_configure
}

check_docker() {
  step "检查 Docker"
  if ! command -v docker >/dev/null 2>&1; then
    case "$(uname -s)" in
      Linux)
        warn "这台机器还没有 Docker。"
        if yes_no "现在用 Docker 官方脚本安装 Docker（需要 sudo）？" y; then
          curl -fsSL https://get.docker.com | sh || die "Docker 安装失败。可参考 https://docs.docker.com/engine/install/ 手动安装后重跑本脚本。"
          command -v systemctl >/dev/null 2>&1 && sudo systemctl enable --now docker >/dev/null 2>&1 || true
          if [ "$(id -u)" != 0 ]; then
            sudo usermod -aG docker "$USER" 2>/dev/null || true
            warn "已把 $USER 加入 docker 组。请重新登录一次终端，再运行本脚本。"
            exit 0
          fi
        else
          die "需要 Docker。安装说明：https://docs.docker.com/engine/install/"
        fi
        ;;
      Darwin) die "需要 Docker Desktop：https://www.docker.com/products/docker-desktop/ ，装好并启动后重跑本脚本。" ;;
      *) die "需要 Docker Desktop：https://www.docker.com/products/docker-desktop/ ，装好并启动后在 Git Bash 或 WSL 里重跑本脚本。" ;;
    esac
  fi
  if ! docker info >/dev/null 2>&1; then
    if [ "$(uname -s)" = Linux ] && sudo -n docker info >/dev/null 2>&1; then
      die "当前用户没有权限访问 Docker。用 sudo 运行本脚本，或执行 sudo usermod -aG docker \$USER 后重新登录。"
    fi
    die "Docker 没有在运行。请先启动 Docker（Docker Desktop 或 sudo systemctl start docker），再重跑本脚本。"
  fi
  docker compose version >/dev/null 2>&1 || die "缺少 Docker Compose v2 插件（docker compose）。Linux 上执行：sudo apt-get install docker-compose-plugin"
  ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null)，Compose $(docker compose version --short 2>/dev/null)"

  MEM_MB=$(($(docker info --format '{{.MemTotal}}' 2>/dev/null || echo 0) / 1024 / 1024))
  CPUS=$(docker info --format '{{.NCPU}}' 2>/dev/null || echo '?')
  ok "Docker 可用资源：${CPUS} 核 CPU，$((MEM_MB / 1024)) GB 内存"
  if [ "$MEM_MB" -gt 0 ] && [ "$MEM_MB" -lt 3500 ]; then
    warn "内存不足 4 GB，构建前端时可能失败。建议至少 4 GB（轻量模式），完整模式 8 GB。"
  fi
  local free_gb
  free_gb=$(df -Pk "${APP_DIR%/*}" 2>/dev/null | awk 'NR==2 {print int($4/1024/1024)}')
  if [ -n "$free_gb" ] && [ "$free_gb" -lt 15 ]; then
    warn "磁盘只剩约 ${free_gb} GB，镜像与数据大约需要 15 GB。"
  fi
}

fetch_code() {
  step "获取代码"
  if [ -f "$APP_DIR/docker-compose.yml" ]; then
    if [ -d "$APP_DIR/.git" ] && [ "${YANXIE_SKIP_PULL:-0}" != 1 ] && git -C "$APP_DIR" remote get-url origin >/dev/null 2>&1; then
      if [ -n "$(git -C "$APP_DIR" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
        warn "$APP_DIR 有本地改动，跳过拉取最新代码。"
      elif git -C "$APP_DIR" pull -q --ff-only 2>/dev/null; then
        ok "已更新到最新代码（$(git -C "$APP_DIR" rev-parse --short HEAD)）"
      else
        warn "拉取最新代码失败（网络或分支问题），继续用当前代码。"
      fi
    else
      ok "使用 $APP_DIR 里的代码"
    fi
    return
  fi
  info "下载到 $APP_DIR"
  if command -v git >/dev/null 2>&1; then
    git clone -q --depth 1 -b "$YANXIE_BRANCH" "$YANXIE_REPO" "$APP_DIR" \
      || die "克隆 $YANXIE_REPO 失败。网络不通时可设 YANXIE_REPO=<镜像地址> 重试。"
  else
    local tarball=${YANXIE_REPO%.git}/archive/refs/heads/$YANXIE_BRANCH.tar.gz
    mkdir -p "$APP_DIR"
    curl -fsSL "$tarball" | tar -xz -C "$APP_DIR" --strip-components 1 || die "下载 $tarball 失败。"
  fi
  ok "代码已就绪"
}

# ---------- 配置向导 ----------
configure() {
  step "配置（直接回车用默认值）"
  LAN_IP=$( (hostname -I 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || true) | awk '{print $1}')

  [ -n "${YANXIE_SECURITY:-}" ] || ask YANXIE_SECURITY "保护档位 standard / protected" standard
  case "$YANXIE_SECURITY" in standard | protected) ;; *) die "保护档位必须是 standard 或 protected" ;; esac
  [ -n "${YANXIE_BACKUP_RECIPIENT:-}" ] || ask YANXIE_BACKUP_RECIPIENT "离机生成的 age 备份公钥（标准档可稍后填写）" ""
  if [ "$YANXIE_SECURITY" = protected ]; then
    YANXIE_ACCESS=${YANXIE_ACCESS:-domain}
    [ "$YANXIE_ACCESS" = domain ] || die "保护档必须使用域名和 HTTPS"
    [ -n "${CREDENTIAL_KEYRING_FILE:-}" ] || ask CREDENTIAL_KEYRING_FILE "宿主机密钥环绝对路径" ""
    [ -n "${TRUSTED_PROCESSOR_BASE_URL:-}" ] || ask TRUSTED_PROCESSOR_BASE_URL "经你批准可接收原文的 HTTPS 处理端点（可空）" ""
    if [ -n "${TRUSTED_PROCESSOR_BASE_URL:-}" ]; then
      [ -n "${TRUSTED_PROCESSOR_MODEL:-}" ] || ask TRUSTED_PROCESSOR_MODEL "受信处理端点的模型名" ""
      [ -n "${TRUSTED_PROCESSOR_API_KEY:-}" ] || ask_secret TRUSTED_PROCESSOR_API_KEY "受信处理端点的 API Key（输入不显示）"
    fi
  fi

  printf '\n    %s1. 大模型%s\n' "$B" "$N"
  if [ "$YANXIE_SECURITY" = standard ]; then
    hint "研协的 agent 默认用 DeepSeek。没有 key 可以先跳过，装好后在「设置 → 模型」里添加兼容服务。"
    if [ -z "${LLM_API_KEY:-}" ]; then ask_secret LLM_API_KEY "DeepSeek API Key（输入不显示，回车跳过）"; fi
  else
    hint "普通云端顾问接收脱敏内容。组内模型和获准接收原文的端点可按需配置。"
    if [ -z "${LLM_API_KEY:-}" ]; then ask_secret LLM_API_KEY "普通云端顾问 API Key（输入不显示，回车跳过）"; fi
  fi
  if [ -n "${LLM_API_KEY:-}" ]; then ok "已填写 API Key"; fi

  printf '\n    %s2. 管理员%s\n' "$B" "$N"
  hint "用这个邮箱注册的账号自动成为平台管理员（可进后台、不扣积分）。注册对所有人开放。"
  if [ -z "${ADMIN_EMAIL:-}" ]; then ask ADMIN_EMAIL "管理员邮箱（回车跳过）" ""; fi

  printf '\n    %s3. 访问方式%s\n' "$B" "$N"
  info "1) 只在这台电脑上用           http://localhost:端口"
  info "2) 局域网 / 服务器 IP 访问     http://${LAN_IP:-本机IP}:端口（同一网络的同事都能打开）"
  info "3) 绑定域名并自动开启 HTTPS    https://你的域名（域名 A 记录先指向本机，80/443 端口要空着）"
  local choice
  case "${YANXIE_ACCESS:-}" in local) choice=1 ;; lan) choice=2 ;; domain) choice=3 ;; *) ask choice "选择 1 / 2 / 3" 1 ;; esac
  case "$choice" in
    2) ACCESS=lan ;;
    3) ACCESS=domain ;;
    *) ACCESS=local ;;
  esac
  if [ "$ACCESS" = lan ]; then
    [ -n "${PUBLIC_HOST:-}" ] || ask PUBLIC_HOST "别人用来访问的 IP 或主机名" "${LAN_IP:-localhost}"
  fi
  if [ "$ACCESS" = domain ]; then
    [ -n "${DOMAIN:-}" ] || ask DOMAIN "域名（例如 lab.example.com）" ""
    [ -n "${DOMAIN:-}" ] || die "选择了域名方式但没有填域名。"
    if port_busy 80 || port_busy 443; then
      die "80 或 443 端口已被占用（可能已有 Nginx / Caddy）。请先停掉它们，或改选 2，再用现有的反向代理转发到研协端口。"
    fi
  fi

  APP_PORT=${APP_PORT:-8787}
  while port_busy "$APP_PORT"; do
    warn "端口 $APP_PORT 已被占用，改用 $((APP_PORT + 1))"
    APP_PORT=$((APP_PORT + 1))
  done

  printf '\n    %s4. 规模%s\n' "$B" "$N"
  hint "完整模式带论文版面解析（GROBID，常驻约 3 GB 内存）；轻量模式不跑它，论文按逐页纯文本处理，其他功能不变。"
  local def_lite=n
  [ "${MEM_MB:-0}" -gt 0 ] && [ "${MEM_MB:-0}" -lt 7500 ] && def_lite=y
  if [ -n "${YANXIE_LITE:-}" ]; then LITE=$YANXIE_LITE
  elif yes_no "用轻量模式？（这台机器 $((${MEM_MB:-0} / 1024)) GB 内存）" "$def_lite"; then LITE=1
  else LITE=0; fi

  printf '\n    %s5. 算力分布与本地模型（可选）%s\n' "$B" "$N"
  hint "开启算力网络后，成员可以把自己的电脑、实验室服务器接进来：轻任务就近在本地跑，重计算分到合适的节点。"
  if [ -n "${YANXIE_COMPUTE:-}" ]; then COMPUTE=$YANXIE_COMPUTE
  elif yes_no "开启算力网络？" y; then COMPUTE=1
  else COMPUTE=0; fi
  hint "本机若已有 OpenAI 兼容的本地模型服务（Ollama、LM Studio、OpenVINO Model Server），润色 / 翻译 / 总结会优先在本地跑，不可用时自动回到云端。"
  if [ -z "${LOCAL_LLM_BASE_URL:-}" ] && yes_no "接入本机模型服务？" n; then
    info "容器里访问本机用 host.docker.internal，例如 Ollama：http://host.docker.internal:11434/v1"
    ask LOCAL_LLM_BASE_URL "本地模型地址" "http://host.docker.internal:11434/v1"
    ask LOCAL_LLM_MODEL "模型名" "qwen3:4b"
  fi

  if [ "${YANXIE_KERNEL:-}" = 0 ]; then KERNEL=0
  elif [ "${YANXIE_KERNEL:-}" = 1 ]; then KERNEL=1
  else
    printf '\n    %s6. Notebook 计算环境%s\n' "$B" "$N"
    hint "Notebook 和 agent 跑代码用的隔离 Python 环境（numpy / pandas / scikit-learn 等），首次构建约 5–15 分钟、占 3 GB 左右磁盘。"
    if yes_no "现在构建？（不构建也能用其他功能，之后重跑本脚本可补上）" y; then KERNEL=1; else KERNEL=0; fi
  fi
}

write_env() {
  step "生成配置文件"
  local url pg_pw session_secret
  case "$ACCESS" in
    domain) url="https://$DOMAIN" ;;
    lan) url="http://${PUBLIC_HOST:-${LAN_IP:-localhost}}:$APP_PORT" ;;
    *) url="http://localhost:$APP_PORT" ;;
  esac
  pg_pw=${old_pg:-$(rand_hex 24)}
  session_secret=${old_session:-$(rand_hex 32)}
  local bind=127.0.0.1
  [ "$ACCESS" = lan ] && bind=0.0.0.0
  umask 077
  cat >.env <<EOF
# 研协配置（install.sh 生成）。只在这台机器上，不要提交到仓库。改完执行 bash install.sh update 生效。
COMPOSE_PROJECT_NAME=yanxie
NODE_ENV=production
# 访问地址
APP_BIND=$bind
APP_PORT=$APP_PORT
PUBLIC_URL=$url
DOMAIN=${DOMAIN:-}
# 随机生成的密钥与数据库密码
SESSION_SECRET=$session_secret
SEARXNG_SECRET=$(rand_hex 32)
POSTGRES_USER=srh
POSTGRES_DB=srh
POSTGRES_PASSWORD=$pg_pw
DB_AUTO_MIGRATE=true
# 平台管理员（逗号分隔）
ADMIN_EMAILS=${ADMIN_EMAIL:-}
# 云端大模型（DeepSeek；也可在「设置 → 模型」里添加其他服务）
LLM_BASE_URL=${LLM_BASE_URL:-https://api.deepseek.com}
LLM_API_KEY=${LLM_API_KEY:-}
LLM_MODEL=${LLM_MODEL:-deepseek-chat}
LLM_MODEL_REASONING=${LLM_MODEL_REASONING:-deepseek-reasoner}
ADVISOR_VISION_MODEL=${ADVISOR_VISION_MODEL:-}
# 本机模型（可选，OpenAI 兼容；填了才启用，不可用时自动回到云端）
LOCAL_LLM_BASE_URL=${LOCAL_LLM_BASE_URL:-}
LOCAL_LLM_MODEL=${LOCAL_LLM_MODEL:-}
LOCAL_VISION_MODEL=${LOCAL_VISION_MODEL:-}
# 算力网络：成员把自己的电脑 / 服务器接成算力节点
COMPUTE_NODES_ENABLED=$([ "$COMPUTE" = 1 ] && echo true || echo false)
# 自部署默认不开计费、充值、群通知、云主机租用（需要相应的服务商账号，见 .env.example）
BILLING_ENABLED=false
NOTIFY_ENABLED=false
# Notebook 计算环境
KERNEL_ENVS=general
# 安装选项（install.sh 读）
YANXIE_LITE=$LITE
YANXIE_ACCESS=$ACCESS
YANXIE_SECURITY=$YANXIE_SECURITY
YANXIE_BACKUP_RECIPIENT=${YANXIE_BACKUP_RECIPIENT:-}
CREDENTIAL_KEYRING_FILE=${CREDENTIAL_KEYRING_FILE:-}
TRUSTED_PROCESSOR_BASE_URL=${TRUSTED_PROCESSOR_BASE_URL:-}
TRUSTED_PROCESSOR_MODEL=${TRUSTED_PROCESSOR_MODEL:-}
TRUSTED_PROCESSOR_API_KEY=${TRUSTED_PROCESSOR_API_KEY:-}
PROTECTED_PDF_CALLBACK_URL=${PROTECTED_PDF_CALLBACK_URL:-http://app:8787/api/v1/internal/pdf-engine}
EOF
  umask 022
  ok ".env 已生成（权限 600）"
}

write_override() {
  # docker-compose.override.yml 由 compose 自动叠加；只放本机安装选项，不进仓库
  local lite access
  lite=$(env_get YANXIE_LITE)
  access=$(env_get YANXIE_ACCESS)
  {
    echo "# install.sh 按安装选项生成，会被重写；自定义改动请放 docker-compose.local.yml 并自行 -f 引用"
    echo "services:"
    echo "  app:"
    echo "    extra_hosts:"
    echo "      - 'host.docker.internal:host-gateway'"
    if [ "$lite" = 1 ]; then
      echo "  grobid:"
      echo "    profiles: ['grobid']"
    fi
    if [ "$access" = domain ]; then
      cat <<'EOF'
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    command: ['caddy', 'reverse-proxy', '--from', '${DOMAIN}', '--to', 'app:8787']
    depends_on: [app]
    ports:
      - '80:80'
      - '443:443'
    volumes:
      - caddy-data:/data
      - caddy-config:/config
volumes:
  caddy-data:
  caddy-config:
EOF
    fi
  } >docker-compose.override.yml
}

# 已有数据的升级和 install.sh backup 都要先写加密恢复点，需要 age 公钥 YANXIE_BACKUP_RECIPIENT。
# 自部署还没配置时：本机有 age 就生成一对密钥，公钥写进 .env，私钥放 .data/backup-identity.txt（600），
# 并提醒尽快移到别的设备保管；没有 age 就说明怎么安装。全新安装（还没有数据）不会走到这里。
ensure_backup_recipient() {
  YANXIE_BACKUP_RECIPIENT=${YANXIE_BACKUP_RECIPIENT:-$(env_get YANXIE_BACKUP_RECIPIENT)}
  [ -z "$YANXIE_BACKUP_RECIPIENT" ] || return 0
  if ! command -v age >/dev/null 2>&1 || ! command -v age-keygen >/dev/null 2>&1; then
    die "已有数据，升级前要先保存加密恢复点，需要 age：Ubuntu/Debian 执行 apt install age，macOS 执行 brew install age，然后重跑本命令。也可以在 .env 填离机生成的公钥 YANXIE_BACKUP_RECIPIENT（见 deploy/README.md「备份与恢复」）。"
  fi
  local identity="$APP_DIR/.data/backup-identity.txt" pub
  mkdir -p "$APP_DIR/.data"
  if [ ! -f "$identity" ]; then
    (umask 077 && age-keygen -o "$identity" 2>/dev/null) || die "生成 age 备份密钥失败"
  fi
  pub=$(age-keygen -y "$identity") || die "读取 age 公钥失败：$identity"
  YANXIE_BACKUP_RECIPIENT=$pub
  export YANXIE_BACKUP_RECIPIENT
  if grep -q '^YANXIE_BACKUP_RECIPIENT=' .env; then
    sed -i.tmp "s|^YANXIE_BACKUP_RECIPIENT=.*|YANXIE_BACKUP_RECIPIENT=$pub|" .env && rm -f .env.tmp
  else
    printf '\nYANXIE_BACKUP_RECIPIENT=%s\n' "$pub" >>.env
  fi
  warn "已在本机生成备份密钥：公钥已写入 .env，私钥在 $identity"
  warn "恢复备份必须用这把私钥。请尽快复制到另一台设备保管，再从这台机器上删掉（留在本机时，备份只防误删，不防机器被入侵）。"
}

build_and_start() {
  local project
  project=${COMPOSE_PROJECT_NAME:-$(env_get COMPOSE_PROJECT_NAME)}
  project=${project:-yanxie}
  deployment_check_database "$project"
  if [ "$DEPLOYMENT_HAS_DATA" = 1 ]; then
    ensure_backup_recipient
    security_check_recipient
  fi

  step "构建镜像（第一次需要 10–20 分钟，之后有缓存会快很多）"
  BUILD_SHA=$(git rev-parse --short HEAD 2>/dev/null || echo '')
  export BUILD_SHA
  compose build || die "镜像构建失败。网络问题最常见：重跑本脚本会接着用缓存继续；内存不足时关掉其他程序或给 Docker 分配更多内存。"
  ok "应用镜像已构建"

  if [ "${KERNEL:-1}" = 1 ] && [ -f deploy/kernel/build-env.sh ]; then
    step "构建 Notebook 计算环境（含自检）"
    local envs
    envs=$(env_get KERNEL_ENVS); envs=${envs:-general}
    for e in $envs; do
      if KERNEL_IMAGE_PREFIX=srh-kernel bash deploy/kernel/build-env.sh "$e" >/tmp/yanxie-kernel-$e.log 2>&1; then
        ok "计算环境 $e 已就绪"
      else
        warn "计算环境 $e 构建失败（日志 /tmp/yanxie-kernel-$e.log），Notebook 暂不可用，其他功能不受影响"
      fi
    done
  fi

  if [ "$DEPLOYMENT_HAS_DATA" = 1 ]; then
    compose up -d --no-recreate --wait db
    step "保存升级前加密恢复点"
    COMPOSE_PROJECT_NAME="$project" APP_ROOT="$APP_DIR" YANXIE_BACKUP_DIR="$APP_DIR/.data/backups" YANXIE_OPERATION_LOCKED=1 \
      YANXIE_STORAGE_VOLUME="${COMPOSE_STORAGE_VOLUME:-}" \
      bash deploy/backup.sh --hold || die "备份失败，升级已停止。请检查旧实例的数据库和 age 公钥。"
  fi

  step "启动服务"
  DEPLOYMENT_STARTED=1
  if [ -n "$CREDENTIAL_KEYRING_FILE" ]; then compose rm -f app; fi
  compose up -d --remove-orphans || die "启动失败，查看日志：docker compose logs --tail 100"
  local port i
  port=$(env_get APP_PORT); port=${port:-8787}
  printf '    等待应用就绪'
  for i in $(seq 1 100); do
    if curl -fs -o /dev/null "http://127.0.0.1:$port/api/health"; then
      printf '\n'
      if [ "$YANXIE_SECURITY" = protected ]; then
        printf '    等待公开 HTTPS 入口就绪\n'
        if ! security_public_health 2>/dev/null; then
          sleep 3
          continue
        fi
        security_check_http
      fi
      ok "应用已就绪"
      DEPLOYMENT_STARTED=0
      return 0
    fi
    printf '.'
    sleep 3
  done
  printf '\n'
  compose ps
  if [ "$YANXIE_SECURITY" = standard ]; then compose logs --tail 60 app || true; fi
  die "应用 5 分钟内没有就绪，上面是最近的日志。修好后重跑 bash install.sh 即可。"
}

firewall() {
  # Linux 上给 Notebook 内核网络加防火墙（内核不能主动连 app 与宿主机）；需要 root，其他系统跳过
  [ "$(uname -s)" = Linux ] && [ -f deploy/kernel-firewall.sh ] || return 0
  if [ "$(id -u)" = 0 ]; then
    bash deploy/kernel-firewall.sh >/dev/null 2>&1 && ok "Notebook 内核防火墙已安装" || warn "内核防火墙没装上，可稍后执行 sudo bash deploy/kernel-firewall.sh"
  elif sudo -n true 2>/dev/null; then
    sudo bash deploy/kernel-firewall.sh >/dev/null 2>&1 && ok "Notebook 内核防火墙已安装" || true
  else
    hint "建议执行一次 sudo bash deploy/kernel-firewall.sh，收紧 Notebook 内核的网络（多人共用服务器时）。"
  fi
}

summary() {
  local url admin
  url=$(env_get PUBLIC_URL); admin=$(env_get ADMIN_EMAILS)
  printf '\n%s%s研协已经运行起来了%s\n\n' "$B" "$G" "$N"
  printf '    打开   %s%s%s\n' "$B" "$url" "$N"
  if [ -n "$admin" ]; then
    printf '    下一步 用 %s 注册，这个账号就是管理员\n' "$admin"
  else
    printf '    下一步 注册第一个账号；想设管理员时把邮箱写进 .env 的 ADMIN_EMAILS，再执行 bash install.sh update\n'
  fi
  if [ "$YANXIE_SECURITY" = standard ] && ! grep -q '^LLM_API_KEY=.' .env; then
    printf '    %s模型%s   还没配置：登录后在「设置 → 模型」添加，或把 key 填进 .env 的 LLM_API_KEY\n' "$Y" "$N"
  fi
  if [ -z "$YANXIE_BACKUP_RECIPIENT" ]; then
    warn "备份及有数据的升级需要 age 公钥 YANXIE_BACKUP_RECIPIENT：可填离机生成的公钥；不填时装好 age 后，第一次 backup / update 会在本机生成一对（私钥请移到别的设备保管）。"
  fi
  printf '\n    %s常用命令（在 %s 里执行）%s\n' "$D" "$APP_DIR" "$N"
  printf '    bash install.sh status     查看状态\n'
  printf '    bash install.sh logs       查看日志\n'
  printf '    bash install.sh update     更新到最新版本（数据保留）\n'
  printf '    bash install.sh backup     保存加密恢复点\n'
  printf '    bash install.sh stop       停止      bash install.sh start   启动\n\n'
}

do_install() {
  printf '%s研协 · 一键安装%s  %s科研团队的多人 AI 协作平台%s\n' "$B" "$N" "$D" "$N"
  locate_repo
  check_docker
  fetch_code
  cd "$APP_DIR"
  . "$APP_DIR/deploy/security.sh"
  security_acquire_lock "$APP_DIR"
  DEPLOYMENT_STARTED=0
  install_cleanup() {
    local result=$?
    if [ "$result" -ne 0 ] && [ "$DEPLOYMENT_STARTED" = 1 ]; then
      compose stop app >/dev/null 2>&1 || warn "请手动停止本次启动的应用"
    fi
    security_release_lock
  }
  trap install_cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if [ -f .env ] && [ "${YANXIE_RECONFIGURE:-0}" != 1 ]; then
    step "沿用已有配置"
    ok "$APP_DIR/.env（重新配置：YANXIE_RECONFIGURE=1 bash install.sh）"
    grep -q '^COMPOSE_PROJECT_NAME=' .env || printf '\nCOMPOSE_PROJECT_NAME=yanxie\n' >>.env
  else
    if [ -f .env ]; then cp .env ".env.bak.$(date +%Y%m%d%H%M%S)"; warn "旧配置已备份为 .env.bak.*；数据库密码沿用旧值"; fi
    local old_pg old_session
    old_pg=$(env_get POSTGRES_PASSWORD)
    old_session=$(env_get SESSION_SECRET)
    configure
    write_env
  fi
  setup_security
  if [ "$YANXIE_SECURITY" = protected ]; then
    [ "$(env_get YANXIE_ACCESS)" = domain ] || die "保护档必须配置域名和 HTTPS"
    [ "$PUBLIC_URL" = "https://$(env_get DOMAIN)" ] || die "保护档公开地址必须与域名配置一致"
  fi
  if [ "$YANXIE_SECURITY" = protected ] || [ -n "$CREDENTIAL_KEYRING_FILE" ]; then security_preflight; fi
  if [ -n "$YANXIE_BACKUP_RECIPIENT" ]; then security_check_recipient; fi
  write_override
  if command -v python3 >/dev/null 2>&1; then security_check_compose compose; fi
  build_and_start
  firewall
  summary
}

lock_installation() {
  setup_security
  security_acquire_lock "$APP_DIR"
  trap security_release_lock EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

main() {
  case "$CMD" in
    install | update) do_install ;;
    status) locate_repo; cd "$APP_DIR"; compose ps ;;
    logs) locate_repo; cd "$APP_DIR"; compose logs -f --tail 100 "${@:2}" ;;
    stop) locate_repo; cd "$APP_DIR"; lock_installation; compose stop ;;
    start)
      locate_repo; cd "$APP_DIR"; lock_installation
      if [ "$YANXIE_SECURITY" = protected ] || [ -n "$CREDENTIAL_KEYRING_FILE" ]; then
        security_preflight
        security_check_compose compose
      fi
      if command -v python3 >/dev/null 2>&1; then security_check_existing_app compose; fi
      compose start
      if [ "$YANXIE_SECURITY" = protected ]; then
        for _ in $(seq 1 30); do
          if security_public_health 2>/dev/null; then break; fi
          sleep 3
        done
        if ! security_public_health; then
          compose stop app
          die "公开 HTTPS 入口校验失败，应用已停止"
        fi
        (security_check_http) || { compose stop app; exit 1; }
      fi
      ;;
    backup)
      locate_repo; cd "$APP_DIR"
      ensure_backup_recipient
      COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$(env_get COMPOSE_PROJECT_NAME)}" APP_ROOT="$APP_DIR" \
        YANXIE_BACKUP_DIR="$APP_DIR/.data/backups" bash deploy/backup.sh
      ;;
    uninstall)
      locate_repo; cd "$APP_DIR"; lock_installation
      warn "将停止并删除研协的容器。"
      if yes_no "同时删除所有数据（数据库、上传文件）？这一步无法撤销" n; then compose down -v
      else compose down; ok "容器已删除，数据卷保留（重跑 install.sh 可恢复）"; fi
      ;;
    help | -h | --help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//' ;;
    *) die "不认识的命令：$CMD（可用：install update status logs stop start backup uninstall help）" ;;
  esac
}
main "$@"
