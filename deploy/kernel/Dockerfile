# syntax=docker/dockerfile:1
# Notebook 内核镜像（计算环境）：Jupyter Kernel Gateway + 某个领域的预装软件。
#
# 一个 Dockerfile 构建全部环境，用 --build-arg ENV=<环境> 选（envs/<环境>/）；正常用 build-env.sh 构建：
#   bash deploy/kernel/build-env.sh social        → 镜像 srh-kernel-social:latest（带自检报告标签）
#
# 层的顺序决定磁盘占用：系统包、中文字体、共用 Python 底层（envs/base.lock）、运行配置都在 ARG ENV 之前，
# 所有环境镜像共享这些层，磁盘上只存一份；之后才是各环境自己的包。
# 版本固定：基础镜像按 digest、系统包按精确版本（apt.lock）、Python 包按完整依赖锁（*.lock，uv pip compile 生成）。
# 构建的最后一步跑自检（envs/<环境>/selftest.py），任何一项失败构建就失败，坏镜像不会被打上标签。
#
# app 用 Docker Engine API 按「课题 × 环境」起容器，见 apps/server/src/modules/notebooks/kernel/host.ts。
# 容器运行时：只读根文件系统、cap-drop ALL、no-new-privileges、uid 1000、限 CPU/内存/pids、
# 只接入该课题自己的 internal 网络（没有外网、看不到数据库）；/home/jovyan/work 是课题数据卷。

# python:3.12-slim-trixie 按 digest 固定（Docker Hub 2026-11-24 的多架构清单）；
# 升级 Python 补丁版本或系统安全更新时改这里，再跑 envs/refresh-locks.sh 重新固定其余版本
ARG PYTHON_IMAGE=python:3.12-slim-trixie@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b
FROM ${PYTHON_IMAGE}

# 设成快照时间戳（如 20261121T000000Z）时，apt 走 snapshot.debian.org，旧版本下架后也能原样重建
ARG DEBIAN_SNAPSHOT=
ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    UV_NO_CACHE=1 \
    UV_SYSTEM_PYTHON=1 \
    PYTHONUNBUFFERED=1 \
    MPLBACKEND=module://matplotlib_inline.backend_inline

# ---- 共用层 1：系统包（中文字体 + tini 作为 PID 1）
COPY apt.lock /tmp/apt.lock
RUN if [ -n "$DEBIAN_SNAPSHOT" ]; then \
      sed -i "s#^URIs: .*#URIs: http://snapshot.debian.org/archive/debian/${DEBIAN_SNAPSHOT}#" /etc/apt/sources.list.d/debian.sources; \
    fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends $(grep -v '^#' /tmp/apt.lock) \
 && rm -rf /var/lib/apt/lists/* /tmp/apt.lock

# ---- 共用层 2：uv（比 pip 快几倍，装锁文件）+ 共用 Python 底层（内核网关 + numpy/pandas/scipy/matplotlib…）
RUN pip install uv==0.12.11
COPY envs/base.lock /tmp/base.lock
RUN uv pip install --no-deps -r /tmp/base.lock && rm /tmp/base.lock

# ---- 共用层 3：运行配置
# pip 只能经 pypi-proxy 访问 PyPI（app 注入 HTTP(S)_PROXY），默认装到 ~/.local（课题数据卷）
COPY pip.conf /etc/pip.conf
# matplotlib 默认用 Noto Sans CJK，负号正常显示；预热字体缓存到镜像里（运行时根目录只读）
COPY matplotlibrc /usr/local/etc/matplotlibrc
ENV MATPLOTLIBRC=/usr/local/etc/matplotlibrc \
    MPLCONFIGDIR=/opt/mplcache \
    FONT_PATH=/usr/share/fonts/truetype/wqy/wqy-microhei.ttc
RUN mkdir -p /opt/mplcache \
 && python -c "import matplotlib.font_manager as f; f._load_fontmanager(try_read_cache=False)" \
 && chmod -R a+rX /opt/mplcache
RUN useradd -m -u 1000 -g 100 -s /bin/bash jovyan \
 && mkdir -p /home/jovyan/work && chown 1000:100 /home/jovyan/work
# IPython 启动脚本（tqdm.auto 改用文本进度条，见 startup/00-srh-tqdm.py）。
# 运行时 IPYTHONDIR=/tmp/ipython 在 tmpfs 上、每次启动都是空的，由入口脚本复制进 profile_default/startup。
COPY startup/ /usr/local/share/srh/ipython-startup/
COPY srh-entrypoint.sh /usr/local/bin/srh-entrypoint.sh
COPY selftest/ /opt/srh/selftest/
RUN sed -i 's/\r$//' /usr/local/bin/srh-entrypoint.sh /usr/local/share/srh/ipython-startup/*.py \
 && chmod 755 /usr/local/bin/srh-entrypoint.sh \
 && chmod -R a+rX /usr/local/share/srh /opt/srh

# ---- 环境层：从这里开始每个环境不同
ARG ENV=general
ENV SRH_ENV=${ENV}
COPY envs/${ENV}/ /opt/srh/env/
# 系统包（R 环境：R 与 R 包的 Debian 二进制）
RUN if [ -f /opt/srh/env/apt.lock ]; then \
      apt-get update \
   && apt-get install -y --no-install-recommends $(grep -v '^#' /opt/srh/env/apt.lock) \
   && rm -rf /var/lib/apt/lists/*; \
    fi
# Python 包：完整依赖锁，--no-deps 保证装的就是锁里的版本（共用底层里已有的会跳过）
RUN uv pip install --no-deps $(cat /opt/srh/env/uv-args 2>/dev/null) -r /opt/srh/env/requirements.lock
# 构建期的额外准备（NLTK 语料、注册 R 内核等）
RUN if [ -f /opt/srh/env/post-install.sh ]; then sh /opt/srh/env/post-install.sh; fi \
 && chmod -R a+rX /opt/srh

# ---- 自检：以运行时同样的用户执行；失败则构建失败
RUN mkdir -p /opt/srh/report && chown 1000:100 /opt/srh/report
USER 1000:100
RUN HOME=/tmp IPYTHONDIR=/tmp/ipython JUPYTER_RUNTIME_DIR=/tmp/jupyter-runtime MPLBACKEND=Agg \
    SRH_SELFTEST_OUT=/opt/srh/report/env-report.json python /opt/srh/env/selftest.py

WORKDIR /home/jovyan/work
EXPOSE 8888

# KG_AUTH_TOKEN 由 app 在建容器时注入；运行时文件全部写 /tmp（tmpfs）
ENV KG_IP=0.0.0.0 \
    KG_PORT=8888 \
    JUPYTER_RUNTIME_DIR=/tmp/jupyter-runtime \
    JUPYTER_DATA_DIR=/tmp/jupyter-data \
    IPYTHONDIR=/tmp/ipython

ENTRYPOINT ["tini", "--", "/usr/local/bin/srh-entrypoint.sh"]
CMD ["jupyter", "kernelgateway", \
     "--KernelGatewayApp.api=kernel_gateway.jupyter_websocket", \
     "--JupyterWebsocketPersonality.list_kernels=True", \
     "--KernelGatewayApp.default_kernel_name=python3"]
