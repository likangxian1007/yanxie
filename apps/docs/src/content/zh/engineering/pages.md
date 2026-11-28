---
title: 交互页面的存储与沙箱
description: publish_page 怎样存页面和版本、回复卡片怎样校验、面板怎样在不同源的沙箱 iframe 里运行页面，以及产出库的查询
group: 安全与部署
order: 705
updated: 2026-11-27
---

交互页面让 agent 交付一段可运行的 HTML，而不只是文字或文件。难点有两个：同一个页面要能迭代出多个版本，页面里的脚本又绝不能碰到研协的登录态。

::diagram[interactive-pages]

## 存储：页面和版本两张表

迁移 `0041_pages` 加了两张表，不改动已有表：

- `project_pages`：一行一个页面，记课题、来源线程、标题、简介和 `latest_version`。
- `project_page_versions`：一行一版，存完整 HTML、字节数、改动说明和发布人；`(page_id, version)` 唯一。

agent 工具 `publish_page` 接收 `title`、`html`（或课题文件里的 `.html`）、可选的 `page_id` 和 `note`：

- 不带 `page_id` 是新建，版本号为 1。
- 带上 `page_id` 是加一版。服务在事务里对页面行 `SELECT … FOR UPDATE`，读出 `latest_version` 加一再写，两个并发发布不会拿到同一个号。
- HTML 上限 512 KB。只给了片段时，会补上 `<!doctype html>`、`charset` 和 `viewport`，保证手机上排版正常。

`list_pages` 和 `read_page` 让 agent 找到已有页面、读出某一版再改，避免每次都新建。

## 回复卡片的校验

agent 在 `reply` / `post_message` 的 `outputs` 里写 `{kind: "page", ref: page_id}`。发出前，投递逻辑用请求人的身份查一遍：页面不存在、不属于本课题、或在请求人看不到的私人线程里，整条回复会被拒绝，agent 收到错误后自己改正。所以卡片指向的页面一定打得开。

## 沙箱：不同源的 iframe

面板先取版本 JSON，再把 HTML 放进 `<iframe srcdoc>`：

| sandbox 允许 | 作用 |
|---|---|
| `allow-scripts` | 页面里的图表、交互能跑 |
| `allow-forms`、`allow-modals` | 表单、提示框 |
| `allow-popups`、`allow-downloads` | 打开外链、下载导出的数据 |

**不给 `allow-same-origin`**。iframe 因此是不透明源：`document.cookie` 读取会抛 `SecurityError`，`localStorage` 不可用，`fetch('/app/api/…')` 也带不上会话。这三点都用测试页实测过。

「在新标签页打开」走 `GET …/pages/:id/raw?v=`，响应头带 `Content-Security-Policy: sandbox allow-scripts …`，浏览器同样把它当不透明源；另加 `X-Content-Type-Options: nosniff` 和 `Referrer-Policy: no-referrer`。线上 Caddy 会再追加一条 `frame-ancestors 'self'` 的 CSP，两条策略同时生效。

## 分享链接与收数据

- **分享口令**：`project_pages.share_token`（唯一索引），开启时生成 18 字节随机串（base64url）；重置即换新口令，关闭置空，旧链接立刻 404。
- **公开整页** `GET /api/v1/public/pages/:token`：只返回最新版本，响应头与面板外打开一样带 `Content-Security-Policy: sandbox …`（不含 `allow-same-origin`），另加 `X-Robots-Tag: noindex`。页面是不透明源，读不到研协 Cookie。
- **页面运行时**：服务端在 `<head>` 最前面注入一小段脚本，提供 `window.srh.submit(对象) → Promise`。分享链接上它直接 `POST …/submissions`（`text/plain` 简单请求，CORS 放行 `*`，接口不读 Cookie）；研协面板里它 `postMessage` 给父窗口，面板核对消息来自自己的 iframe 后以当前成员身份调用 `POST /projects/:id/pages/:pageId/submissions`，再把结果回传给页面。
- **存储**：`project_page_submissions`（页面、课题、版本、`data jsonb`、来源 public/member、提交人），迁移 0042。
- **防刷与上限**：进程内滑动窗口，同一 IP 对同一页面 10 分钟 20 次、对所有页面 60 次，超出 429；请求体 64 KB、单条序列化后 16 KB；每页 5000 条。
- **汇总与导出**：成员读 `GET …/submissions`（新的在前）；`?format=csv` 按字段首次出现顺序展开成列，带 BOM，Excel 打开中文不乱码。
- **agent**：`publish_page` 加 `share:true` 返回 `share_url`；工具描述教它用 `window.srh.submit` 写问卷；`page_submissions` 读取数据做统计。

## 产出库

侧栏「产出」读的是已有的 `GET /projects/:id/outputs`（消息上挂过的产出）。这次在查询里左连了线程标题、文件的类型与大小、页面的最新版本与更新时间，前端按线程分组、按类型筛选。私人线程的产出沿用原有的可见性规则，只返回给线程主人。
