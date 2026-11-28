---
title: "Members, roles and invites"
description: "A project has four roles, owner, advisor, member and guest. What each role can do, how to bring people in with invite links, how to change roles and remove members, and the common errors when accepting an invite."
group: "Settings & Admin"
order: 500
updated: 2026-11-25
---

The unit of collaboration in Thinkloft is the **project**. One person can join several projects and has one role in each. The only way in is an **invite link**; there is no "request to join".

## The four roles

| Role | Shown as | Typical person |
|---|---|---|
| owner | Owner | Whoever created the project, or the student / teacher leading it |
| advisor | Advisor / senior student | The supervisor, or a senior student running the project |
| member | Members | Classmates working on the project |
| guest | Guest | Collaborators or observers who read but don't change anything |

### Who can do what

| Ability | Owner | Advisor | Member | Guest |
|---|:-:|:-:|:-:|:-:|
| View project content, threads, documents, usage page | ✓ | ✓ | ✓ | ✓ |
| Send messages, write documents, work with agents | ✓ | ✓ | ✓ | |
| Add / delete standing rules | ✓ | ✓ | ✓ | |
| Change project details and visibility | ✓ | ✓ | | |
| Edit coordinator instructions and project memory | ✓ | ✓ | | |
| Generate invite links, manage members | ✓ | ✓ | | |
| Manage scheduled tasks, models, MCP connections and other agent settings | ✓ | ✓ | | |
| Manage team credits and member monthly caps | ✓ | ✓ | | |
| Change an owner's role, make someone an owner | ✓ | | | |
| Delete the project | ✓ | | | |

In Settings, people without permission see greyed-out forms and "Only owners and advisors can change this".

:::note The only difference between advisor and owner
Advisors have nearly every management right an owner has, with two exceptions: they cannot touch owners (change their role, remove them, or promote someone to owner), and they cannot delete the project.
:::

## Inviting people

### Generating an invite link

:::steps
1. **Open**: avatar at the bottom left → "Project settings", then "Invites" in the "Project" group.
2. **Pick a role**: "Advisor / senior student", "Members" or "Guest". You cannot invite someone directly as owner; change their role after they join if needed.
3. **Email (optional)**:
   - filled in: only an account with that email can use it, and **only once**;
   - left empty: a **general link** that anyone who has it can use until it expires.
4. **Click "Generate invite link"**. You see "Invite link generated" with the link; click "Copy link" and send it.
:::

Invite links expire after 7 days.

:::tip General or targeted link?
To bring in the whole lab group from a group chat, use a general link with "Members". For an outside collaborator or someone who should only look, use a targeted link with "Guest". A forwarded general link lets anyone in until it expires, so share it with care.
:::

### Sent invites

"Sent invites" lists every invite: role, email (or "General link · Anyone can use"), created time, expiry time and status:

| Status | Meaning |
|---|---|
| Pending | Nobody has used it yet |
| Accepted | The targeted invite has been used |
| Overdue | Past its 7 days |

You can copy a link again at any time. Once accepted, the person appears in the member list.

### Accepting an invite

When someone opens the link:

- **signed in**: they join and land on the project page;
- **not signed in**: they go to the sign-in page first (with a link to register if they have no account) and come back to accept automatically;
- **already a member**: they go straight into the project without joining twice.

If accepting fails, the page says "This invite can't be used" with the reason:

| Reason | What to do |
|---|---|
| Invalid invite link. | The link is mistyped or the invite was withdrawn. Ask an owner for a new one |
| This invite link has expired. | Older than 7 days. Ask an owner for a new one |
| This invite was sent to a different email address. | Targeted invites only work for the named email. Sign in with that account, or ask for a general link |
| This invite link has already been used. | Targeted invites work once |
| You've been removed from this project. Ask an admin for a new invite link. | You were removed after this link was created; an old link can't bring you back |

## Managing members

"Members" in the "Project" group. The list is sorted by role (owners, advisors, members, guests); each row shows name, email and join date, and your own row carries a "You" badge.

![Settings → Members](shots/settings-members.webp)

### Changing roles

Owners and advisors change a role from the dropdown at the right of each row; you see a confirmation such as "Set X as Members". Limits:

- advisors cannot change an owner's role or make anyone an owner; the dropdown says "Advisors can't change owners";
- a project needs at least one owner, so the last owner cannot be demoted: "A project needs at least one owner".

To hand a project over, first make the other person an owner, then change yourself to advisor or member.

### Removing members

Click "⋯" at the end of the row → "Remove from project" and confirm; the person loses access immediately. You cannot remove yourself here.

Messages and documents a removed person wrote are kept. Old invite links they hold no longer bring them back; an owner or advisor must send a new invite.

## Project details and visibility

"Project details" in the "Project" group:

| Field | Notes |
|---|---|
| Project name | Required |
| Icon | An emoji or a short string |
| Project color | The project's colour in the sidebar |
| Project description | A sentence or two on what the project studies |
| Research field (optional) | Comma-separated, up to 30 |
| Visibility | "Invited members only": only invited members can see the project; "Visible to team": everyone on the team can find it, but joining still requires an invite |

Only owners and advisors can change these; click "Save changes" to apply.

### Deleting the project

At the bottom, "Danger zone" → "Delete project", visible to **owners** only. All members lose access immediately and the project disappears from everyone's list.

## FAQ

**I want my advisor in, but they only want to watch.**
Invite them as "Guest". Guests can see everything but can't post or change anything. Switch them to "Advisor / senior student" later if they start taking part.

**A classmate says the link does nothing / won't let them in.**
Ask them for the reason shown under "This invite can't be used" and check the table above. The most common cause is signing in with a different email than a targeted link names.

**Why can't I see the form on the Invites page?**
Only owners and advisors can invite. Everyone else sees "To add someone to the project, ask the project owner or an advisor to generate an invite link."

**Can I withdraw an invite I already sent?**
There's no withdraw button in the interface today. Targeted invites stop working after one use; general links expire after 7 days. If a link leaks and someone joins by mistake, remove them (the old link then no longer works for them).

**Can I leave a project myself?**
There's no "leave project" button in Settings; ask an owner or advisor to remove you.

**Our owner has left the university and nobody can manage the project.**
Advisors can still manage members, invites and agent settings, but only an owner can appoint a new owner. Hand over ownership before the owner leaves.

## Related pages

- [Credits, top-up and usage](/guide/billing): team credits and member monthly caps
- [Project instructions and project memory](/guide/memory)
