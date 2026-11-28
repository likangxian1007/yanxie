---
title: "API tokens, MCP access and group notifications"
description: "Connecting Thinkloft to the outside world. API tokens let scripts and personal agents read and write your projects, MCP lets clients like Cursor work with Thinkloft directly, MCP connections give agents external tools, and group notifications push project activity to Feishu, WeCom or DingTalk groups."
group: "Settings & Admin"
order: 540
updated: 2026-11-25
---

Thinkloft connects to outside systems in four ways, each with its own direction and purpose:

| Method | Direction | What for | Where | Who |
|---|---|---|---|---|
| API tokens | Outside → Thinkloft | Scripts and personal agents read and write your projects over HTTP | Settings → "Personal" → "Integrations" | Everyone, for themselves |
| MCP access | Outside → Thinkloft | MCP clients such as Cursor read projects and post messages directly | Same | Everyone, for themselves |
| MCP connections | Thinkloft → outside | Let Thinkloft's agents call external tools (e.g. Zotero) | Settings → "Agents" → "MCP connections" | Project scope: owners, advisors; personal scope: members |
| Group notifications | Thinkloft → outside | Post a message to a Feishu / WeCom / DingTalk group when something happens in a project | Settings → "Personal" → "Notifications" | Everyone, for themselves |

API tokens, MCP access and group notifications must be switched on by the deployment. When they are off, the "New" button is greyed out and the page says the feature isn't enabled on the server yet.

## API tokens

![Settings → Integrations: API tokens and MCP (token names blurred)](shots/settings-integrations.webp)

### What they are

An API token is a key card for scripts and personal agents. A token **belongs to your account**: it can never do more than you can do in the browser, and if you are removed from a project, the token loses access to it too.

### Creating one

:::steps
1. **Open**: avatar → "Profile & appearance", then "Integrations" in the "Personal" group, and click "New token".
2. **Name**: only you see it, to tell tokens apart, e.g. "My dots".
3. **Allow writes**: off by default, making the token read-only. Turn it on to allow sending messages and editing content.
4. **Scope**: "All projects" or "Specific projects" (pick at least one).
5. **Expiry**: 30 days, 90 days (default), 365 days or "Never expires". An expired token stops working and must be regenerated.
6. **Click "Generate token"**.
:::

The token text appears, looking like `srh_pat_…`. **It is shown only this once**; after you close the window it can never be seen again, only regenerated. Click "Copy token", paste it into your MCP / HTTP config or script, then click "I've saved it".

:::danger A token is as good as your login
Don't post it in group chats, commit it to Git, or put it in shared documents. If you suspect a leak, revoke it immediately.
:::

### Using it

Put the token in the `Authorization` header; it works just like being signed in:

```bash
curl -s "https://<your-site>/api/v1/projects" \
  -H "Authorization: Bearer srh_pat_…"
```

Replace `<your-site>` with your Thinkloft address. If you get your project list back, the token works.

### Limits

| Limit | Value |
|---|---|
| Tokens kept per person | Up to 20 (revoked ones don't count) |
| Calls per token per minute | 120 by default; beyond that you get 429 and are told to wait |
| Read-only tokens | Can only read, never post or change anything |
| Project-limited tokens | Cannot touch other projects |

### List and revocation

Each row shows the name, the first characters after `srh_pat_`, "Read-only" or "Read & write", "All projects" or the number of projects it is limited to, and when it was last used (or "Never used").

Click the delete icon at the end of the row to revoke. It stops working immediately, agents using it get 401 at once, and this cannot be undone. Revoked and expired tokens stay in the list tagged "Revoked" or "Overdue".

## MCP access: letting AI clients use Thinkloft

If the deployment has MCP switched on, the Integrations page shows a "Connect an AI agent (MCP)" card. Paste its config into an MCP-capable client such as dots or Cursor, and the client can read projects and post messages on its own:

```json
{
  "mcpServers": {
    "研协": {
      "type": "http",
      "url": "https://…/api/v1/mcp",
      "headers": { "Authorization": "Bearer srh_pat_…" }
    }
  }
}
```

The URL on the page is built from the site you are using, so just click "Copy MCP config" rather than typing it, then replace `srh_pat_…` with your own token.

Tools available to the client:

| Tool | Does | Needs write |
|---|---|---|
| `list_projects` | Lists projects you can access | |
| `get_project` | Reads a project overview | |
| `get_timeline` | Reads the Hub timeline | |
| `get_thread` | Reads a thread and its messages (personal threads only by their owner) | |
| `read_document` | Reads a document | |
| `list_inbox` | Reads your Inbox | |
| `post_message` | Posts a message | ✓ |
| `mark_inbox_done` | Marks your own reminder as handled | ✓ |

- With a read-only token the client **doesn't even see** the write tools.
- Writes have a daily cap per token (200 by default); once reached you get "This token has used up today's write quota. Reads are unaffected."
- MCP accepts tokens only, never a browser session.

## MCP connections: external tools for agents

This is the other direction: **Thinkloft's agents** call external MCP servers, such as reference managers or database queries.

Open: Project settings → "Agents" group → "MCP connections" → "Add server".

| Field | Notes |
|---|---|
| Scope | "Project": available to every project member's agents, created by owners and advisors only; "Personal": only applies to your own personal sessions, and others can't see it |
| Name | The tool prefix agents see, e.g. `zotero`. Letters, digits, underscores and hyphens only, up to 32 characters |
| Description | What it does (optional) |
| Transport | HTTP, SSE (legacy) or stdio |
| Server URL | For HTTP / SSE, starting with http(s) |
| Request headers | For authentication, e.g. an API key |
| Commands, arguments, environment variables | For stdio. A stdio server is a child process started on the server, and the deployment must allow it |
| Which agents can use it | For project scope: Coordinator, Thread agent, Personal agent; at least one |

After saving, Thinkloft connects and reads the tool list. Each server shows a status: "Connected" (with the number of tools read), "Connecting", "Not connected" or "Error". On error, click "Reconnect".

On a connected server you can disable individual tools; you can also disable the whole server (it disconnects and agents can't see its tools) or delete it (saved secrets are deleted too). Guests cannot add MCP servers.

## Group notifications

### What they are

Paste the URL of a **custom bot** from a Feishu, WeCom or DingTalk group, and the group gets a ping when something happens in a project. Useful when the lab has a working group chat and people don't keep Thinkloft open.

:::warning Everyone in the group can see it
Notifications go to the whole group, so they carry only an event summary and a link, **never content excerpts**. Side chats, personal threads and other people's inboxes are never sent out; if you are removed from a project, pending notifications for it are dropped.
:::

### Add the bot in the group first

| Platform | Steps |
|---|---|
| Feishu | Group → Settings → Group bots → Add → Custom bot → copy the URL it gives |
| WeCom | Group settings → Group bots → Add → copy the webhook URL (starts with qyapi.weixin.qq.com) |
| DingTalk | Group settings → Smart group assistant → Add bot → Custom → copy the webhook URL |

You need to be a group admin to add a bot. Only **custom bots (group webhooks)** are supported, and each posts only to its own group; enterprise "app bots" are not supported.

**Security settings** (the step people most often get wrong):

| Option | What to enter |
|---|---|
| Custom keyword | 研协. Every message starts with 【研协 Thinkloft】, so any other keyword makes every message fail |
| IP allowlist | The Thinkloft server's outbound public IP (ask your admin), not your own computer's IP |
| Signature verification | **Not supported**; with it on, every send fails. Use a keyword or IP allowlist instead |

### Creating a subscription

:::steps
1. **Open**: avatar → "Profile & appearance", then "Notifications" in the "Personal" group, and click "New subscription".
2. **Name**: e.g. "Lab notifications group", up to 40 characters.
3. **Platform**: Feishu, WeCom or DingTalk.
4. **Group bot URL**: paste the URL you copied. It must be an `https://` address on the platform's official domain, or it is rejected. The URL contains a secret, so after saving only a masked version is shown.
5. **Project**: leave empty for all projects you're in.
6. **Notify me about**: by default only "Mentions, decisions, and claim conflicts"; tick others by hand: "New messages", "Thread updates", "Decision card status changes", "Claim conflicts", "Report updates".
7. **Save**, then click "Send test" on its row and check that the group receives the test message starting with 【研协 Thinkloft】.
:::

Each person can keep up to 3 subscriptions.

### Not receiving anything

Open the subscription's "Delivery log" to see the last 50 sends: "Success", "Failed" (with the platform's reason), "Retry pending", "Abandoned".

| Cause | Fix |
|---|---|
| Keyword mismatch | Check the keyword is 研协 (Feishu returns an error code like 19024) |
| Signature verification on | The platform returns a signature error; turn it off and use a keyword |
| IP not on the allowlist | Add the server's outbound public IP |
| Bot deleted or invalid | The platform says the token is invalid; add the bot again and use the new URL |
| "New subscription" is greyed out | The server hasn't enabled the feature; ask your admin |

Failed sends are retried automatically after 1 minute, 5 minutes, 30 minutes, 2 hours and 6 hours, 5 times in all. After 20 consecutive failures the subscription is disabled automatically; switch it back on once fixed.

## FAQ

**I lost the token text.**
It can't be recovered. Revoke the old token and generate a new one.

**My script suddenly gets 401.**
The token was revoked or expired, or you were removed from that project. Check the token's status on the Integrations page.

**My MCP client doesn't show `post_message`.**
You're using a read-only token. Create one with "Allow writes" on.

**Whose name is on messages sent with a token?**
Yours.

**Could group notifications leak my paper?**
No. Only an event summary (who did what in which project) and a link are sent, never content.

## Related pages

- [Inbox and notifications](/guide/inbox): the events group notifications push by default
- [Members, roles and invites](/guide/members)
