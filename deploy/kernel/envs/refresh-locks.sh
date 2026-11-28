#!/usr/bin/env bash
# 重新生成 Python 依赖锁（升级版本时用；平时不动，镜像每次构建装的都是同样的版本）。
# 需要 uv（https://docs.astral.sh/uv/）。锁按内核镜像的平台解析：Linux x86_64、Python 3.12。
#   bash deploy/kernel/envs/refresh-locks.sh            全部环境
#   bash deploy/kernel/envs/refresh-locks.sh social     只重锁一个（仍以 base.lock 为约束）
# 改完后跑 node deploy/kernel/envs/gen-manifest.mjs，更新服务端的包清单；系统包版本在 ../apt.lock 和 r/apt.lock 手工维护。
set -euo pipefail
cd "$(dirname "$0")"
PLAT=(--python-version 3.12 --python-platform x86_64-manylinux_2_28 --no-header --annotation-style line)
envs=("$@")
if [ ${#envs[@]} -eq 0 ]; then
  uv pip compile base.in "${PLAT[@]}" -o base.lock
  envs=($(ls -d */ | tr -d /))
fi
for e in "${envs[@]}"; do
  extra=()
  [ -f "$e/uv-args" ] && read -r -a extra < "$e/uv-args"
  (cd "$e" && uv pip compile requirements.in "${PLAT[@]}" "${extra[@]}" -o requirements.lock)
done
