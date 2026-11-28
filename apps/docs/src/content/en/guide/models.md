---
title: "Models and providers"
description: "Which LLMs Thinkloft can use, how platform models differ from project-configured ones, how to connect your lab's own model API, and what to check when “Test connection” fails."
group: "Settings & Admin"
order: 510
updated: 2026-11-25
---

Thinkloft's agents and Document AI are not tied to one model vendor. The models a project can use come from two places:

| Source | Badge | Configured by | Available to | Billing |
|---|---|---|---|---|
| Platform | "Environment variables" | The Thinkloft deployment | Every project | Charged in credits by usage |
| Project | "Project" | A project owner or advisor, in Settings | That project only | **Not charged** (your own API account pays) |

::diagram[model-routing]

## Platform models

These models are offered by default (the deployment may add or remove some; "Settings → Model" shows what you actually have):

| Model | Provider | Notes |
|---|---|---|
| DeepSeek V4.1 Flash | DeepSeek | Fast and cheap, good for everyday chat and tool calls. **Default model** |
| DeepSeek V4 Pro | DeepSeek | Stronger reasoning and long-horizon planning for complex research tasks |
| 通义千问 3.7 Plus (Qwen) | OpenRouter | Alibaba's Qwen, Chinese writing and general tasks |
| 智谱 GLM-5.3 | OpenRouter | Zhipu GLM, good value |
| Kimi K2.6 | OpenRouter | Moonshot Kimi, long text and tool calls |
| Claude Sonnet 5.5 | OpenRouter | Anthropic Claude, writing and code |
| GPT-5.6 Terra | OpenRouter | OpenAI GPT, strong all-round |
| Gemini 3.8 Flash | OpenRouter | Google Gemini, fast |

Approximate credits per million tokens for each model are listed under "Model prices" on the "Balance & top-up" page; see [Credits, top-up and usage](/guide/billing).

Why DeepSeek is the default and why these models, see [Model routing and selection (engineering)](/engineering/models#why-deepseek-is-the-default).

## Where to look and where to switch

![Settings → Model: workspace defaults above, each provider's models below](shots/settings-models.webp)

| To do this | Go to | Who |
|---|---|---|
| See which models this project has | Settings → "Agents" group → "Model" | Everyone |
| Set default models for the coordinator and new threads | "Workspace defaults" on the same page | Owners, advisors |
| Switch the model or reasoning effort for one conversation | The model picker next to the input, or type `/model`, `/effort` | Anyone who can post |
| Connect your lab's own API | "Add provider" on the same page | Owners, advisors |

This page covers providers only.

## What the Model page shows

The top of the page reads "The LLM APIs agents call. Members can switch a session's model and reasoning effort with /model and /effort in the input box.", followed by the model and effort new sessions use by default.

Each provider ("Model providers") gets a card:

- name and badge: "Environment variables" (platform, read-only) or "Project" (configured in this project); "Disabled" if switched off;
- the API URL, "Key set" or "No key set", and "Reasoning params: DeepSeek / OpenAI-compatible / OpenRouter / No reasoning support";
- the model list: display name, model ID, description, a "Default" badge on the default model, and on the right the reasoning efforts it supports, with the default highlighted.

Platform cards say "Configured in deployment environment variables; read-only here".

### Reasoning effort

Thinkloft uses five levels: "No thinking", "Low", "Medium", "High", "Max". Each model supports only some of them:

| Models | Supported | Default |
|---|---|---|
| The two DeepSeek models | No thinking, Low, High, Max | High |
| OpenRouter models | No thinking, Low, Medium, High | Low |

If you pick a level a model doesn't support, it falls to the nearest one (DeepSeek with "Medium" actually uses "High"). What the interface shows is what is actually sent.

## Connecting your lab's own model

If your lab runs its own model (vLLM, Ollama and so on) or has an API key from some vendor, you can connect it to the project. **Any OpenAI-compatible Chat Completions API** works.

:::steps
1. **Open**: Settings → "Model" → "Add provider" at the top right.
2. **Name**: e.g. "Lab vLLM", up to 60 characters.
3. **Reasoning param format**: how reasoning effort is sent to the API; see the table below. If unsure, pick "OpenAI-compatible".
4. **API URL (Base URL)**: starts with `http://` or `https://` and usually ends in `/v1`, e.g. `https://api.example.com/v1`.
5. **API key**: can be left blank for local deployments that don't need a key. The key is stored on the server only and never shown again.
6. **Models**: at least one, up to 40. For each:
   - model ID (required): the `model` field sent to the API, e.g. `qwen3-max`;
   - display name (optional): what the picker shows;
   - description (optional): one line, e.g. "Long context, good for reading papers";
   - supported reasoning efforts: tick the levels this model can use.
7. **Enable**: on by default.
8. **Click "Add provider"**; you see "Added "…"". Then click "Test connection" on the card to confirm it works.
:::

Reasoning param formats:

| Format | What is sent |
|---|---|
| OpenAI-compatible | `reasoning_effort`; nothing when thinking is off |
| DeepSeek | Sends thinking and reasoning_effort (official DeepSeek API); "Medium" is sent as "High" |
| OpenRouter | Sends reasoning.effort (OpenRouter unified reasoning parameter); omitted when thinking is off |
| No reasoning support | Sends no reasoning params; the model has only the "No thinking" level |

If the API complains about an unknown parameter, switching to "No reasoning support" usually fixes it.

### Form errors

| Message | Cause |
|---|---|
| Enter a name | |
| Enter an API URL starting with http(s), e.g. https://api.example.com/v1 | The URL is malformed |
| Add at least one model | |
| Every model needs a model ID | A model row has no ID |
| Duplicate model "…" | The same model ID appears twice |
| "…" needs at least one reasoning effort level | A model has no level ticked |

### Test connection

"Test connection" on a card sends one request through that provider:

- success: "Connected · 320 ms";
- failure: "Connection failed", with the reason the API returned.

Common causes of failure:

| Symptom | Check |
|---|---|
| 401 / 403 | The API key is wrong or missing |
| 404 | `/v1` missing or doubled in the URL, or a mistyped model ID |
| Timeout, can't connect | The URL is only reachable from your computer (`localhost`, a campus intranet address), so the Thinkloft server can't reach it. The API must be reachable from the public internet |
| Unknown parameter | Wrong reasoning param format; try "No reasoning support" |

### Editing, disabling and deleting

Via "⋯" at the bottom right of the card:

- **Edit**: change the name, URL, models and so on. The API key field reads "Set. Leave blank to keep it, or enter a new one to replace it." To remove the key, click "Clear key" (it is cleared on save; "Undo clear" before saving).
- **Disable**: the switch at the top right of the card. When disabled, members can't pick these models, and sessions using them fall back to the default model.
- **Delete**: confirm "Delete provider "…"?"; sessions using these models fall back to the project's default model.

Platform providers have no edit, disable or delete, only "Test connection".

## How billing differs

- **Platform models** are charged in credits by usage, from team credits first, then personal credits.
- **Project-configured models** are not charged by Thinkloft. The credits hint next to the input says "This model is configured by your project and is not charged". Your own API account pays.

If credits run out, switching to a project-configured model lets you keep working. See [Credits, top-up and usage](/guide/billing).

## FAQ

**I don't see "Add provider".**
Only owners and advisors manage model providers. Everyone else sees a read-only list.

**I added a model but it isn't in the picker.**
Check that the provider isn't "Disabled", and refresh the page.

**Is a project API key safe?**
It is stored on the server only; no endpoint returns it to the browser, and editing only shows that it is set. Project members can use the model but can't see the key.

**A platform model suddenly can't be selected.**
The deployment may have changed the model list. Sessions that used it fall back to the default model automatically.

**Different models give very different answers to the same question.**
That's normal. DeepSeek V4.1 Flash is enough for everyday chat; for complex reasoning and long planning try DeepSeek V4 Pro, or raise the effort to "High" or "Max".

## Related pages

- [Credits, top-up and usage](/guide/billing)
- [Document AI](/guide/doc-ai): which features use the local model
- [Model routing and selection (engineering)](/engineering/models)
