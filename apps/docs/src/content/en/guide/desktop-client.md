---
title: Thinkloft Desktop Assistant
description: A small Thinkloft helper on your own computer that lends its local models and Python to Thinkloft and, when you allow it, lets an agent operate the computer. Download, pairing, the three capability switches, how to stop it, and FAQ
group: Settings & Admin
order: 545
updated: 2026-12-09
---

Thinkloft Desktop Assistant (研协本机助手) is a small resident program on your own computer: a tray icon plus a local console. Once it is installed and paired with your Thinkloft account, the computer can:

- **Lend its local models**: models you already run with OpenVINO, Ollama or LM Studio are handed to the Thinkloft scheduler, so tasks like polishing, translating and summarizing can run on your computer, without leaving it and without using credits.
- **Lend its Python**: Thinkloft can run science computing (simulations, parameter sweeps, batch jobs) on this computer.
- **Let an agent operate the computer**: for a time window you approve, the agent in your own session can see the windows on screen, click, type and open programs for you (computer use).

The rule behind it: **permissions live on the computer, not on the server**. What Thinkloft may do on this computer can only be changed at the computer. The web page can only show and revoke; it can never turn a capability on for you.

:::note Windows only for now
Windows 10 / 11 work today. The Mac version is in progress (it will install via a script and has not been tested on a real Mac yet), so please don't rely on it on a Mac yet.
:::

## Download and pair

:::steps
1. **Open “My computers”**: in the Thinkloft sidebar go to **Compute** and find the **My computers · Thinkloft Desktop Assistant** panel. Click the **Windows** button to download the installer (`研协本机助手.exe`). If the panel says the installer has not been uploaded to the server yet, ask your administrator.
2. **Run it**: double-click the exe. On first run Windows may show “Windows protected your PC” (SmartScreen); click **More info → Run anyway**. See the [FAQ](#faq) for why.
3. **Get a pairing code**: back on the web page, click **Add this computer**. An 8-character pairing code appears (shown as `ABCD-EFGH`) with a countdown: it is valid for 10 minutes and can be used once.
4. **Enter it on the computer**: on first start the assistant opens its local console in your browser (later, open it from the tray menu). Under “配对这台电脑” (Pair this computer), enter the code and a name for the computer. The Thinkloft address is pre-filled as `https://co.thinkloft.io/app`; usually leave it. Click **配对** (Pair).
5. **Check it was added**: the pairing code on the web page closes by itself, and the computer appears under My computers, tagged as just added and online.
:::

If the code expires, click **Regenerate**. After pairing, the assistant remembers that you own this computer. The connection token is stored encrypted with Windows' built-in DPAPI, so only your Windows account on this computer can decrypt it.

## The three capability switches

The switches are in the **local console**, under “这台电脑允许研协做什么” (What this computer allows Thinkloft to do). The web page only shows whether each is on; the lock note “Can only be changed on this computer” means exactly that.

| Switch | Default | What Thinkloft can do when it is on |
| --- | --- | --- |
| Local models (本地模型协同) | On | Use this computer's local models (OpenVINO / Ollama / LM Studio) through the scheduler for hybrid AI's local tasks |
| Python scripts (Python 脚本) | Off | Run science computing here: each run in its own directory with a time limit, only from preset job templates, never through a shell |
| Computer control (电脑控制) | Off | The agent in your own session can see the screen, move the mouse and type. Each session also needs your approval on the computer, for a limited time |

Any request for a capability that is off is refused by the computer. Turning Computer control off revokes every active grant at once.

## Letting an agent operate your computer

First turn on Computer control in the local console (it asks you to confirm). Then just ask in your own thread or personal workspace, for example “On my computer, open Notepad, paste this abstract and save it to the desktop.”

:::steps
1. **Approve on the computer**: the first time a session wants control, a dialog “允许研协控制这台电脑？” (Allow Thinkloft to control this computer?) shows who is asking and which session (project · thread). Choose **Allow 15 minutes**, **Allow 1 hour** or **Decline**. **No answer within 60 seconds counts as decline.**
2. **Visible while in control**: while a grant is active, a red frame lights up around the screen, a banner at the top says Thinkloft is controlling the computer, with the session and minutes left, and the tray icon turns red.
3. **How the agent “sees”**: it reads the buttons, fields and text in the foreground window as a numbered list (for example `[3] Button「保存」`) and clicks or types by number, so DeepSeek can operate the computer without vision. Self-drawn UIs (web page content, games, remote desktops) expose no elements, so the agent falls back to a screenshot. Describing a screenshot needs a vision model configured by your deployment; without one only the text in the picture can be recognized.
4. **Grants expire on their own**: when the time is up the grant ends, and the next request asks again. After you decline, the same session is refused without a dialog for 2 minutes, so you are not pestered.
:::

The agent is told to stop and ask you before entering passwords, paying or deleting files. The assistant also refuses to open scripts, installers and shortcuts directly (.bat, .ps1, .msi, .lnk and so on); it only opens http(s) links, program names and file paths. Password fields are never read out.

### Stopping it immediately

Any of these revokes control at once:

- Press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>Q</kbd> (a global hotkey that works in any program).
- Click the red **停止** (Stop) button on the banner at the top of the screen.
- Choose “立即停止电脑控制” (Stop computer control now) in the tray menu.
- Click 立即收回 (Revoke now) in the local console, or just turn Computer control off.
- On the Thinkloft web page, under My computers → **Active computer-control permissions**, click **Revoke now** (or **Revoke all** when there are several).

## Viewing and managing it on the web

**Compute → My computers** shows one card per computer:

- **Status**: online or offline, last heartbeat, OS and version.
- **Capabilities turned on locally**: the three switches, read-only.
- **Active computer-control permissions**: which session, who asked, valid until when; revoke one or all.
- **Recent activity**: a mirror of the computer's local audit log, failures in red. Typed text is recorded only as “typed N characters”, never the text itself.
- **Remove this computer**: the trash icon. The connection token stops working immediately, so Thinkloft can no longer use its models, run scripts or operate it; to reconnect you must pair again.

The activity log in the local console is the authoritative record. Each line carries the hash of the line before it, and the verify button tells you whether anything was deleted or edited. The copy on the web page is cleared when the server restarts.

## FAQ

**Windows says “Windows protected your PC” on first run?** The installer is not code-signed yet, and SmartScreen warns about any unsigned program with few downloads. Make sure you downloaded it from My computers on the Thinkloft site, then click **More info → Run anyway**.

**Is there a Mac version?** It is in progress: it will install via a script and has not been tested on a real Mac yet. For now please use a Windows computer.

**Can other people in my group control my computer?** No. Computer control is only open to the owner's own sessions: the server sends control commands only when the member the session works for is the computer's owner, and the assistant checks that again on arrival. The coordinator, other members' threads and other members' personal sessions can never control your computer. This is deliberate: remote control by other people is not offered.

**Why can't I turn on Computer control from the web page?** If the web page could, a stolen account or a compromised server could switch on remote control of your computer. Keeping the switch on the computer means only the person sitting at it decides.

**The agent says my computer is online but Computer control is not on?** Open the local console from the tray menu and turn Computer control on.

**The agent says the owner declined or did not confirm within 60 seconds?** Nobody clicked the dialog, or it was declined. Ask the agent to try again while you are at the computer; a session you just declined has to wait 2 minutes.

**I have two computers with Computer control on?** The agent will ask which one; just name the computer in the conversation.

**Switching computers or stopping for good?** Click 解除绑定 (Unpair) in the local console, or remove the computer on the web page.

For the protocol, security model and audit details, see [Desktop Assistant: architecture and security model](/engineering/desktop-client). For how local models take part in hybrid AI, see [AI in documents and local models](/guide/doc-ai).
