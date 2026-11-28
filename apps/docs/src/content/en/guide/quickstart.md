---
title: Five-minute quickstart
description: Start by signing up, then create a project, invite teammates, raise your first request in the Hub, follow the thread's progress, and all the way to getting the output.
group: "Getting Started"
order: 20
updated: 2026-11-24
---

This page walks you through the shortest path: sign up → create a project → invite teammates → raise your first request in the Hub → follow the thread → get the output. You don't need to install anything; open [co.thinkloft.io/app](https://co.thinkloft.io/app/) in a browser to start.

:::tip Already have an invite link?
Click the invite link your group sent you and sign up or sign in as prompted. After signing up you join that project automatically, so you can skip "Create a project" and "Invite teammates" and start from step four.
:::

## Step 1: Sign up

:::steps
1. **Open the sign-up page**: on the sign-in page, click **Sign up** after "Don't have an account?".
2. **Fill in your details**: for **Name**, use what people in your group usually call you, up to 40 characters. For **Email**, use the address you check most. **Password** must be at least 8 characters, not all digits, and not all the same character.
3. **Create the account**: click **Create account**. You're signed in automatically once it succeeds.
:::

New accounts get a one-time gift of **14,000 credits** (1 credit = US$0.001), enough to try the whole flow first. Check your balance under **Balance & top-up** in the account menu; see [Balance and top-up](/guide/billing).

### Messages you may see when signing up

| Message | Cause | What to do |
| --- | --- | --- |
| Invalid email format. It should look like you@lab.edu.cn | The email is missing the @ or the domain | Check the spelling and enter it again |
| At least 8 characters, not all digits or the same character | The password is too simple | Use a longer password that mixes letters and digits |
| Sign-up failed. Please try again later. | A temporary network or service problem | Wait and try again; if it keeps happening, see [Troubleshooting](/faq/troubleshooting) |

There's a cap on sign-ups from the same network exit per hour. A whole lab opening accounts at once usually won't hit it. If you are rate-limited, the message says how long to wait.

## Step 2: Create a project

If you don't belong to any project yet after signing up, you'll see the **Create a new project** page. If you're already in another project, click the project name at the top of the sidebar and choose **New project** in the **Switch project** menu.

:::steps
1. **Project name**: give the project a name, for example "Medical image segmentation".
2. **One-line description**: say what you're researching and what the goal is, for example "Diffusion models for medical image segmentation". The coordinator uses this sentence as background, so it's worth being specific.
3. **Research field (optional)**: for example "Public health, information science".
4. **Icon & color**: pick an icon and color that are easy to recognize; they're used in the sidebar and the project list.
5. **Create project**: click **Create project** to enter the new project's Hub. You are the owner of this project.
:::

If you see "Couldn't create. Please try again later.", it's usually a network problem; refresh and try again.

:::note Don't want to create a project yet
The **Create a new project** page also has **Use personal library for now**. You can organize papers in your personal library first, and join a project when someone in your group sends you an invite.
:::

## Step 3: Invite teammates

Only the owner and advisors can send invites.

:::steps
1. **Open the invite page**: click the member avatars on the right of the top bar, then **Invite members** in the **Project members** popover; or go to Settings → Invites.
2. **Pick a role**: **Role** can be Member, Advisor / senior student, or Guest. An owner can't be created through an invite.
3. **Enter an email (optional)**: with an email, the link works only for that address and only once. Without one, a **General link** is generated that anyone who has it can use to join while it's valid.
4. **Generate and send**: click **Generate invite link**, then **Copy link**, and send it by WeChat or email.
:::

Invite links are **valid for 7 days**. Sent invites are listed under **Sent invites**, marked **Pending**, **Accepted** or **Overdue** (expired), and you can copy them again at any time. Once someone accepts, they appear in the member list.

:::warning Anyone with a general link can join
A general link can be used by several people while it's valid. When you only want a specific person to join, enter their email to generate a targeted link.
:::

### What the invitee may see when opening the link

| Message | Cause | What to do |
| --- | --- | --- |
| Invalid invite link. | The link was copied incompletely, or it was deleted | Copy the full link again |
| This invite link has expired. | More than 7 days have passed | Ask the owner or an advisor to generate a new one |
| This invite was sent to a different email address. | It's a targeted link, but the invitee signed in with another email | Sign in with the invited email, or ask for a general link |
| This invite link has already been used. | A targeted link can be used only once | Ask them to generate a new one |
| You've been removed from this project. Ask an admin for a new invite link. | You were removed from the project after the link was generated | The old link is no longer valid; you need a new one |

More on roles and member management in [Members and invites](/guide/members).

## Step 4: Raise your first request in the Hub

The Hub is the conversation stream shared by the whole group, and it's also the project's home page.

![The Hub composer: model, context usage and balance at the bottom left, attachments and send on the right](shots/hub-composer.webp)

:::steps
1. **State the request clearly**: in the input box at the bottom (placeholder "Describe what you need to the Coordinator..."), write the goal, the data to use and the constraints. For example: "Reproduce MedSegDiff's Dice on BraTS, using our group's split in `data/brats2021`".
2. **Attach materials (optional)**: click the attachment button on the input box, or drag files into the input box, or paste a screenshot. Each message can have at most 20 attachments, each file up to 20 MB.
3. **Send**: press <kbd>Enter</kbd> to send, <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line. Pressing Enter while choosing characters in a Chinese input method won't send the message by mistake.
:::

While the Hub is still empty, the middle shows "Start with a source or a question". Clicking **Analyze a source** fills the input box with "Please analyze this source:"; then paste the material or attach a file.

After sending, you'll see under your message:

- "Sent, waiting for the Coordinator to pick it up…": the coordinator has it in its queue.
- The coordinator's acknowledgement: a one-line reply, a reaction, or a thread card. Any work that needs doing becomes a thread card.

:::tip The more specific the request, the less rework
The coordinator passes your exact words to the thread agent and doesn't expand on them for you. Saying "what you want, who it's for, what format" saves far more effort than "take a look at this for me". More on writing requests in [How the coordinator works](/guide/coordinator).
:::

## Step 5: Follow the thread's progress

The thread card hangs under your original message, and at a glance you can see:

![The thread list: each thread's status, owner and last update](shots/threads.webp)

- **Status dot and status**: In progress, Needs your action, Awaiting sign-off, Done, Error.
- **Current step**: the line in the thread agent's plan checklist it's working on.
- **Progress bar**: how much of the checklist is done.
- **Reply count**.

Clicking the card opens the thread in the side panel on the right without leaving the Hub. For the full page, click **Open in full page** in the panel, or go to the list from **Threads** in the sidebar.

Under the card are three quick buttons:

| Button | What it does |
| --- | --- |
| Add conditions | Open the thread and give the agent new requirements |
| Stop run | Appears while the agent is running; stops this round immediately |
| Activity log | See what the agent read and where it made changes in each round |

If an "Awaiting your decision" card appears in the thread, there's a fork only you can decide. Click an option and the agent continues with your choice. The decision card also goes to your Inbox.

Full thread usage is in [Threads](/guide/threads).

## Step 6: Get the output

When the thread finishes, the agent replies in the thread with a one-line conclusion and links to documents, files or research space records. You can find the output in three places:

- The **View this result** card under your original message in the Hub.
- The **Outputs** tab of the thread details: its **Outputs** section lists the documents and files delivered this time, and **changes** lists every place the agent wrote or modified.
- **Docs** in the sidebar: documents written by agents sit alongside those written by teammates.

If you're not happy with the result, reply in the thread with additional conditions and the thread starts working again. If the thread has already been marked as resolved, the input box notes "Adding conditions will reopen this discussion"; once you send, the thread is reopened.

## Next steps

- [Using Thinkloft on your phone](/guide/mobile)
- [My workspace](/guide/workspace): think it through privately first, then share with the team.
- [Team discussion](/guide/discussion): a channel for people only that agents can't read.
- [Slash commands](/guide/slash-commands): use commands like `/model` and `/goal` in the input box.
