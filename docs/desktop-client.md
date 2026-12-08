# 研协本机助手（桌面客户端）

研协本机助手是装在成员自己电脑上的常驻小程序：在算力节点程序（`tools/compute-node/`，见 [compute.md](compute.md)）外面加一层「本机说了算」的桌面外壳。它让这台电脑：

- 作为算力节点给研协提供本地模型协同（混合 AI）和 Python 科研计算；
- 在主人允许时，让 agent 通过 `computer` 工具看屏幕、点击、输入（computer use）。

托盘图标（Mac 是菜单栏里的「研」）+ 本机控制台（浏览器打开的本地页面）是它的全部界面。Windows 版是打包好的 exe；macOS 版是脚本安装（用本机 Node 运行，见 §7），**还没有在真的 Mac 上跑过**。其他系统（Linux）强制关闭电脑控制，只能当普通算力节点用。

- 服务端：`apps/server/src/modules/compute/desktop.ts`（配对码、电脑控制在途请求、本机状态与审计）、`index.ts`（REST）、`ws.ts`（消息路由）；agent 工具 `apps/server/src/agents/tools/computer.ts`。
- 协议类型：`packages/shared/src/compute.ts`。
- 使用说明站：[使用帮助](https://co.thinkloft.io/docs/guide/desktop-client)、[工程细节](https://co.thinkloft.io/docs/engineering/desktop-client)（`apps/docs/src/content/{zh,en}/{guide,engineering}/desktop-client.md`；还没有写 Mac 版，Mac 在真机验证后再补）。
- 客户端：`tools/compute-node/index.mjs`（`--desktop` 模式）、`desktop.mjs`（设置、配对、授权、审计、本机控制台；与平台无关）、`desktop-win.mjs`（Windows 原生部分：PowerShell 现场编译的 C# 辅助进程，负责截图、UI Automation、SendInput、托盘、确认框、横幅、热键）、`desktop-mac.mjs`（macOS 原生部分：JXA 辅助进程，接口与 Windows 版相同，见 §7）。

## 1. 安全模型

原则：**权限在电脑上，不在网站上**。主站被攻破或账号被盗，也不能越过本机主人的开关和确认。

1. **能力开关只在本机改。** 三个开关「本地模型协同 / Python 脚本 / 电脑控制」存在本机 `settings.json`，只能在本机控制台修改；网页只能看，主站发来没打开的能力一律拒绝。默认：本地模型协同开，其余关。
2. **只出不进。** 客户端主动用 wss 外连主站，不在本机开放任何对外端口。
3. **电脑控制只给主人自己。** 主站只把 `cu.action` 发给「发起会话为之工作的成员 = 电脑主人」的电脑（`DesktopManager.action` 拒绝 `not-owner`）；本机再核对一次 `requester.userId` 与配对时记下的主人。
4. **每个会话本机确认。** 某个会话第一次控制时，本机弹窗显示发起人和会话（课题 · 线程），主人选「允许 15 分钟 / 60 分钟」或拒绝；到期自动收回。拒绝后 2 分钟内同一会话的请求直接拒绝，不反复弹窗。
5. **看得见、停得下。** 授权生效期间屏幕四周红框、顶部横幅显示会话与剩余时间，托盘变红；横幅按钮、托盘菜单或 **Ctrl+Alt+Shift+Q**（Mac：**Control+Option+Shift+Q**）立即停止并收回全部授权。网页「我的电脑」也能立即收回（`cu.revoke`）。
6. **令牌加密。** Windows：节点令牌用 DPAPI（CurrentUser）加密存为 `token.dpapi`，只有这台电脑的这个系统用户能解开。macOS：存登录钥匙串（服务名 `yanxie-desktop`，账户 `node`）；写入用 `security -i` 从 stdin 读命令，令牌不出现在进程参数里；钥匙串写不进去时退回仅本人可读（600）的 `token` 文件。
7. **本机审计。** 每条远程指令、授权、拒绝、停止都写入本机 `audit.log`（JSONL，每行带上一行的 sha256，删改可在控制台「校验」发现），同时以 `desk.audit` 报给主站面板（主站内存保留最近 200 条）。输入的文字只记长度，不记内容。
8. **配对码。** 网页生成 8 位配对码（去掉 0/O/1/I/L），10 分钟有效、用一次即作废，每人同时最多 3 个有效码；全站一分钟内错误超过 20 次就暂停所有配对一分钟。服务端只存码的哈希。
9. **本机控制台。** `http://127.0.0.1:47832` 只监听回环地址，校验 Host（非本机 Host 返回 421）与 Origin；数据接口要每次启动随机生成的口令（地址里的 `#k=…`，同时写进状态目录下仅本人可读的 `console.url`），跨站网页拿不到。
10. **动作限制。** `open` 只接受 http(s) 网址、程序名或文件路径，不直接打开脚本、安装包和快捷方式（Windows 的 .bat/.ps1/.msi/.lnk 等，macOS 的 .command/.sh/.pkg/.dmg/.scpt/.workflow 等；网址不按扩展名拦）；agent 工具说明要求遇到密码、付款、删除文件时停下来问成员。
11. **两个系统完全同一套规则。** 上面 1–10 都在与平台无关的 `desktop.mjs` 里实现，Windows / macOS 原生部分只负责「执行动作、画界面」；别人（非电脑主人本人）控制自己的电脑暂时不开放，两个平台都没有这个入口。

## 2. 使用流程

1. 服务器开启 `COMPUTE_NODES_ENABLED=true`，把安装包放到 `STORAGE_DIR/desktop/`（文件名形如 `研协本机助手.exe`、`yanxie-desktop.exe`、`yanxie-desktop-mac.tar.gz`；扩展名 .exe/.zip/.dmg/.pkg/.tar.gz，.dmg/.pkg/.tar.gz 和名字带 mac 的算 macOS）。网页「算力 → 我的电脑」会列出可下载的安装包，有 Mac 脚本安装包时附一行安装提示。
2. 成员下载运行。第一次启动没有令牌，自动打开本机控制台，填入网页上生成的配对码 → 客户端调 `POST /compute/desktop/pair` 换到节点令牌并加密保存，记下电脑主人。
3. 主人在本机控制台按需打开「电脑控制」等能力。
4. 在研协对话里让 agent 操作电脑：agent 调 `computer`（`observe` → 按元素编号 `click` / `type` …），首次会在电脑上弹窗确认。

## 3. REST API（`/api/v1/compute/desktop`）

均在 `COMPUTE_NODES_ENABLED` 关闭时 404，只给网页会话用（API 令牌不可用，见 `catalog-compute-interactive.ts`）。

| 方法 | 路径                      | 说明                                                                                                           |
| ---- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| GET  | `/desktop`                | `DesktopNodesResponse { nodes: DesktopNode[], downloads }`：我的电脑（能力、生效授权、最近操作）与安装包       |
| POST | `/desktop/pair-codes`     | → 201 `DesktopPairCode { code, expiresAt }`                                                                    |
| POST | `/desktop/pair`           | 不需要登录。`{ code, name?, platform? }` → 201 `DesktopPairResult { nodeId, name, token, userId }`；码无效 401 |
| POST | `/desktop/:id/revoke`     | `{ sessionId? }`（不传 = 全部）→ `{ ok: true }`；电脑不在线 409                                                |
| GET  | `/desktop/download/:name` | 下载 `STORAGE_DIR/desktop/` 下的安装包                                                                         |

## 4. 协议消息（在节点协议 v1 的 WebSocket 上）

节点 → 主站：

- `hello.desktop = { platform, capabilities: { inference, scripts, computerUse } }`：标明这是本机助手。
- `desk.state { capabilities, grants: [{ sessionId, label, requester, expiresAt }] }`：能力或授权变化时立即发，重连后也发一次。
- `desk.audit { at, session?, requester?, action, summary, ok }`：一条操作记录。
- `cu.result { id, ok, result?, error?, denied?: 'disabled'|'declined'|'not-owner'|'stopped' }`：电脑控制动作的结果。

主站 → 节点：

- `cu.action { id, action, args, requester: { userId, name }, session: { id, label } }`；`action` ∈ observe / screenshot / click / double_click / right_click / move / drag / scroll / type / key / focus_window / open。首次（需本机确认）等 90 秒，之后每个动作 45 秒超时；节点断开时在途请求立即失败。
- `cu.revoke { sessionId? }`：收回某个会话或全部授权。

`computer` 工具在主站内存里按「会话 + 电脑」保存最近一次 `observe` 的元素编号；DeepSeek 看不了图，所以主要靠 UI Automation 元素文字，配置了看图模型时 `screenshot` 再给一段画面描述。

## 5. 从源码运行与打包

从源码运行（Node ≥ 22，Windows 自带 PowerShell 5.1 即可，不用装别的）：

```bash
node tools/compute-node/index.mjs --desktop
```

可用环境变量：`SRH_DESKTOP_DIR`（状态目录，默认 Windows `%APPDATA%\Yanxie\desktop`、macOS `~/Library/Application Support/Yanxie/desktop`）、`SRH_DESKTOP_NO_OPEN=1`（不自动弹浏览器，用于冒烟测试）。

打包单文件 exe（Node SEA）：

```bash
pnpm build:desktop      # = node tools/compute-node/build-desktop.mjs
```

脚本用 esbuild（借仓库里 tsup 的依赖，不改 lockfile）把 index.mjs 和它动态引入的 desktop*.mjs 打成一个 CJS 文件（`import.meta.url` 换成 exe 自身路径，内置模块的动态 import 改为 require），生成 SEA blob，复制当前 `node.exe`，有 signtool 就先去掉原签名，再用 `npx postject` 注入。产物：`tools/compute-node/dist/研协本机助手.exe` 和同内容的 `yanxie-desktop.exe`（约 88 MB，`dist/` 已被 gitignore）。打包出的 exe 启动后自动进入本机助手模式。正式发布前应使用自己的代码签名证书签名，否则 SmartScreen 会警告。

Mac 的脚本安装包（不需要 esbuild / postject，在 Windows 上也能打）：

```bash
pnpm build:desktop:mac  # = node tools/compute-node/build-desktop.mjs --mac
```

产物 `tools/compute-node/dist/yanxie-desktop-mac.tar.gz`（`yanxie-desktop-mac/` 目录下：`index.mjs`、`desktop.mjs`、`desktop-mac.mjs`、`install-mac.sh`、`README.txt`；用 Node 自带的 zlib 写 ustar，`install-mac.sh` 带可执行位）。`pnpm build:desktop` 也会顺带打这个包。

测试：

```bash
node --test tools/compute-node/desktop.test.mjs          # 审计哈希链、摘要不记输入原文、open 限制、Mac 部分里与平台无关的逻辑
pnpm -C apps/server exec vitest run test/compute-desktop.test.ts   # 配对码、电脑控制的主站侧检查、安装包分平台
```

## 6. 现状与限制

- 主站侧状态（配对码、授权快照、操作记录）都在内存里，重启清零；本机审计日志是权威记录。
- 自绘界面（网页内容、游戏、远程桌面）读不到 UI Automation / 辅助功能元素，只能截图 + 坐标点击。
- Mac 版的限制见 §7.5。

## 7. macOS 版

### 7.1 安装

Mac 版不打包成 .app（在 Windows 上没法构建和签名 Mac 程序，GitHub Actions 也没开），而是**脚本安装**：用本机的 Node.js（≥ 22）直接运行三个 .mjs 文件。

1. 装 Node.js 22+：<https://nodejs.org/> 的 LTS 安装包，或 `brew install node`。
2. 从网页「算力 → 我的电脑」下载 `yanxie-desktop-mac.tar.gz`，解压，在「终端」里进入解压出的目录运行 `bash install-mac.sh`。也可以：
   - 从仓库直接装：`bash tools/compute-node/install-mac.sh`（默认从脚本所在目录复制）；
   - 指定来源：`bash install-mac.sh <目录 | xxx.tar.gz | https://…/yanxie-desktop-mac.tar.gz>`（只接受 https 下载）。
3. 脚本会：检查 Node 版本（太旧或没有时提示怎么装）；把三个 .mjs 复制到 `~/Library/Application Support/Yanxie/app/`；生成启动器 `~/Applications/研协本机助手.command`（双击在「终端」里运行，关掉终端窗口即退出）；打印权限设置步骤；然后启动（`--no-launch` 不启动）。
4. 登录后自动启动（可选）：`bash install-mac.sh --autostart`，写入 LaunchAgent `~/Library/LaunchAgents/io.thinkloft.yanxie-desktop.plist`（`RunAtLoad`；异常退出自动重启，菜单里点「退出」不重启；日志 `~/Library/Logs/Yanxie/desktop.log`）并用 `launchctl bootstrap gui/<uid>` 加载。本机控制台里没有「开机自动启动」开关（Windows 版也没有），所以只在安装脚本里提供。
5. 卸载：`bash install-mac.sh --uninstall`（删程序、启动器、LaunchAgent；保留 `~/Library/Application Support/Yanxie/desktop/` 里的设置与审计日志，钥匙串里的令牌用 `security delete-generic-password -s yanxie-desktop -a node` 删）。

状态目录：`~/Library/Application Support/Yanxie/desktop/`（`settings.json`、`audit.log`、`console.url`、`helper/` 里的 JXA 脚本）。

### 7.2 权限

只当算力节点（本地模型、Python 脚本）不需要任何权限。要用「电脑控制」，在 系统设置 → 隐私与安全性 里：

| 权限                                   | 用途                                                            | 没给时                                                                                                     |
| -------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 辅助功能                               | 读取界面元素（`observe`）、点击 / 输入（CGEvent）、紧急停止热键 | `observe` 返回中文提示让去打开；鼠标键盘事件被系统静默丢弃；热键不生效（菜单和提示条上的「停止」照样能用） |
| 屏幕与系统录音（旧系统叫「屏幕录制」） | `screenshot`（`screencapture`）、窗口标题                       | 截图返回中文提示；窗口列表只有程序名没有标题                                                               |
| 自动化 → System Events                 | 读取界面元素、把指定窗口提到最前                                | 第一次读元素时系统弹窗询问；拒绝后返回中文提示                                                             |

权限给「启动本机助手的那个程序」：双击 `.command` 启动的给「终端」；`--autostart` 由 launchd 启动的给 node 本体（在列表里点「+」，⌘⇧G 输入 `install-mac.sh` 打印的 node 路径）。改完权限要退出本机助手再打开。

### 7.3 实现

`desktop-mac.mjs` 导出与 Windows 版同接口的 `MacActions(dir, log)`（`call(op, args, timeoutMs)` / `close()`）与 `MacTray(dir, onEvent, log)`（`status` / `notify` / `banner` / `ask` / `close`，事件 `menu{console|stop|quit}` / `hotkey` / `ready`），不编译原生代码、不装 npm 包，只用系统自带的东西：

- 两个常驻 `osascript -l JavaScript` 进程（JXA + ObjC 桥），脚本由 `writeHelperFiles(dir)` 每次启动写到 `helper/srh-actions.js`、`helper/srh-tray.js`。和 Windows 一样一行一个 JSON；发给 JXA 的 JSON 全部转成 `\uXXXX` 纯 ASCII，按块读 stdin 不会切坏汉字。
- **坐标**：全部用「点」（逻辑坐标），主屏左上角为原点、y 向下——这正是 CGEvent、`CGWindowListCopyWindowInfo`、辅助功能 API 用的坐标系，`screen` / `windows` / `uia` / `click` 一致。`screen` 结果多带 `platform: 'darwin'`、`backingScale`、`screenCapture`、`accessibility`；主站 `computer` 工具看到 `platform: 'darwin'` 会在 observe 结果里提示 agent「Mac 快捷键用 cmd」。
- `screen`：`NSScreen`（Cocoa 左下原点换算成左上原点），多屏取外接矩形。`windows`：`CGWindowListCopyWindowInfo`（只取屏上、layer 0），`hwnd` = 窗口号 `kCGWindowNumber`，`process` = 程序名，另带 `pid`；前台 = `NSWorkspace.frontmostApplication` 的最前一个窗口。最小化的窗口不在屏上，列不出来（`minimized` 恒为 false）。
- `uia`：先查 `AXIsProcessTrusted()`，没权限直接返回中文提示；再经 System Events 按层读元素（每层一次性批量取 role / name / description / position / size / enabled / subrole / value，按钮、文本框等叶子角色不往下走），role 映射成与 Windows 相同的类型名（`AXButton→Button`、`AXTextField→Edit`、`AXLink→Hyperlink`、`AXStaticText→Text`…），x、y 为元素中心；只保留中心在窗口内的元素；最多读 2500 个节点、20 秒，超了 `truncated: true`。安全文本框的值返回「（密码框）」。
- `screenshot`：在 Node 里调 `screencapture -x -t jpg -R<外接矩形>`，再用 `sips --resampleWidth` 缩到 `maxWidth`；`scale = 输出宽 / 逻辑宽`（Retina 屏截出来是 2 倍像素，按逻辑宽算，含义与 Windows 版一致）。macOS 11+ 先用 `CGPreflightScreenCaptureAccess()` 判断有没有屏幕录制权限。
- `click` / `move` / `drag` / `scroll`：`CGEventCreateMouseEvent`（双击设 click state）；滚轮优先 `CGEventCreateScrollWheelEvent2`，没有就造空事件改成滚轮事件（变参的 `CGEventCreateScrollWheelEvent` JXA 调不了），一格 = 3 行，方向与 Windows 版相同。
- `key`：Node 侧 `parseMacKeys()` 把 `cmd+shift+s` 解析成 CGEvent 修饰标志与 ANSI 虚拟键码（`ctrl`/`control` = Control，`cmd`/`command`/`meta`/`win` = Command，`alt`/`option` = Option；**不会**把 ctrl 偷换成 cmd——Mac 上保存是 `cmd+s`，agent 要按 Mac 习惯写），JXA 侧按下修饰键 → 主键 → 依次松开。
- `type`：经剪贴板粘贴（`cmd+v`），中文、表情都能输；换行、Tab 按真实按键；粘贴时剪贴板带 nspasteboard.org 的 Transient / Concealed 标记（剪贴板管理器不记录），输完把原来的剪贴板内容（所有类型）放回去。
- `focus_window`：`NSRunningApplication.activateWithOptions` 激活程序，有辅助功能权限时再经 System Events 取消最小化并 `AXRaise` 指定窗口。
- `open`：`NSWorkspace`，http(s) 网址用 `openURL`，`/` 或 `~` 开头的按文件打开，其他按程序名在「应用程序」目录里找 `.app`；不经过 shell。
- 菜单栏：`NSStatusItem` 标题「研」（控制中「研 ●」红点，离线变灰），菜单「打开本机控制台 / 立即停止电脑控制 ⌃⌥⇧Q / 退出研协本机助手」，事件与 Windows 托盘相同；本进程 `NSApplicationActivationPolicyAccessory`，不进程序坞。
- 确认框：`NSAlert`（警告样式、自绘「研」图标），显示发起人、会话标签和与 Windows 相同的说明文字，按钮「拒绝（默认，回车）/ 允许 15 分钟 / 允许 1 小时」，下方倒计时，超时自动拒绝。用非模态方式显示（把按钮的 target/action 接到自己身上再 `makeKeyAndOrderFront`），不阻塞菜单栏和提示条，多个会话可以同时弹。
- 横幅：顶部居中的无边框、不抢焦点、全桌面空间可见的 `NSPanel` 胶囊（「研协正在控制这台电脑」+ 会话与剩余时间 + 红色「停止 ⌃⌥⇧Q」按钮，红点闪烁），每块屏幕一个 `setIgnoresMouseEvents` 鼠标穿透的红框窗口。
- 热键：`NSEvent.addGlobalMonitorForEventsMatchingMask`（keyDown，Control+Option+Shift+Q），需要辅助功能权限；监听失败只记日志。
- 通知：JXA 的 `displayNotification`（通知中心里显示为「脚本编辑器」的通知）。

### 7.4 可以改进的地方

- 打包成签名、公证过的 .app（需要 Mac 构建机与 Apple 开发者证书）：权限会记在「研协本机助手」名下，而不是「终端」/ node；也能换成 Carbon `RegisterEventHotKey`（不需要辅助功能权限）。
- `type` 改为 `CGEventKeyboardSetUnicodeString` 直接打字（JXA 里传 `UniChar*` 不可靠，所以先用剪贴板）。

### 7.5 未验证（重要）

**Mac 版是在 Windows 上写的，没有在任何一台真的 Mac 上运行过。** 已做的只有：两段 JXA 脚本能通过 JavaScript 语法检查（`desktop.test.mjs` 用 `new Function` 和 `node --check`），与平台无关的逻辑（按键解析、ASCII JSON、sips 输出解析、钥匙串命令、open 限制、tar.gz 打包）有单测，`install-mac.sh` 过了 `bash -n`。以下全部要在 Mac（建议 macOS 13/14/15，Intel 与 Apple 芯片各一台）上实测：

- JXA ObjC 桥的细节：`ObjC.registerSubclass` 的回调、把 JS 函数当 block 传给 `NSEvent` 监听、`NSFileHandle.readInBackgroundAndNotifyForModes`、结构体参数（`{x, y}`）、零参数方法按属性调用（`app.run`、`img.lockFocus`）。
- 非模态 `NSAlert` 的按钮改接 target/action 后是否正常，回车是否落在「拒绝」；横幅 / 红框在多屏、全屏程序、多个桌面空间下的表现。
- CGEvent 点击、拖动、滚轮（尤其是 `CGEventCreate` + 改类型这条退路）、组合键；剪贴板粘贴输入与还原。
- System Events 读元素的速度（大网页可能接近 20 秒上限）和 role 映射是否够用；`CGWindowList` 在没有屏幕录制权限时的标题缺失。
- `screencapture -R` 在多屏、负坐标副屏下的行为；`CGPreflightScreenCaptureAccess` 在旧系统上是否存在。
- `security -i` 写钥匙串（失败会自动退回 600 文件）；LaunchAgent 启动时 TCC 权限是否记在 node 名下。
- `install-mac.sh` 全流程（`.command` 启动、`--autostart`、`--uninstall`）。
