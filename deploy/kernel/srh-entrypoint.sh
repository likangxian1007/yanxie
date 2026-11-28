#!/bin/sh
# 内核容器入口：把研协的 IPython 启动脚本放进当前 IPYTHONDIR 的 profile_default/startup，再启动网关。
# 运行时根文件系统只读，IPYTHONDIR 在 /tmp（tmpfs，每次容器启动都是空的），所以每次启动都要复制。
set -e
dir="${IPYTHONDIR:-$HOME/.ipython}/profile_default/startup"
if mkdir -p "$dir" 2>/dev/null; then
  cp /usr/local/share/srh/ipython-startup/*.py "$dir"/ 2>/dev/null || true
fi
# pip 装到用户目录（课题数据卷，重启不丢）。同一课题的不同计算环境共用数据卷，
# 用户装的包按环境分开放，免得一个环境里 pip 升级的包盖掉另一个环境锁定的版本。
# 通用环境沿用原来的 ~/.local（之前装过的包不用重装）。
if [ -n "${SRH_ENV:-}" ] && [ "$SRH_ENV" != "general" ]; then
  export PYTHONUSERBASE="$HOME/.local/envs/$SRH_ENV"
  export PATH="$PYTHONUSERBASE/bin:$PATH"
  export R_LIBS_USER="$HOME/.local/envs/$SRH_ENV/R"
else
  export PATH="$HOME/.local/bin:$PATH"
fi
# 目录在 Python 启动前就要存在，否则第一次 pip install 后要重启内核才 import 得到
mkdir -p "$(python -m site --user-site)" 2>/dev/null || true
exec "$@"
