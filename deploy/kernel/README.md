# Notebook 内核镜像：计算环境

每本 Notebook 选一个计算环境，每个环境一个镜像 `srh-kernel-<环境>:latest`（前缀由 `KERNEL_IMAGE_PREFIX` 决定）。
所有环境用同一个 `Dockerfile`，共用底层只存一份。

| 环境 | 说明 |
| --- | --- |
| `general` | 通用数据科学（numpy、pandas、scipy、matplotlib、seaborn、scikit-learn、statsmodels、sympy） |
| `social` | 社会科学定量（linearmodels、pingouin、semopy、factor-analyzer、lifelines、pyreadstat、scikit-posthocs） |
| `text` | 中文文本与社会网络（jieba、snownlp、gensim、nltk + 语料、networkx、igraph、wordcloud） |
| `bio` | 生命医学（scanpy、anndata、pydeseq2、biopython、lifelines） |
| `chem` | 化学与材料（rdkit、ase、pymatgen、pyscf、mdanalysis） |
| `ml` | 机器学习（torch CPU、transformers、xgboost、lightgbm） |
| `r` | R 统计（IRkernel；lme4、plm、lavaan、psych、ggplot2 等，全部来自 Debian 官方二进制包） |

## 目录

```
Dockerfile            所有环境共用；--build-arg ENV=<环境>
apt.lock              共用层的 apt 包（中文字体、tini），精确版本
build-env.sh          构建 + 自检 + 把自检报告写进镜像标签（部署脚本调用）
envs/base.in|lock     共用层的 Python 包
envs/<环境>/
  requirements.in     直接依赖（人写）
  requirements.lock   完整依赖闭包，精确版本（refresh-locks.sh 生成，不要手改）
  selftest.py         构建后自检：导入、小计算、中文出图
  apt.lock            （可选）环境自己的 apt 包，R 环境用
  uv-args             （可选）额外的 uv 参数，ml 用 PyTorch CPU 源
  post-install.sh     （可选）以 root 运行：NLTK 语料、注册 IRkernel
envs/refresh-locks.sh 重新解析锁文件
envs/gen-manifest.mjs 把锁文件转成服务端的包清单（apps/server/src/modules/notebooks/envs/manifest.generated.json）
selftest/             自检小框架
```

## 常用操作

```bash
# 构建一个或几个环境（构建失败或自检失败时旧镜像不变）
bash deploy/kernel/build-env.sh social text

# 改了 requirements.in 之后
bash deploy/kernel/envs/refresh-locks.sh social      # 不带参数 = 全部
node deploy/kernel/envs/gen-manifest.mjs              # 更新服务端包清单（测试会检查两者一致）

# 看某个镜像的自检报告
docker image inspect srh-kernel-social:latest \
  --format '{{ index .Config.Labels "srh.env.report" }}' | base64 -d | gunzip
```

部署时 `.env` 里的 `KERNEL_ENVS`（空格分隔，默认 `general`）决定构建哪些环境（`deploy/deploy.sh`）。
服务器上没有某个环境的镜像时，界面显示「服务器未安装」，选不了；通用环境在新镜像构建出来之前回退到旧的 `KERNEL_IMAGE`。

## 体积与构建时间

**实测**：2026-11-25 在开发机上用 uv 0.12.11 按 Linux x86_64 / Python 3.12 把每个锁文件装进独立目录，量解压后的大小。
镜像层按压缩前大小占磁盘，所以这就是镜像层的大致大小。

| 层 | 解压后大小 | 说明 |
| --- | --- | --- |
| `python:3.12-slim-trixie` | 约 120 MB | 估算：Docker Hub 上 amd64 压缩后 41 MB |
| 中文字体 + tini（apt） | 94 MB | Debian trixie 包的 Installed-Size（noto-cjk 89 MB） |
| 共用 Python 层（base.lock） | **524 MB** | 实测 |
| `general` | +102 MB | 实测 |
| `social` | +133 MB | 实测 |
| `text` | +212 MB | 实测，另加 NLTK 语料 85 MB（实测：解压后 51 MB + 下载器保留的 zip） |
| `bio` | +340 MB | 实测 |
| `chem` | +413 MB | 实测 |
| `ml` | +916 MB | 实测，其中 torch 717 MB |
| `r` | 约 +453 MB | 估算：Debian trixie 依赖闭包 295 个包的 Installed-Size 之和 |

一个环境的完整镜像 ≈ 740 MB 共用部分 + 它自己的增量；`docker images` 会把共用层算进每个镜像，但磁盘上只存一份。

| 部署哪些环境 | 磁盘占用（估算） |
| --- | --- |
| 只有 `general` | 约 0.84 GB |
| `general` + `social` + `text` | 约 1.3 GB |
| 全部 7 个 | 约 3.4 GB |

对比：现在生产上的 `srh-kernel:latest`（含 CPU 版 torch）是 2.72 GB（2026-11-25 在服务器上 `docker image ls` 看到的）。

**构建时间（估算）**：服务器 4 核，大部分时间花在下载 wheel 上。

| 环境 | 本机装包（实测，Windows，有缓存时更快） | 本机自检（实测） | 服务器构建（估算） |
| --- | --- | --- | --- |
| `general` | 14 s | 20 s | 约 4 分钟（首次，含共用层） |
| `social` | 50 s | 82 s | 约 5 分钟 |
| `text` | 171 s | 34 s | 约 5 分钟 |
| `bio` | 22 s | 137 s | 约 7 分钟 |
| `chem` | — | — | 约 7 分钟（PySCF 没有 Windows 版，本机没跑） |
| `ml` | 124 s | 466 s | 约 10 分钟 |
| `r` | — | — | 约 6 分钟（只能在 Linux 上构建） |

共用层第一次构建后会被缓存，之后每个环境只构建自己的层。镜像构建好以后，`build-env.sh` 打印实际用时和镜像大小，并写进镜像标签，界面上直接显示实测值。

## 磁盘计划

构建会留下 BuildKit 缓存。每次部署后建议清一次：

```bash
docker builder prune -f --filter until=168h    # 保留最近一周的缓存，加快下次构建
docker image prune -f --filter "label=srh.env" # deploy.sh 已经在做：删掉被替换的旧环境镜像
```

全部 7 个环境上线时，镜像约 3.4 GB，构建过程中候选镜像和旧镜像同时存在，峰值约再加一倍，建议预留 **10 GB**。
每个课题、每个用到的环境一个容器，容器本身不占额外磁盘（根文件系统只读），课题文件在数据卷里，和以前一样。

## 网络

构建时可以联网（PyPI、Debian、PyTorch 源、NLTK 语料）。**运行时内核只能访问 PyPI**（`deploy/pypi-proxy/` + `deploy/kernel-firewall.sh`），这个设计没有改。
所以 NLTK 语料、IRkernel、字体都在构建时装进镜像；R 环境不能 `install.packages()`。

参考了 [tsingyuai/scientify](https://github.com/tsingyuai/scientify)（MIT）：领域软件预装、锁版本、构建后自检。
