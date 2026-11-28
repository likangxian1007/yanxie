#!/usr/bin/env bash
# 研协算力节点安装检查（Linux / macOS）。用法：
#   bash tools/compute-node/install.sh --server https://研协地址 --token cnt_xxx [--llm http://127.0.0.1:8000/v3,qwen3-4b,GPU] [--start]
# 检查 Node.js 版本（>= 22），打印启动命令；加 --start 直接启动。节点程序没有依赖，不需要 npm install。
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
server="" token="" llm="" embedding="" start=0
while [ $# -gt 0 ]; do
  case "$1" in
    --server) server="$2"; shift 2 ;;
    --token) token="$2"; shift 2 ;;
    --llm) llm="$2"; shift 2 ;;
    --embedding) embedding="$2"; shift 2 ;;
    --start) start=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 1 ;;
  esac
done
if [ -z "$server" ] || [ -z "$token" ]; then
  echo "usage: install.sh --server <url> --token <node token> [--llm url,model,device] [--start]" >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install Node.js 22+ first (https://nodejs.org/ or your package manager)." >&2
  exit 1
fi
major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 22 ]; then
  echo "Node.js $major is too old; compute node needs Node.js 22+ (built-in WebSocket)." >&2
  exit 1
fi
export NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost"
args=("$here/index.mjs" --server "$server" --token "$token")
[ -n "$llm" ] && args+=(--llm "$llm")
[ -n "$embedding" ] && args+=(--embedding "$embedding")
echo "Start command:"
printf '  node'; printf ' %q' "${args[@]}"; echo
if [ "$start" = 1 ]; then exec node "${args[@]}"; fi
