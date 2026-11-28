# 研协算力节点安装检查（Windows PowerShell）。用法：
#   powershell -ExecutionPolicy Bypass -File tools\compute-node\install.ps1 -Server https://研协地址 -Token cnt_xxx [-Llm "http://127.0.0.1:8000/v3,qwen3-4b,GPU"] [-Start]
# 检查 Node.js 版本（>= 22），打印启动命令；加 -Start 直接启动。节点程序没有依赖，不需要 npm install。
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [Parameter(Mandatory = $true)][string]$Token,
  [string]$Llm = '',
  [string]$Embedding = '',
  [switch]$Start
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host 'Node.js not found. Install Node.js 22+ first: https://nodejs.org/  (winget install OpenJS.NodeJS.LTS)'
  exit 1
}
$major = [int]((& node -p 'process.versions.node.split(".")[0]').Trim())
if ($major -lt 22) {
  Write-Host "Node.js $major is too old; compute node needs Node.js 22+ (built-in WebSocket)."
  exit 1
}
# 本机访问本地模型服务不走代理
$env:NO_PROXY = '127.0.0.1,localhost'
$nodeArgs = @("$here\index.mjs", '--server', $Server, '--token', $Token)
if ($Llm) { $nodeArgs += @('--llm', $Llm) }
if ($Embedding) { $nodeArgs += @('--embedding', $Embedding) }
Write-Host 'Start command:'
Write-Host ('  node ' + (($nodeArgs | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '))
if ($Start) { & node @nodeArgs }
