#!/bin/bash
# 研协本机助手 · macOS 脚本安装（docs/desktop-client.md §7）
#
# Mac 版没有打包好的 .app：程序就是三个 .mjs 文件，用本机的 Node.js（≥ 22）运行。
#
#   bash install-mac.sh                        # 从本脚本所在目录安装（解压后的 yanxie-desktop-mac.tar.gz，或仓库里的 tools/compute-node）
#   bash install-mac.sh <目录>                  # 从指定目录安装
#   bash install-mac.sh <yanxie-desktop-mac.tar.gz 路径或 https:// 地址>
#   bash install-mac.sh --autostart            # 另外装「登录后自动启动」（LaunchAgent）
#   bash install-mac.sh --no-launch            # 装完不马上启动
#   bash install-mac.sh --uninstall            # 卸载（保留本机设置与操作记录）
#
# 安装位置：~/Library/Application Support/Yanxie/app/
# 启动器：  ~/Applications/研协本机助手.command（双击在「终端」里运行；关掉终端窗口就退出）
# 本机设置、审计日志：~/Library/Application Support/Yanxie/desktop/；节点令牌在登录钥匙串（服务名 yanxie-desktop）
set -euo pipefail

APP_DIR="$HOME/Library/Application Support/Yanxie/app"
STATE_DIR="$HOME/Library/Application Support/Yanxie/desktop"
LOG_DIR="$HOME/Library/Logs/Yanxie"
LAUNCHER="$HOME/Applications/研协本机助手.command"
LABEL="io.thinkloft.yanxie-desktop"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
FILES=(index.mjs desktop.mjs desktop-mac.mjs)

say() { printf '%s\n' "$*"; }
die() {
  printf '\n安装失败：%s\n' "$*" >&2
  exit 1
}

[ "$(uname -s)" = "Darwin" ] || die "这个脚本只给 macOS 用（Windows 请下载 研协本机助手.exe）"

AUTOSTART=0
LAUNCH=1
UNINSTALL=0
SRC=""
for a in "$@"; do
  case "$a" in
    --autostart) AUTOSTART=1 ;;
    --no-launch) LAUNCH=0 ;;
    --uninstall) UNINSTALL=1 ;;
    -h | --help)
      sed -n '2,16p' "$0"
      exit 0
      ;;
    -*) die "不认识的参数：$a" ;;
    *) SRC="$a" ;;
  esac
done

stop_agent() {
  launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
}

if [ "$UNINSTALL" = 1 ]; then
  stop_agent
  rm -f "$PLIST" "$LAUNCHER"
  rm -rf "$APP_DIR"
  say "已卸载研协本机助手。"
  say "保留了本机设置与操作记录：$STATE_DIR"
  say "节点令牌还在登录钥匙串里；彻底清除：security delete-generic-password -s yanxie-desktop -a node"
  exit 0
fi

# ------------------------------------------------------------ 1. Node.js ≥ 22
NODE="$(command -v node || true)"
for c in /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ -z "$NODE" ] && [ -x "$c" ]; then NODE="$c"; fi
done
if [ -z "$NODE" ]; then
  say "没有找到 Node.js。研协本机助手需要 Node.js 22 或更新的版本，任选一种装好后再运行本脚本："
  say "  · 官网安装包（推荐）：https://nodejs.org/ 下载 LTS 版 .pkg，双击安装"
  say "  · Homebrew：brew install node"
  exit 1
fi
NODE_MAJOR="$("$NODE" -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  say "Node.js 版本太旧（$("$NODE" -v)，位置 $NODE），需要 22 或更新："
  say "  · 官网：https://nodejs.org/ 下载 LTS 版"
  say "  · Homebrew：brew upgrade node"
  exit 1
fi
# 写进启动器 / LaunchAgent 的用真实路径（brew 升级后 /opt/homebrew/bin/node 这个链接仍然有效，优先用它）
NODE_BIN="$NODE"
say "Node.js $("$NODE" -v)：$NODE_BIN"

# ------------------------------------------------------------ 2. 取得程序文件
[ -n "$SRC" ] || SRC="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
case "$SRC" in
  https://*)
    say "下载 $SRC"
    curl -fsSL --proto '=https' "$SRC" -o "$TMP/pkg.tar.gz" || die "下载失败：$SRC"
    tar -xzf "$TMP/pkg.tar.gz" -C "$TMP" || die "解压失败"
    SRC="$TMP"
    ;;
  http://*) die "只接受 https:// 下载地址" ;;
  *.tar.gz | *.tgz)
    [ -f "$SRC" ] || die "找不到文件：$SRC"
    tar -xzf "$SRC" -C "$TMP" || die "解压失败：$SRC"
    SRC="$TMP"
    ;;
esac
if [ ! -f "$SRC/desktop-mac.mjs" ]; then
  found="$(find "$SRC" -maxdepth 3 -name desktop-mac.mjs -type f | head -n 1)"
  [ -n "$found" ] && SRC="$(dirname "$found")"
fi
for f in "${FILES[@]}"; do
  [ -f "$SRC/$f" ] || die "在 $SRC 里找不到 $f（请指定解压后的目录、tar.gz 或仓库的 tools/compute-node）"
done

stop_agent
mkdir -p "$APP_DIR" "$LOG_DIR" "$HOME/Applications"
for f in "${FILES[@]}"; do cp "$SRC/$f" "$APP_DIR/$f"; done
say "已安装到：$APP_DIR"

# ------------------------------------------------------------ 3. 启动器
cat >"$LAUNCHER" <<EOF
#!/bin/bash
# 研协本机助手（关掉这个终端窗口就会退出；想在后台常驻：bash install-mac.sh --autostart）
exec "$NODE_BIN" "$APP_DIR/index.mjs" --desktop
EOF
chmod 755 "$LAUNCHER"
say "启动器：$LAUNCHER"

# ------------------------------------------------------------ 4. 登录后自动启动（可选）
xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
if [ "$AUTOSTART" = 1 ]; then
  mkdir -p "$(dirname "$PLIST")"
  cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$NODE_BIN")</string>
    <string>$(xml "$APP_DIR/index.mjs")</string>
    <string>--desktop</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Interactive</string>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
  <key>StandardOutPath</key><string>$(xml "$LOG_DIR/desktop.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$LOG_DIR/desktop.log")</string>
</dict>
</plist>
EOF
  plutil -lint "$PLIST" >/dev/null || die "LaunchAgent 文件格式不对：$PLIST"
  say "登录后自动启动：$PLIST（日志 $LOG_DIR/desktop.log）"
fi

# ------------------------------------------------------------ 5. 权限说明
cat <<EOF

────────────────────────────────────────────
要让研协控制这台 Mac（「电脑控制」，默认关闭），还要给权限：

  系统设置 → 隐私与安全性 →
    · 辅助功能            读取界面元素、点击输入、紧急停止热键 Control+Option+Shift+Q
    · 屏幕与系统录音       截屏（旧系统叫「屏幕录制」）
    · 自动化 → System Events   第一次读取界面元素时系统会弹窗询问，点「好」

  把权限给「启动研协本机助手的程序」：
    · 双击 研协本机助手.command 启动的 → 给「终端」
    · 开机自动启动（--autostart）的 → 给 node（点「+」后按 ⌘⇧G 输入 $NODE_BIN）
  改完权限要退出研协本机助手再重新打开才生效。

只当算力节点用（本地模型、Python 脚本）不需要这些权限。
菜单栏右上角的「研」就是研协本机助手：打开本机控制台、紧急停止、退出都在这里。
────────────────────────────────────────────
EOF

if [ "$AUTOSTART" = 1 ]; then
  launchctl bootstrap "gui/$(id -u)" "$PLIST" || die "LaunchAgent 加载失败：$PLIST"
  say "已在后台启动。"
elif [ "$LAUNCH" = 1 ]; then
  open "$LAUNCHER"
  say "已在「终端」里启动；第一次会自动打开本机控制台，填入研协网页「算力 → 我的电脑」上的配对码。"
fi
