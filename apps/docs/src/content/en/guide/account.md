---
title: "Account, avatar, appearance and language"
description: "Change your name and avatar, pick an identity color, switch color scheme and light/dark mode, switch between Chinese and English, reset your password and sign out. These settings follow you, not a project."
group: "Settings & Admin"
order: 580
updated: 2026-11-25
---

This page covers settings that belong to you alone. They apply in every project, nobody else can change them, and nobody else sees your appearance preferences.

| To do this | Go to | Stored in |
|---|---|---|
| Change name, avatar, identity color | Avatar menu → "Profile & appearance" → "Profile" | Your account (follows you across devices) |
| Change color scheme, material, mode | "Appearance" on the same page | This browser |
| Switch 中文 / English | "Switch to English / 切换到中文" in the avatar menu, or "Interface language" under "Appearance" | This browser |
| Forgotten password | "Forgot password" on the sign-in page | Your account |
| Sign out | Bottom of the avatar menu, or the "Profile" card | This device |
| API tokens, group notifications | "Integrations" and "Notifications" in the "Personal" settings group | Your account; see [API tokens, MCP access and group notifications](/guide/integrations) |

## Opening personal settings

Click your avatar at the bottom left. Your email is at the top of the menu, and the first item is "Profile & appearance". On a phone, Settings opens on a directory first; pick "Profile & appearance".

The "Personal" group on the left of Settings has three entries: "Profile & appearance", "Integrations" and "Notifications".

## Profile

"Your profile, shared across all projects."

![Settings → Profile & appearance: name and avatar](shots/settings-profile.webp)

### Name

What people in your group call you, up to 40 characters and not empty. Your name appears on messages, document collaborator lists, the member list and @mentions.

### Avatar

Three kinds:

| Kind | How to choose |
|---|---|
| Initials | The first character of your name on your identity color |
| Preset avatars | Six groups: People, Creatures, Robots, Pixel & voxel, Planets & scenery, Geometric. Click one, or click "Surprise me" |
| Uploaded image | Click "Upload image" and pick a PNG, JPG, WebP or GIF |

Uploaded images are cropped to a square automatically. **An upload takes effect immediately** ("Avatar updated"), with no need to save; it then stays at the front of the choices as "My image", so you can switch back to it later.

After choosing initials or a preset, click "Save changes" at the bottom of the card to apply it.

Upload errors:

| Message | Cause |
|---|---|
| Choose an image | The file isn't an image |
| This image is too large. Choose one under 20 MB | The original is over 20 MB |
| This image cannot be read. Choose a PNG, JPG or WebP image | Corrupt file or unsupported format (e.g. HEIC) |
| Your browser cannot process this image | Try another browser or another image |

Images are shrunk in the browser before upload, so most photos under 20 MB work.

Preset avatars come from DiceBear's open-source artwork (CC0 and other commercially usable licences).

### Identity color

The background of your initials avatar, and also **your cursor color** in collaborative documents. When several people edit a document at once, this color shows who is where. If you clash with someone in your group, pick another.

After changing your name or identity color, click "Save changes"; you see "Profile updated". Click "Discard changes" to abandon them.

## Appearance

"Preferences are saved in this browser." A new computer or browser needs setting up again.

| Item | Options |
|---|---|
| Color scheme | Fudan blue, Graphite, Warm paper |
| Material | Glass, Solid |
| Mode | Light, Dark, System |
| Interface language | 中文, English |

Changes apply instantly with no save. "Reset to default" at the top right restores every default.

:::tip Laggy screen or washed-out projector
The "Glass" material uses translucent blur, which can lag on older machines or look grey on a projector. "Solid" is clearer and smoother.
:::

## Switching language

Two ways:

- "Switch to English" in the avatar menu ("切换到中文" when the interface is in English);
- "Interface language" under "Appearance".

The page **reloads once** and the whole interface switches. The choice is remembered in this browser.

Only interface text changes. Messages and documents you and your classmates write are not translated; the language agents reply in depends on the language you use and on the conventions in [project instructions](/guide/memory).

## Password

There is no "change password" in personal settings. To change it, sign out and click "Forgot password" on the sign-in page:

:::steps
1. **Enter your email**: the one you registered with, then click "Send reset link".
2. **Check your inbox**: if that email is registered with Thinkloft, you receive a password reset email. Nothing? Check spam, or make sure the address is right and try again.
3. **Set a new password**: open the link in the email, enter the new password twice, and click "Update password".
:::

- Reset links are valid for 30 minutes and can be used only once; an expired link says "This reset link is invalid or has expired", with "Send a new reset email".
- New passwords need at least 8 characters, not all digits or the same character.
- For your security, after the change **all devices are signed out**, and you sign in again with the new password.

## Signing out

"Sign out" at the bottom of the avatar menu, or under the "Profile" card. It signs out this device only; other devices stay signed in. To sign out everywhere, go through the "Forgot password" flow above.

## FAQ

**On a new computer my color scheme is back to default.**
Appearance and language are stored in the browser, not your account. Pick them again on the new computer.

**I want to change my registered email.**
Email can't be changed in personal settings. Contact Thinkloft Support through "Send feedback" in the avatar menu; see [Feedback center and changelog](/guide/feedback).

**Some words are still in Chinese in the English interface.**
Project content, names people chose and some venue names are not translated. If a button or message is untranslated, please send feedback.

## Related pages

- [API tokens, MCP access and group notifications](/guide/integrations)
- [Feedback center and changelog](/guide/feedback)
