#!/usr/bin/env bash
# 构建一个 Notebook 计算环境镜像，并把自检报告打进镜像标签。
#
#   bash deploy/kernel/build-env.sh <环境> [<环境>…]       例：build-env.sh general social
#   KERNEL_IMAGE_PREFIX=srh-kernel（默认）→ 镜像 srh-kernel-<环境>:latest
#
# 步骤：docker build（最后一步就是自检，失败则整个构建失败、旧镜像原样保留）
#       → 从候选镜像里取出 /opt/srh/report/env-report.json
#       → gzip + base64 写进标签 srh.env.report，连同构建耗时打成 :latest
# 服务端读这个标签，在「计算环境」里显示「已自检 · 日期」、自检项目、自检出的图和完整包清单。
set -euo pipefail

PREFIX=${KERNEL_IMAGE_PREFIX:-srh-kernel}
DIR=$(cd "$(dirname "$0")" && pwd)
[ $# -ge 1 ] || { echo "用法：$0 <环境> [<环境>…]（可选：$(ls "$DIR/envs" | grep -v '\.' | tr '\n' ' ')）" >&2; exit 2; }

for ENV_ID in "$@"; do
  [ -d "$DIR/envs/$ENV_ID" ] || { echo "没有这个环境：$ENV_ID" >&2; exit 2; }
  img="$PREFIX-$ENV_ID"
  start=$(date +%s)
  echo "[build-env] 构建 $img（含自检）"
  docker build ${DOCKER_BUILD_FLAGS:-} --build-arg ENV="$ENV_ID" -t "$img:candidate" "$DIR"
  report=$(docker run --rm --network none --entrypoint cat "$img:candidate" /opt/srh/report/env-report.json)
  secs=$(( $(date +%s) - start ))
  b64=$(printf '%s' "$report" | gzip -9 | base64 | tr -d '\n')
  printf 'FROM %s\n' "$img:candidate" | docker build -q \
    --label "srh.env=$ENV_ID" \
    --label "srh.env.report=$b64" \
    --label "srh.env.buildSeconds=$secs" \
    -t "$img:latest" - >/dev/null
  docker rmi "$img:candidate" >/dev/null
  size=$(docker image inspect -f '{{.Size}}' "$img:latest")
  echo "[build-env] $img:latest 完成：自检通过，用时 ${secs}s，镜像 $((size / 1024 / 1024)) MB（与其他环境共用的层只占一份磁盘）"
done
