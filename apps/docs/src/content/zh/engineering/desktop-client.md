---
title: 研协本机助手：架构与安全模型
description: 桌面客户端怎样在算力节点外加一层「本机说了算」：配对、协议消息、能力开关、电脑控制的两道主人核对与本机确认、UI Automation 编号清单、截图、哈希链审计
group: 混合 AI 与隐私
order: 620
updated: 2026-12-09
---

研协本机助手是装在成员自己电脑上的常驻程序。它不是一个新服务，而是在算力节点程序（`tools/compute-node/`）外面加了一层桌面外壳：节点照常给研协提供本地模型和 Python，外壳负责三件事——能力开关只在本机改、电脑控制只给主人且每个会话本机确认、每条远程指令留本机审计。

设计原则一句话：**权限在本机，不在服务器**。主站被攻破或账号被盗，也越不过电脑主人在本机的开关和确认。

::diagram[desktop-control]

## 代码在哪

| 位置 | 内容 |
| --- | --- |
| `tools/compute-node/index.mjs` | 节点主程序，`--desktop` 进入本机助手模式（打包后的 exe 默认就是这个模式） |
| `tools/compute-node/desktop.mjs` | 设置、令牌加密、配对、授权、审计哈希链、本机控制台 |
| `tools/compute-node/desktop-win.mjs` | Windows 原生部分：用系统自带的 PowerShell 5.1 现场编译一段 C#，起两个常驻辅助进程 |
| `apps/server/src/modules/compute/desktop.ts` | `DesktopManager`：配对码、在途的电脑控制请求、本机状态与审计镜像 |
| `apps/server/src/agents/tools/computer.ts` | agent 工具 `computer` |
| `packages/shared/src/compute.ts` | 协议消息与 REST 类型 |
| `apps/web/src/features/compute/hosts/DesktopPanel.tsx` | 网页「算力 → 我的电脑」面板 |

整套功能挂在 `COMPUTE_NODES_ENABLED` 下，关闭时 `/api/v1/compute/desktop/*` 全部 404，`computer` 工具也不出现在工具表里。

## 安全模型

1. **能力开关只在本机改。**「本地模型协同 / Python 脚本 / 电脑控制」三个开关存在本机状态目录（Windows 是 `%APPDATA%\Yanxie\desktop`）的 `settings.json`，只能通过本机控制台的 `POST /api/capabilities` 修改。默认本地模型协同开、其余关。主站发来的指令如果对应的能力没开，本机一律拒绝；网页只显示状态。关掉电脑控制会立即收回所有授权；改另外两个开关会让节点重连一次，用新的服务与模板重新 `hello`。
2. **只出不进。** 客户端主动用 wss 外连主站，本机不开放任何对外端口。本机控制台只监听 `127.0.0.1`，两个原生辅助进程只用 stdin / stdout 和主进程通信。
3. **电脑控制只给主人，两道核对。** 主站侧 `DesktopManager.action` 要求节点的 `userId` 等于发起会话为之工作的成员，否则直接以 `not-owner` 拒绝，指令根本不会发出；本机侧再比对 `cu.action.requester.userId` 和配对时记下的 `ownerUserId`。所以别人的会话（包括课题里别的成员发起的线程）永远控制不了你的电脑。
4. **每个会话本机确认、限时。** 某个会话第一次控制时，托盘进程弹窗显示发起人和会话（`课题 · 线程`），主人选「允许 15 分钟 / 1 小时」或拒绝，60 秒不答按拒绝。只接受 15 和 60 两档（`GRANT_MINUTES`）。拒绝后 2 分钟内同一会话的请求直接拒绝（`DECLINE_COOLDOWN_MS`），不反复弹窗。授权每 5 秒检查一次，到期自动收回并写审计。
5. **看得见、停得下。** 授权生效期间屏幕四周红框、顶部横幅显示会话和剩余分钟（每 30 秒刷新），托盘变红。<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd>（`RegisterHotKey` 注册的全局热键）、横幅上的「停止」、托盘菜单都会走 `emergencyStop`：清空全部授权，正在弹窗的会话也记为拒绝。动作执行途中被停止，结果不再回给主站，而是回 `denied: 'stopped'`。
6. **令牌加密。** 节点令牌用 Windows DPAPI（`CurrentUser` 作用域）加密存成 `token.dpapi`，只有这台电脑上这个系统用户能解开；其他平台退回为仅本人可读（0600）的文件。主站只存令牌的 sha256。
7. **本机审计。** 每条远程指令、授权、拒绝、收回、停止、配对都写进本机 `audit.log`，同时报给主站面板，见下面的「审计哈希链」。
8. **动作限制。** `open` 只接受 http(s) 网址、程序名或文件路径，其他协议一律拒绝；扩展名是 `.bat .cmd .ps1 .vbs .js .hta .msi .scr .reg .lnk` 等的目标直接拒绝（`BLOCKED_OPEN`）。读 UI 元素时密码框的值显示为「（密码框）」。`computer` 工具的说明要求 agent 遇到密码、付款、删除文件时停下来问成员。

## 配对

1. 网页「我的电脑」点「添加这台电脑」→ `POST /api/v1/compute/desktop/pair-codes`。配对码 8 位，字母表去掉了易混的 0 / O / 1 / I / L（`ABCDEFGHJKMNPQRSTUVWXYZ23456789`），10 分钟有效、用一次就作废。每个成员同时最多 3 个有效码，再生成会作废最旧的。主站内存里只存码的哈希。
2. 本机控制台把码、电脑名和研协地址（默认 `https://co.thinkloft.io/app`，只接受 https，本机调试可用 `http://127.0.0.1`）提交给本机，本机调 `POST /api/v1/compute/desktop/pair`（这个接口不需要登录）。码对了返回 `{ nodeId, name, token, userId }`。
3. 全站一分钟内错误超过 20 次，所有配对暂停到这一分钟过去（`PAIR_FAIL_PER_MIN`），防暴力猜码。
4. 本机加密保存令牌，把 `userId` 记为 `ownerUserId`，写一条 `pair` 审计。

网页上移除电脑会吊销令牌；本机下次连接被拒时清掉本地令牌、写 `token.revoked` 审计，托盘提示重新配对。本机控制台「解除绑定」则从本机这一侧删掉令牌和主人。

## 本机控制台

`http://127.0.0.1:47832`，从托盘菜单打开，第一次没有令牌时自动打开。

- 只监听回环地址；`Host` 不是 `127.0.0.1:47832` / `localhost:47832` 返回 421（防 DNS 重绑定），带了 `Origin` 且不是本机地址返回 403。
- 数据接口要每次启动随机生成的 24 字节口令：放在地址的 `#k=…` 里，页面用请求头 `x-srh-console` 带上，服务端用 `timingSafeEqual` 比较。同一个地址也写进状态目录里仅本人可读的 `console.url`。口令防的是浏览器里别的网站：跨源请求拿不到 fragment。
- 响应带 `default-src 'none'` 的 CSP、`X-Frame-Options: DENY`、`no-store`；请求体上限 64 KB。
- 接口：`GET /api/state`、`POST /api/pair`、`POST /api/capabilities`、`POST /api/revoke`、`POST /api/unpair`、`GET /api/verify-audit`。

## 协议消息

都走算力节点协议 v1 的那条 WebSocket（见 `docs/compute.md`），本机助手只加了几种消息。

节点 → 主站：

| 消息 | 字段 | 什么时候发 |
| --- | --- | --- |
| `hello.desktop` | `{ platform, capabilities: { inference, scripts, computerUse } }` | `hello` 里的一个字段，标明这是本机助手 |
| `desk.state` | `{ capabilities, grants: [{ sessionId, label, requester, expiresAt }] }` | 能力或授权变化时立即发；每次连上也发一次 |
| `desk.audit` | `{ at, session?, requester?, action, summary, ok }` | 每写一条本机审计 |
| `cu.result` | `{ id, ok, result?, error?, denied? }` | 回应 `cu.action`；`denied` ∈ `disabled` / `declined` / `not-owner` / `stopped` |

主站 → 节点：

| 消息 | 字段 | 说明 |
| --- | --- | --- |
| `cu.action` | `{ id, action, args, requester: { userId, name }, session: { id, label } }` | `action` ∈ observe / screenshot / click / double_click / right_click / move / drag / scroll / type / key / focus_window / open |
| `cu.revoke` | `{ sessionId? }` | 网页「立即收回」；不带 `sessionId` 是全部收回 |

主站为每个 `cu.action` 记一个在途请求：这个会话还没有本机授权时等 90 秒（给主人点「允许」的时间，`CU_FIRST_TIMEOUT_MS`），之后每个动作 45 秒（`CU_TIMEOUT_MS`）；节点断开时在途请求立即失败。主站发出前就先检查节点上报的 `computerUse`，没开直接回 `disabled`，省一次往返。

## computer 工具与 UI Automation

DeepSeek 看不了图，所以电脑控制的主路径是文字：

1. **observe**：本机并行取屏幕信息和窗口列表（最多 60 个可见、未隐藏、有标题的顶层窗口），再对前台窗口跑一次 UI Automation：取所有不在屏幕外的控件元素，最多遍历 4000 个。按钮、输入框、链接、菜单项、列表项、复选框、下拉框、滑块、文档等可交互控件排前面，有文字的 Text 排后面，名字截到 80 字；输入框和下拉框带上当前值。工具请求最多 120 个元素（本机限制在 10–300 之间），超出时标 `elements_truncated`。
2. 主站把它格式化成带编号的文字交给模型，例如 `[3] Button「保存」@812,604`，另附前 20 个窗口的编号列表。元素坐标是控件中心。
3. **按编号操作**：`click` / `type` / `scroll` / `drag` 给 `element` 编号（或直接给屏幕坐标）。编号到坐标的映射存在主站内存里，按「会话 + 电脑」区分，只对最近一次 observe 有效；收到拒绝时这份映射也一起清掉。
4. **每个动作后自动再 observe**：动作做完等 700 毫秒（`open` 等 1.5 秒）再读一次，返回新的编号，模型不用自己记得再看。
5. 鼠标键盘用 `SendInput`；`focus_window` 先模拟按一下 Alt 绕过系统的前台锁再 `SetForegroundWindow`；`type` 最多 4000 字、`key` 最多 60 个字符、`scroll` 每次最多 30 格。

**截图路径**：网页内容、游戏、远程桌面这类自绘界面读不到元素，模型改调 `screenshot`。本机截整块虚拟屏幕，按宽度缩到最多 1600 像素、存 JPEG（质量 72），连同缩放比例交回；主站交给 `describeImage`：配了看图模型时给一段画面描述，并要求涉及位置时换算回原始屏幕坐标；没有看图模型时退回文字识别（OCR）；都不可用时返回说明。截图本身不进本机审计的动作记录，observe 也不记，只记会改变电脑状态的动作和失败。

`computer` 工具只给线程 agent 和个人 agent（`WORKER_ROLES`），协调者没有。选电脑的规则：指定了 `computer_id` 就用那台（必须是发起成员自己的）；否则用成员唯一一台在线且打开了电脑控制的电脑；有多台时报错并列出可选的 `computer_id`；都没开或没在线时，错误信息直接告诉成员该去哪里打开或安装。

## 审计哈希链

`audit.log` 是 JSONL，一行一条：

```json
{"action":"type","session":"课题 · 线程","requester":"张三","summary":"输入 12 个字符","ok":true,"at":"…","prev":"<上一行 hash>","hash":"<本行 sha256>"}
```

- `hash = sha256(JSON.stringify(除 hash 外的整行))`，第一行的 `prev` 是 64 个 0。
- 本机控制台的「校验」调 `GET /api/verify-audit`，从头重算：任何一行的 `prev` 对不上或哈希不符，返回第一处断开的行号。删一行、改一行、调换顺序都能查出来。
- `summarize` 只写动作摘要：`type` 记「输入 N 个字符」，**不记原文**；点击记坐标；`open` 记目标的前 200 字。
- 同一条记录以 `desk.audit` 报给主站，主站每台电脑在内存里保留最近 200 条（`AUDIT_CAP`），网页面板显示前 8 条、可展开全部，失败的标红。主站侧的配对码、授权快照和审计镜像都在内存里，重启清零；本机 `audit.log` 是权威记录。

## 打包与平台

- 打包：`pnpm build:desktop` 用 esbuild 把三个 `.mjs` 打成一个 CJS 文件，做成 Node SEA 单文件 exe（约 88 MB）。exe 目前没有代码签名，首次运行 SmartScreen 会提示。
- 安装包放在服务器的 `STORAGE_DIR/desktop/`，网页「我的电脑」列出可下载的文件，经 `GET /api/v1/compute/desktop/download/:name` 下载。
- Windows 原生部分不需要另装任何东西：截图、窗口、UI Automation、`SendInput` 在 MTA 的 serve 进程里；托盘、确认框、横幅、红框、热键在 STA 的 tray 进程里。
- Mac 版：代码已就位（`desktop-mac.mjs`，JXA 原生部分；`install-mac.sh` 脚本安装），但还没有在真 Mac 上测试过，细节与未验证清单见仓库 `docs/desktop-client.md` §7。Linux 等其他系统强制关闭电脑控制，只能当普通算力节点用。

## 常见问题

**agent 一直报「电脑没有在规定时间内回应」。** 第一次控制时主站等 90 秒，本机弹窗 60 秒不答就按拒绝；如果连弹窗都没出现，多半是电脑离线或托盘进程没起来，看托盘图标的状态文字。

**observe 返回「前台窗口没有读到可操作的界面元素」。** 自绘界面（浏览器里的网页内容、游戏、远程桌面）不暴露 UI Automation 元素。用 `screenshot` 看画面再按坐标点；没配看图模型时只能靠 OCR 识别文字。

**网页上的操作记录服务器重启后没了。** 正常：主站只做镜像。完整记录在电脑上的 `audit.log`，在本机控制台查看和校验。

使用方法见 [研协本机助手](/guide/desktop-client)；本地模型怎样参与分流见 [本机模型与云端协同](/engineering/hybrid)。
