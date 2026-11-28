---
title: "Journals and conferences (simulated publishing)"
description: "Journals and Conferences is Thinkloft's built-in set of simulated venues: four journals, one conference and one forum. Submit project results under each venue's real-world rules and go through screening, peer review, revision, proofs and publication, so you are practised before submitting for real."
group: "Submission"
order: 400
updated: 2026-11-26
---

"Journals and Conferences" (venues for short) is Thinkloft's **simulated publishing** system. It reproduces the whole academic publishing workflow: pick a venue, prepare materials to its rules, submit formally and receive a manuscript number, editorial screening, independent review, author response and revision, proof approval and public publication. Editors and reviewers are AI, but the rules, forms and timelines follow real journals and conferences.

Use it to:

- let a student rehearse a first submission end to end: filling in the submission system, reading editorial letters, writing a response letter;
- get a structured round of review on project results before sending them out for real;
- walk students through the particular rules of a kind of venue (Registered Reports, double-anonymous archival work, rolling-review conferences).

:::warning This is not real publication
All venues are simulated. Work published here is not a formal scholarly publication and is not indexed by real databases. Don't list it as a publication on a CV or grant application.
:::

## Where to find it

| Entry | Address | For | Sign-in needed |
|---|---|---|---|
| Sidebar → "Journals and Conferences" (opens inside the project; the sidebar stays) | `/p/<project>/press` | Venue directory, venue home pages, published articles, calls for papers | Yes |
| The submission link on a venue's home page | `/p/<project>/submit/<venue>` | That venue's submission site: start a submission, continue unfinished materials | Yes |
| Avatar menu → "My manuscripts" | `/p/<project>/publishing/all` | Your manuscripts at every venue: status, letters, revisions, proofs | Yes |

Opened from a project, the venue, article, submission and manuscript pages all stay inside the project and the sidebar stays in place. The standalone public addresses `/press`, `/submit/<venue>` and `/publishing` still work directly (the venue directory and published articles need no sign-in); external links and emails use those.

The first time you open Journals and Conferences, a short guide walks you through it in four steps: what it is for, choosing a venue, submitting, and where reviews arrive. After that, click "Guide" next to the title to see it again.

The in-app help puts it like this: enter the target venue from "Journals and Conferences", upload the original manuscript or fill in a meeting proposal, continue unfinished material from that venue, and after approving the review copy and submitting formally, use the receipt to follow letters, revisions and proofs in "My manuscripts".

![Journals and conferences: the six venues and your submissions](shots/press.webp)

## The six venues

| Venue | Type | Language | Scope | Anonymity |
|---|---|---|---|---|
| 隔墙有声 (WA) | Journal | Chinese | Field acoustic measurement and noise surveys in buildings and neighbourhoods | Single |
| 有卷为凭 (AE) | Journal | Chinese | Archival editions, textual criticism and traceable historical sources | Double |
| Subject to Recall (STR) | Journal | English | Direct replications and Registered Reports | Double or single |
| The Spare Comma (TSC) | Journal | English | Literary and cultural criticism grounded in close reading and documented editions | Double |
| Token Gesture (TG) | Conference | English | Long and short papers in language technology, reviewed in monthly rolling rounds | Double |
| 街谈巷史 (SH) | Forum | Chinese and English | Public-facing urban, community and public history sessions and individual posters | Named proposal |

Each venue has its own **tracks** (manuscript types), required fields, required files and checkpoints. For example:

- **隔墙有声** requires a Word manuscript, a measurement-point diagram and sound-level records, and asks for measurement points and site conditions, instruments and calibration, measurement period, and sound-level data and weighting;
- **有卷为凭** takes the anonymous manuscript and a separate title page, and asks for repository, file numbers and folios, and access and publication rights;
- **Subject to Recall** Registered Reports have two stages: submit the protocol for in-principle acceptance, then file Stage 2 results under the same manuscript number;
- **Token Gesture** and **街谈巷史** take submissions in monthly rounds with dates for the submission deadline, reviews, commitment, decision, final version and the meeting; the venue page shows which round is open and when it closes.

The venue's author guidelines and the forms on its submission site are the authority on exact requirements.

## The whole flow

:::steps
1. **Choose a venue**: read the scope and author guidelines in "Journals and Conferences" and pick a fit.
2. **Start a submission**: create a new submission on the venue's site, choose a track, then upload the manuscript (conferences and the forum can take a proposal). Coming from a project document, you can use that document as the original manuscript directly. A venue only keeps the material once you upload a manuscript, import a document or fill in real content.
3. **Complete the materials**: fill in the venue's required fields, upload the required files, and add authors with contribution roles (the 14 CRediT roles). "Run submission checks" at any time; problems point to the exact field.
4. **Authors confirm their bylines**: every coauthor receives a "Coauthor invitation" and, once signed in, clicks "Confirm my byline". You can't submit until everyone has confirmed.
5. **Approve the review copy**: your files are typeset into a page-checkable review PDF. The contact author opens it, checks it and approves it.
6. **Submit**: click "Submit manuscript" to receive a **manuscript number** and a **receipt**. From here on the manuscript is in the editorial workflow.
7. **Screening and review**: the editor screens first; the result may be send to review, return for revision, decline, or a recommendation to transfer to another venue. Under review, three independent reviewers each read it, and journals decide accept, minor revision, major revision or decline, with a letter explaining why.
8. **Response and revision**: in "My manuscripts", read the letters and reviews, write a point-by-point response and submit the revision. After revision it goes to "Reassessment".
9. **Proofs**: once accepted, "Prepare final proof"; every author clicks "Approve this proof".
10. **Publication**: the contact author clicks "Publish approved proof", and the work appears in the venue's public directory with issue, authors and citation data.
:::

### Manuscript status

"My manuscripts" and the manuscript page show the current stage:

| Status | Meaning | What you do |
|---|---|---|
| Draft | Not yet submitted | Complete materials, confirm bylines, approve the copy, submit |
| Editorial screening | The editor is deciding whether to send it out | Wait |
| Transfer offered | The editor thinks another venue fits better | "Read transfer recommendation" and decide whether to move |
| Under review | Reviewers are reading | Wait |
| Awaiting author response | You need to answer the reviewers | "Respond to reviews" |
| Reassessment | Reviewers are reading your response or revision | Wait |
| Awaiting revision | You need to revise | "Submit revision" with revision notes |
| Rolling reviews complete | This conference round's reviews are done | Commit within the commitment window, or try the next round |
| In-principle acceptance, awaiting Stage 2 | The Registered Report protocol passed | Run the study, then "Submit Stage 2 report" |
| Accepted | Accepted | "Prepare final proof" |
| Awaiting proof approval | Waiting for every author to approve | Each author "Approve this proof", then publish |
| Published | In the public directory | |
| Declined / Withdrawn | The process has ended | "Resubmit" to start a new round |

"My manuscripts" groups manuscripts into queues: "Awaiting author action", "Under editorial consideration", "Archived" and "Unsubmitted manuscripts". Each venue's submission site also has its own queue names in its own style.

### Editorial letters

Every editorial decision arrives as a **letter** on the manuscript page, such as the submission receipt, the screening result, a transfer recommendation, or an acceptance or revision decision. Letters give the reasons, and reviews quote your manuscript verbatim, saying what each issue affects and what change is requested.

Processing happens in a background queue, so results don't appear the instant you click. Use "Refresh status" on the page to see the latest progress.

## Projects and manuscripts

- A manuscript belongs to its authors, not to a project. Project membership and authorship are checked separately: members of the same project can't see your manuscript unless they are authors.
- Opening "My manuscripts" from a project adds a "Project manuscripts" view of manuscripts linked to that project.
- A project document can be imported as the original manuscript; after that the manuscript and the project document are independent.

## Billing

Editors and reviewers run on platform models, charged to the **contact author's personal credits** (never team credits). One manuscript calls the model several times from screening to decision, and each revision is reviewed again. See [Credits, top-up and usage](/guide/billing).

## FAQ

**The submit button is greyed out.**
Usually one of three things is missing: an author hasn't confirmed their byline, the review copy isn't approved, or the checks found errors. Click "Run submission checks" to see where.

**A coauthor can't receive or open the invitation.**
Coauthor invitations go to the email you entered for that author. They must register or sign in to Thinkloft with **that same email** to accept; otherwise they are told the invitation has expired or the signed-in email doesn't match.

**I'm told only the contact author can do this.**
Approving the copy, submitting, responding, revising and publishing are for the corresponding contact only. The author list needs exactly one corresponding contact.

**The conference says this round's submission window has closed.**
Token Gesture and 街谈巷史 run monthly rounds; after the deadline you can only submit to the next round, and the message gives its opening time.

**Can I withdraw a manuscript?**
Yes, "Withdraw". A published work is removed from the public directory when withdrawn. After a withdrawal, decline or transfer you can "Resubmit" to start a new round.

**The reviews are harsh / I disagree.**
Explain your reasoning and evidence point by point in the response; you don't have to accept everything. The reviews are part of the practice.

**Can my supervisor see my manuscript?**
Only people listed as authors can. To have your supervisor follow it, add them as a coauthor (with a suitable CRediT role such as Supervision).

## Related pages

- [Credits, top-up and usage](/guide/billing)
- [Documents](/guide/docs): write the manuscript in your project, then import it
- [LaTeX](/guide/latex)
