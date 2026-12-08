---
title: "Desktop Assistant: architecture and security model"
description: How the desktop client wraps a compute node in a “the computer decides” shell — pairing, protocol messages, capability switches, the two owner checks and local approval for computer control, the numbered UI Automation list, screenshots and the hash-chained audit log
group: Hybrid AI & Privacy
order: 620
updated: 2026-12-09
---

Thinkloft Desktop Assistant (研协本机助手) is a resident program on a member's own computer. It is not a new service: it puts a desktop shell around the compute-node program (`tools/compute-node/`). The node keeps lending local models and Python to Thinkloft as before; the shell adds three things — capability switches that can only be changed on the computer, computer control that is owner-only with a local approval per session, and a local audit record of every remote command.

The principle in one line: **permissions live on the computer, not on the server**. Even a compromised server or a stolen account cannot get past the owner's local switches and approvals.

::diagram[desktop-control]

## Where the code is

| Path | Contents |
| --- | --- |
| `tools/compute-node/index.mjs` | The node program; `--desktop` enters assistant mode (the packaged exe starts in this mode) |
| `tools/compute-node/desktop.mjs` | Settings, token encryption, pairing, grants, the audit hash chain, the local console |
| `tools/compute-node/desktop-win.mjs` | The Windows-native part: compiles a C# helper on the spot with the built-in PowerShell 5.1 and runs two resident helper processes |
| `apps/server/src/modules/compute/desktop.ts` | `DesktopManager`: pairing codes, in-flight control requests, local state and the audit mirror |
| `apps/server/src/agents/tools/computer.ts` | The `computer` agent tool |
| `packages/shared/src/compute.ts` | Protocol messages and REST types |
| `apps/web/src/features/compute/hosts/DesktopPanel.tsx` | The web panel under Compute → My computers |

Everything sits behind `COMPUTE_NODES_ENABLED`. When it is off, `/api/v1/compute/desktop/*` returns 404 and the `computer` tool is not in the tool table.

## Security model

1. **Switches are changed only on the computer.** The three switches — local models, Python scripts, computer control — live in `settings.json` in the local state directory (`%APPDATA%\Yanxie\desktop` on Windows) and can only be changed through the local console's `POST /api/capabilities`. Defaults: local models on, the rest off. Any server request for a capability that is off is refused locally; the web page only displays the state. Turning computer control off revokes every grant immediately; changing either of the other two makes the node reconnect once so its `hello` declares the new services and templates.
2. **Outbound only.** The client dials out to the server over wss and opens no inbound port. The local console listens on `127.0.0.1` only, and the two native helpers talk to the main process over stdin / stdout.
3. **Computer control is owner-only, checked twice.** On the server, `DesktopManager.action` requires the node's `userId` to equal the member the session works for, otherwise it rejects with `not-owner` and nothing is sent. On the computer, the client compares `cu.action.requester.userId` with the `ownerUserId` recorded at pairing. So someone else's session — including a thread another member of the project started — can never control your computer.
4. **Local approval per session, time-limited.** The first time a session asks, the tray process shows a dialog with the requester and session (`project · thread`). The owner allows 15 minutes or 1 hour, or declines; no answer within 60 seconds is a decline. Only those two durations are accepted (`GRANT_MINUTES`). After a decline, requests from the same session are refused without a dialog for 2 minutes (`DECLINE_COOLDOWN_MS`). Grants are checked every 5 seconds and expire automatically, with an audit entry.
5. **Visible and stoppable.** While a grant is active, a red frame surrounds the screen, a top banner shows the session and minutes left (refreshed every 30 seconds), and the tray icon turns red. <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> (a global hotkey registered with `RegisterHotKey`), the banner's Stop button and the tray menu all call `emergencyStop`: every grant is cleared and any session with an open dialog is marked declined. If an action is stopped mid-flight, its result is not returned to the server; the reply is `denied: 'stopped'` instead.
6. **Encrypted token.** The node token is encrypted with Windows DPAPI (`CurrentUser` scope) into `token.dpapi`, so only this Windows user on this computer can decrypt it; other platforms fall back to an owner-only (0600) file. The server stores only the token's sha256.
7. **Local audit.** Every remote command, grant, decline, revoke, stop and pairing is written to the local `audit.log` and mirrored to the server panel; see “Audit hash chain” below.
8. **Action limits.** `open` accepts only http(s) URLs, program names or file paths; other schemes are refused, and targets ending in `.bat .cmd .ps1 .vbs .js .hta .msi .scr .reg .lnk` and similar are refused outright (`BLOCKED_OPEN`). When UI elements are read, password fields show as “（密码框）” instead of their value. The `computer` tool description tells the agent to stop and ask before passwords, payments or deleting files.

## Pairing

1. On the web page, **Add this computer** calls `POST /api/v1/compute/desktop/pair-codes`. The code is 8 characters from an alphabet without the easily confused 0 / O / 1 / I / L (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`), valid for 10 minutes and single-use. Each member has at most 3 live codes; generating another drops the oldest. The server keeps only a hash of each code, in memory.
2. The local console submits the code, the computer name and the Thinkloft address (default `https://co.thinkloft.io/app`; https only, or `http://127.0.0.1` for local development) to the client, which calls `POST /api/v1/compute/desktop/pair` (no sign-in required). A valid code returns `{ nodeId, name, token, userId }`.
3. If there are more than 20 wrong attempts site-wide within a minute, all pairing pauses until that minute passes (`PAIR_FAIL_PER_MIN`), against brute-force guessing.
4. The client stores the token encrypted, records `userId` as `ownerUserId`, and writes a `pair` audit entry.

Removing the computer on the web page revokes its token. The next time the node is rejected, the client deletes the local token, writes a `token.revoked` entry and asks for re-pairing in a tray notification. **Unpair** in the local console removes the token and the owner from the computer's side.

## The local console

`http://127.0.0.1:47832`, opened from the tray menu, and automatically on first run when there is no token.

- Loopback only. A `Host` other than `127.0.0.1:47832` / `localhost:47832` gets 421 (against DNS rebinding); an `Origin` that is present and not the local address gets 403.
- Data endpoints require a random 24-byte key generated at every start. It sits in the URL fragment `#k=…`; the page sends it in the `x-srh-console` header and the server compares it with `timingSafeEqual`. The same URL is written to `console.url` in the state directory, readable only by the user. The key protects against other websites in the browser: cross-origin requests cannot see the fragment.
- Responses carry a `default-src 'none'` CSP, `X-Frame-Options: DENY` and `no-store`; request bodies are capped at 64 KB.
- Endpoints: `GET /api/state`, `POST /api/pair`, `POST /api/capabilities`, `POST /api/revoke`, `POST /api/unpair`, `GET /api/verify-audit`.

## Protocol messages

Everything runs over the same compute-node protocol v1 WebSocket (see `docs/compute.md`); the assistant only adds a few messages.

Node → server:

| Message | Fields | When |
| --- | --- | --- |
| `hello.desktop` | `{ platform, capabilities: { inference, scripts, computerUse } }` | A field in `hello` marking the node as a desktop assistant |
| `desk.state` | `{ capabilities, grants: [{ sessionId, label, requester, expiresAt }] }` | Immediately when capabilities or grants change, and on every connect |
| `desk.audit` | `{ at, session?, requester?, action, summary, ok }` | For every local audit entry |
| `cu.result` | `{ id, ok, result?, error?, denied? }` | Reply to `cu.action`; `denied` is `disabled` / `declined` / `not-owner` / `stopped` |

Server → node:

| Message | Fields | Notes |
| --- | --- | --- |
| `cu.action` | `{ id, action, args, requester: { userId, name }, session: { id, label } }` | `action` is one of observe / screenshot / click / double_click / right_click / move / drag / scroll / type / key / focus_window / open |
| `cu.revoke` | `{ sessionId? }` | “Revoke now” on the web page; without `sessionId` it revokes everything |

The server tracks each `cu.action` as an in-flight request. While the session has no local grant yet it waits 90 seconds, leaving time for the owner to click Allow (`CU_FIRST_TIMEOUT_MS`); after that each action gets 45 seconds (`CU_TIMEOUT_MS`). When the node disconnects, in-flight requests fail immediately. Before sending, the server already checks the reported `computerUse` and answers `disabled` itself if it is off, saving a round trip.

## The computer tool and UI Automation

DeepSeek cannot see images, so the main path for computer control is text:

1. **observe**: the client fetches screen info and the window list in parallel (up to 60 visible, uncloaked, titled top-level windows), then runs UI Automation on the foreground window: all on-screen control elements, walking at most 4000. Interactive controls — buttons, edit fields, links, menu items, list items, check boxes, combo boxes, sliders, documents — come first, then Text elements that have text. Names are cut to 80 characters; edit fields and combo boxes include their current value. The tool asks for up to 120 elements (the client clamps to 10–300) and marks `elements_truncated` when there were more.
2. The server formats this into numbered text for the model, for example `[3] Button「保存」@812,604`, plus a numbered list of the first 20 windows. Element coordinates are control centers.
3. **Act by number**: `click` / `type` / `scroll` / `drag` take an `element` number (or raw screen coordinates). The number-to-coordinate map lives in server memory, keyed by session + computer, and is valid only for the latest observe; it is dropped when a request is denied.
4. **Automatic observe after every action**: after an action the tool waits 700 ms (1.5 s for `open`) and observes again, returning fresh numbers so the model does not have to remember to look.
5. Mouse and keyboard go through `SendInput`. `focus_window` taps Alt first to get past Windows' foreground lock, then calls `SetForegroundWindow`. `type` is capped at 4000 characters, `key` at 60, and `scroll` at 30 notches per call.

**The screenshot path**: self-drawn UIs (web page content, games, remote desktops) expose no elements, so the model calls `screenshot`. The client captures the whole virtual screen, scales it to at most 1600 px wide, encodes JPEG at quality 72 and returns it with the scale factor. The server passes it to `describeImage`: with a vision model configured it returns a description and is asked to convert positions back to original screen coordinates; without one it falls back to text recognition (OCR); if neither is available it returns a note. Screenshots and observes are not written as action entries in the local audit; only actions that change the computer, plus failures, are.

`computer` is available only to thread and personal agents (`WORKER_ROLES`), not the coordinator. Choosing a computer: with `computer_id`, that one (it must belong to the requesting member); otherwise the member's only online computer with computer control on. With several, the tool errors and lists the `computer_id`s; with none on or online, the error tells the member where to turn it on or install it.

## Audit hash chain

`audit.log` is JSONL, one entry per line:

```json
{"action":"type","session":"Project · thread","requester":"Zhang San","summary":"输入 12 个字符","ok":true,"at":"…","prev":"<previous hash>","hash":"<sha256 of this line>"}
```

- `hash = sha256(JSON.stringify(the line without hash))`; the first line's `prev` is 64 zeros.
- The console's verify button calls `GET /api/verify-audit`, which recomputes from the start and returns the first line where `prev` does not match or the hash is wrong. Deleting, editing or reordering lines is detectable.
- `summarize` writes only a summary: `type` becomes “typed N characters” and **never the text**; clicks record coordinates; `open` records the first 200 characters of the target.
- The same entry goes to the server as `desk.audit`. The server keeps the latest 200 per computer in memory (`AUDIT_CAP`); the web panel shows the first 8 and can expand to all, with failures in red. Pairing codes, grant snapshots and the audit mirror on the server are all in memory and are cleared on restart; the local `audit.log` is the authoritative record.

## Packaging and platforms

- Packaging: `pnpm build:desktop` bundles the three `.mjs` files with esbuild into one CJS file and builds a Node SEA single-file exe (about 88 MB). The exe is not code-signed yet, so SmartScreen warns on first run.
- Installers go in the server's `STORAGE_DIR/desktop/`; My computers lists them and serves them via `GET /api/v1/compute/desktop/download/:name`.
- The Windows-native part needs nothing extra installed: screenshots, windows, UI Automation and `SendInput` run in the MTA serve process; the tray, approval dialog, banner, red frame and hotkey run in the STA tray process.
- The Mac version is in progress (script install, not yet tested on real hardware). The current code forces computer control off on non-Windows platforms, where the program works only as an ordinary compute node.

## FAQ

**The agent keeps reporting that the computer did not respond in time.** On a first request the server waits 90 seconds and the dialog counts no answer within 60 seconds as a decline. If no dialog appeared at all, the computer is probably offline or the tray process did not start; check the tray icon's status text.

**observe says no actionable elements were found in the foreground window.** Self-drawn UIs (web page content in a browser, games, remote desktops) don't expose UI Automation elements. Use `screenshot` and click by coordinates; without a vision model only OCR text is available.

**The activity list on the web page was empty after a server restart.** Expected: the server only mirrors it. The full record is `audit.log` on the computer; view and verify it in the local console.

For how to use it, see [Thinkloft Desktop Assistant](/guide/desktop-client); for how local models are routed, see [Local and cloud models, and the privacy guard](/engineering/hybrid).
