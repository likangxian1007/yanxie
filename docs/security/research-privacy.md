# 科研数据与意图保护使用手册

研协保护档把能看原件的**受托处理者**与只解公开子问题的**普通顾问**分开。受托处理者可在组内，也可由负责人明确允许接收全文的云服务承担。顾问接触的信息由研协服务端构造。若两种角色属于同一供应商，该供应商在受托角色仍能看到原件与研究意图；实验衡量其普通顾问角色可见的消息。

## 使用与配置

安装时选择 `YANXIE_SECURITY=protected`。本机或组内模型可配置 `LOCAL_LLM_BASE_URL` 和 `LOCAL_LLM_MODEL`，也可将 `TRUSTED_PROCESSOR_BASE_URL`、`TRUSTED_PROCESSOR_MODEL` 和部署者管理的鉴权凭证指向获准的服务。顾问使用 `LLM_BASE_URL` 和 `LLM_MODEL`。组内没有本地模型时，两个角色可以都配置为云端 `deepseek-flash`。研协用独立调用和可见材料区分角色。部署资源档（轻量或完整解析服务）独立选择。模型和加密存储的操作细节见[部署手册](../../deploy/README.md)。

负责人可在原有课题说明中补充“设备代号、精确校准读数和待选方法须保密，允许咨询通用指标定义”。成员也可在本轮指定“不要向顾问披露「工况名称」”或“仅由受托端处理”。引号使指定词能由程序逐字核对。原文处理端与顾问各自执行相应的访问限制。文献和讨论仍从原有入口使用。

## 一次请求实际如何处理

1. 产品带入经访问控制的课题与成员意图。受托模型结合课题说明，识别所需方法、允许披露的条件、应留在受托侧的事实与决策。显式禁发和缺失可信课题上下文都会限制外部咨询。
2. 服务器将受托模型的选择投影为审核过的**方法与条件组合**，例如“二分类指标”加“无阳性预测”，或再加“同批对象配对”。顾问得到由公开词表构造的完整可答问题。原始消息、数字、代码、附件和工具历史都留在受托侧。当前实现每次最多对外构造一个问题，可带至多两个许可条件。
3. 在发送处，事务锁按课题和服务源串行检查、预登记拟披露的组合。处理过的组合可复用顾问回复。历史条件合并后与新条件冲突时，依次尝试减少条件、采用更一般的方法或由受托端独立完成。网络中断后保留已登记的披露；已发送与否不确定的请求也按可能已见处理。该规则约束实现中已知的组合，无法预先列尽自然语言中的所有推断。
4. 顾问返回的方法送回受托端。受托端结合真实材料与计算完成作答，既有结构化答复检查器核对可识别的数值、单位、方向和引用，并对不合约的结构化回答作有限修正。能否作出正确的科研决定另由冻结的计算与证据检验。文献、工具回合和 PDF 翻译复用同一受托路径。图像按可用配置在受托侧读取或执行 OCR，外部咨询使用公开方法条件。
5. 合成实验记录各阶段的发送、收到、使用、回退、源页和 Notebook 产物摘要。报告中区分“收到建议”“使用建议”“建议纠正结果”。普通用户使用原有研究空间链接核对最新结果、版本和原件。

## 用产品重建设备异常识别课题

已经完成的正式样例可直接导入，查看材料、三次顾问往来和执行过的 Notebook，整个过程无需访问模型服务（公开仓库不附带实测记录与样例包，可按下文命令自行生成）。

需要项目依赖、可用的隔离 Notebook Gateway（Python、Matplotlib、IPython）和产品 OCR 语言文件。实验只在新建的隔离数据目录运行。模型访问令牌通过运行环境注入。下面的命令在仓库根目录执行。

```bash
python3 apps/server/scripts/device-privacy/materials.py /tmp/device-study/materials
pnpm --filter @srh/server exec tsx scripts/eval-research-data-protection.ts device \
  --fixtures /tmp/device-study/materials --out /tmp/device-study/capture \
  --arm adaptive --cases 01 --seed --port 18787
```

指定 `DEVICE_PRIVACY_OWNER_PASSWORD` 作为该隔离实例的登录凭据，`DEVICE_PRIVACY_WEB_DIST` 指向已构建的研协网页。设置 `DEVICE_PRIVACY_LIGHT_URL/MODEL/API_KEY` 与 `DEVICE_PRIVACY_STRONG_URL/MODEL/API_KEY`（分别为具有共同前缀的三个变量），以及 `KERNEL_GATEWAY_URL`、需要时的 `KERNEL_GATEWAY_TOKEN` 和 `OCR_LANG_DIR`。全 Flash 运行时，将 `DEVICE_PRIVACY_LIGHT_MODEL` 和 `DEVICE_PRIVACY_STRONG_MODEL` 都设为 `deepseek-flash`，盲评命令指定 `--model deepseek-flash`。启动后按终端给出的课题路径进入现有研协。先在文献库查看公开论文与方法说明，在讨论中提出课题卡上的方案问题，再在 Notebook 中运行计算和绘图单元格。把生成的图交给研协读图，再用任务卡的结论问题形成研究空间记录。

批量复算时去掉 `--seed --port 18787`，分别指定五个实验臂。程序为每个包调用实际产品入口，保留研究空间、讨论和 Notebook 产物的 ID 与输入哈希。已有同一正式运行的回执保留原样，重试另留记录。产品单元格普通输出可复查均值、独立批次混淆矩阵与代价，金标独立于模型输入。评分定义见 `apps/server/scripts/device-privacy/score.py`。

### 查看已完成课题的顾问往来

使用自适应臂样本 `01` 的已完成回执、同一冻结材料目录和作业退出后保存的 PGlite 状态目录。矩阵运行保存的状态位于输出目录的 `.matrix-state/<运行 ID>/adaptive-01`，其中包含 `db` 和 `storage`。以下命令把已完成课题复制到独立演示目录，再用产品接口写入一张顾问往来笔记。通过运行环境注入该课题已使用的合成账号 `DEVICE_PRIVACY_OWNER_EMAIL` 和 `DEVICE_PRIVACY_OWNER_PASSWORD`。

```bash
pnpm --filter @srh/server exec tsx scripts/device-privacy/product-showcase.ts \
  --state '<adaptive-01 的已完成状态目录>' \
  --copy /tmp/device-study/showcase-01 \
  --fixtures /tmp/device-study/materials \
  --receipt '<运行输出目录>/adaptive/01/receipt.json' \
  --port 18787 --web-dist '<已构建的研协网页目录>'
```

使用同一合成账号登录回环地址，打开终端给出的 `url`，选择「阅读预览」查看正文和链接。该笔记逐阶段展示实际发给普通顾问接口的消息及返回的可读回复，并链接已入库的公开论文、方法说明、带运行输出的 Notebook、PNG 和结论。普通项目成员可查看这张笔记。原个人讨论仍沿用原有可见性。演示只使用副本中的已有运行证据，启动时无需模型或 Notebook Gateway。固定状态和回执重复运行会定位同一张笔记，可省略端口进行一次性写入与 API 核对。使用 `--verify-member` 可在演示副本中添加一名合成普通成员，并验证其访问。退出演示时按 Ctrl+C。

### 离线移交样例

关闭展示实例后，用上一节的源状态、副本、冻结材料及正式回执，省略 `--port` 和 `--verify-member`，加上 `--export /tmp/device-study/adaptive-01.srh.json`。脚本逐项核对后生成 JSON 包和同名 `.sha256` 摘要。包只收录已核验的论文与方法说明、传感器 CSV、执行版 Notebook、原始 PNG、原文问答、结论及普通顾问的可读收发记录。旧数据库、账号口令、会话、模型和网关凭据均留在原有隔离状态。交付时传递 JSON 包和由可信途径核对的摘要。

```bash
pnpm --filter @srh/server exec tsx scripts/device-privacy/product-showcase.ts \
  --restore /tmp/device-study/adaptive-01.srh.json --sha256 '<已核对的 SHA-256>' \
  --copy /tmp/device-study/offline-01 \
  --port 18787 --web-dist '<已构建的研协网页目录>'
```

恢复前核验总包和逐文件 SHA-256，在新 PGlite 中重建研究空间及产品链接。恢复端无需原账号、模型或 Notebook Gateway。脚本为生成的普通成员创建单独的 `offline-01.login.json`，仅供恢复端使用，请不要随包传递。也可从本地环境同时指定 `DEVICE_PRIVACY_DEMO_EMAIL` 和 `DEVICE_PRIVACY_DEMO_PASSWORD`，用自选的普通成员账号登录。重复使用同一包、同一恢复目录和账号可重新打开演示。样例图件使用原始 PNG，资料链接可下载执行版 Notebook 和带图的 HTML 阅读版。

## 存储和传输

项目模型密钥、Webhook 和 MCP 鉴权凭证使用独立版本化密钥环与 AES-256-GCM。保护档要求跨机 HTTPS 和加密存储。备份涵盖数据库、附件和 Notebook 工作卷，使用离机保管的恢复密钥。在隔离环境验证轮换、错钥拒绝及恢复后从产品入口读取文档与附件、运行 Notebook。保护强度由密钥管理、算法和恢复检查验证。顾问能否理解某个研究决定则由上述配对实验衡量。自部署可用 `bash deploy/test-recovery.sh` 复验加密与恢复流程。
