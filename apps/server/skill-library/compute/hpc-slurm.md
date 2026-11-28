---
slug: hpc-slurm
name: HPC 集群与 Slurm 作业
nameEn: HPC clusters and Slurm jobs
summary: 编写 Slurm 作业脚本、合理申请资源、批量提交、断点续算与排查失败作业
summaryEn: Write Slurm job scripts, request resources sensibly, run arrays, checkpoint and debug failed jobs
description: 当课题要在高性能计算集群或实验室服务器上用 Slurm 提交训练、仿真或批量计算任务时加载：给出作业脚本模板、CPU、GPU、内存与时间的申请方法、作业数组与依赖、环境加载、断点续算、扩展性测试和失败作业排查。
category: compute
group: 计算资源
disciplines: [cs, eng, life]
stages: [execute]
version: 1
---

## 什么时候用

- 第一次在学校或超算中心集群上跑任务，需要写作业脚本。
- 要批量跑大量参数组合、seed 或算例。
- 作业经常排队很久、被杀掉或因内存不足失败。
- 要决定一个并行程序用多少核、多少卡最划算。
- 资源总量估算见 `compute-budget`；PBS、LSF 等其他调度系统的思路相同，命令名不同。

## 你需要准备

缺哪项就问成员，不要猜：

1. 集群信息：分区（partition）名称与限制、每节点 CPU 核数、内存、GPU 型号与数量、最长运行时间、账户（account）与 QOS，可从集群用户手册或 `sinfo`、`scontrol show partition` 获得。
2. 程序类型：单进程、多线程（OpenMP）、多进程（MPI）、单卡或多卡 GPU 训练。
3. 软件环境：集群提供的模块（`module avail`），还是自建的 conda 或容器（Apptainer、Singularity）。
4. 单个任务的规模：预计运行时间、内存、输出数据量；任务总数。

## 步骤

1. **写作业脚本**。基本结构：
   ```bash
   #!/bin/bash
   #SBATCH --job-name=exp-a
   #SBATCH --partition=gpu
   #SBATCH --nodes=1
   #SBATCH --ntasks=1
   #SBATCH --cpus-per-task=8
   #SBATCH --gres=gpu:1
   #SBATCH --mem=64G
   #SBATCH --time=24:00:00
   #SBATCH --output=logs/%x-%j.out
   module purge
   module load cuda/12.1
   source activate myenv
   srun python train.py --config configs/a.yaml
   ```
   MPI 程序用 `--ntasks` 指定进程数并用 `srun` 启动；OpenMP 程序设 `export OMP_NUM_THREADS=$SLURM_CPUS_PER_TASK`。脚本开头打印 `hostname`、`nvidia-smi` 和 git commit，方便事后追溯（见 `ml-experiment-tracking`）。
2. **合理申请资源**。先用一个短作业实测时间与内存，再按实测值加 20%–30% 余量申请：申请过多会排队更久并浪费机时配额，过少会被杀掉。作业结束后用 `sacct -j <作业号> --format=JobID,Elapsed,MaxRSS,ReqMem,State` 或 `seff <作业号>` 查看实际用量并调整。GPU 训练检查 GPU 利用率，长期低于 50% 时多半是数据加载瓶颈（增加 `num_workers`、把数据放到节点本地盘）。
3. **调试先用交互或短作业**。`salloc` 或 `srun --pty bash` 申请交互节点调试，或用调试分区、短时限（如 30 分钟）先跑通，再提交正式长作业。不要在登录节点上跑计算。
4. **批量任务用作业数组**。`#SBATCH --array=0-99%10`（共 100 个，同时最多 10 个），脚本中用 `$SLURM_ARRAY_TASK_ID` 从参数表读取第几组配置；输出文件名用 `%A_%a` 区分。大量极短任务应在一个作业内循环执行，避免给调度器造成压力。
5. **作业依赖与流水线**。`sbatch --dependency=afterok:<作业号> post.sh` 实现「训练完成后再评测」或「网格生成后再求解」。
6. **断点续算**。超过最长时间限制的任务必须能断点续算：定期保存 checkpoint（模型、优化器、调度器、随机数状态、当前步数）或仿真重启文件；脚本启动时自动检测并加载最新 checkpoint。可用 `#SBATCH --signal=B:USR1@300` 在被终止前 5 分钟收到信号并保存，再自动重新提交。
7. **扩展性测试**。并行程序在正式运行前做强扩展测试（问题规模固定，核数或卡数 1、2、4、8……）和必要的弱扩展测试，计算加速比与并行效率（效率 = 加速比 ÷ 资源倍数）；选择效率仍在 70% 以上的规模，而不是能申请到的最大规模。结果在笔记本中整理作图。
8. **公平使用与优先级**。了解集群的公平共享（fairshare）策略：近期用量越大，作业优先级越低；用 `sshare` 查看自己账户的份额。大批量任务避开截止前高峰，能拆成短作业的尽量拆短，利用回填调度（backfill）更快开始运行；不要为了插队把小作业伪装成高优先级 QOS。
9. **数据与存储**。区分家目录（小、有备份）、工作或项目目录（大、可能无备份）、临时盘（快、作业结束后清空）；大量小文件打包后再读取；及时把结果拷回并清理临时文件，遵守集群的配额与清理策略。
10. **失败排查**。用 `squeue -u $USER` 看排队原因（Resources、Priority、QOSMaxJobsPerUserLimit 等），`sacct` 看结束状态：OUT_OF_MEMORY（加内存或减 batch）、TIMEOUT（加时间或续算）、NODE_FAIL（重新提交）、FAILED（看日志中的报错）。把常见问题与解决办法用 memory_write 记入项目记忆，供组内复用。资源申请方案涉及较大机时消耗时，用 ask_decision 交成员确认。

## 产出物

- 作业脚本模板（单任务、作业数组、MPI、多卡训练），可用 write_file 存入仓库的 `slurm/` 目录；
- 课题文档「集群使用约定」（create_document）：分区与资源选择、环境加载方式、目录与存储约定、续算机制、常见错误与处理；
- 扩展性测试结果表：| 资源数 | 耗时 | 加速比 | 并行效率 |。

## 检查清单

- [ ] 资源申请基于实测用量加余量
- [ ] 先用短作业或交互节点调通
- [ ] 日志输出路径、作业名、git commit 已记录
- [ ] 批量任务用作业数组并限制并发数
- [ ] 长任务具备断点续算能力
- [ ] 并行规模经过扩展性测试
- [ ] 没有在登录节点上运行计算

## 常见坑

- 申请整节点却只用一个核，或申请 8 张卡但程序只用 1 张。
- 时间申请过长，排队数天；过短，作业被杀且没有 checkpoint。
- conda 环境在登录节点能用，计算节点上找不到 CUDA 或库。
- 上千个作业同时写共享文件系统，拖垮存储。
- 多卡并行效率很低，仍坚持用最多的卡。
- 结果留在临时盘上，作业结束后被清空。

## 使用案例

### 在集群上批量跑实验
**你说**：/hpc-slurm 我的课题是【研究问题】，要在【集群名称】上跑【训练 / 仿真 / 批量计算】，单个任务约【时间、内存、GPU】，共【N 个配置 × M 个 seed】，环境用【module / conda / 容器】，请写作业脚本和提交方案。
**产出**：
- 作业脚本：【单任务模板与作业数组模板】
- 资源申请：| 项目 | 申请值 | 依据（实测） |
- 提交方案：【数组规模、并发上限、依赖关系】
- 续算机制：【checkpoint 频率与自动重提交】
- 排查表：| 状态 | 原因 | 处理 |
