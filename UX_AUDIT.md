# MedAssist desktop UX audit

17 December 2026 · Local Phase II build · Chromium on Fedora

Screenshot links refer to local audit evidence.

The audit covered 17 pages and found 18 issues, including three high-severity findings. Doctors cannot discover **My questions** from their workspace, and clinicians see only shortened IDs when choosing a patient for a consultation note. Administrators can record an answer as correct or incorrect without seeing the answer. The patient flow also loses an unfinished question when the user attaches a body map.

## Scope and severity

Four isolated browser sessions covered the visitor flow and all three signed-in roles. Three Terra High agents each walked one role. The lead covered public accounts and followed up on cross-role behavior, including a second check of the doctor navigation and review queue. The primary desktop viewports were 1440 × 900 and 1280 × 800, with focused checks at 1050 × 700 and 1024 × 768. The audit used the rendered site with mouse, wheel, keyboard, form entry, reload and browser history. Screenshots use synthetic records.

- **High** means a primary workflow is hidden or asks the user to make a consequential choice without enough information.
- **Medium** means the workflow remains reachable but causes lost work, misleading feedback, unclear outcomes or significant extra steps.
- **Low** means the issue is localized and the user can still complete the task.

The site used the normal frontend and a migrated disposable SQLite database. Public signup and reset used a private local mailbox. Answer and error paths used local synthetic retrieval and a deterministic provider with a clickable local source. FHIR was unconfigured, and evaluation showed the default no-reviewed-run state. Demo builds, physical mobile devices, other browser engines, assistive-technology output, external email delivery, live Groq and connected chart export were outside this run.

## High severity

### H01 · Doctors cannot discover My questions

**Reproduce.** Sign in as a doctor. Inspect the primary navigation on the triage queue, patient threads and community. Open `/doctor/questions` directly.

**Observed.** The menu offers **Triage queue**, **Patient threads** and **Community**. The direct route opens **My questions**, where a doctor can submit and view a cited answer. The menu omission also occurred after public signup and email verification of a brand-new doctor account.

**Improve.** Show **My questions** in the signed-in doctor menu and mark it active on its route. Verify that a doctor can open it from the normal sign-in landing page using keyboard and mouse. [Screenshot](docs/ux-audit/doctor-hidden-questions.png)

### H02 · Clinicians cannot reliably identify the patient they are documenting

**Reproduce.** Sign in as a doctor with two assigned patients who have shared questions. Open **Triage queue**, then **Patient threads → Patient record**. Try choosing the patient for a note using the name shown in the directory.

**Observed.** Queue rows and thread headers identify patients with shortened generated IDs, even though the fixture accounts have display names. Both rows used the same generic avatar and label pattern. The clinician auditor had to ask for an ID lookup before saving a note to the intended synthetic patient.

**Improve.** Within authorized assignment and consent boundaries, show a patient-identification label that the clinician can match, with a stable secondary identifier. Repeat both next to note and export actions. When a name cannot be shared, display a usable chart alias or explain how to confirm identity. [Thread](docs/ux-audit/doctor-thread.png) · [Patient record](docs/ux-audit/doctor-note.png)

### H03 · Answer reviewers have no evidence to make the requested assessment

**Reproduce.** Sign in as an administrator. Open **Operations → Review queue** after a patient has submitted an accuracy concern. Try deciding between **Correct** and **Incorrect**.

**Observed.** The row shows category, source title, shortened answer ID, date and feedback. The question, answer, citation excerpt and an action to open evidence are absent. The assessment can still be recorded and persists.

**Improve.** Route correctness decisions to reviewers authorized to see the necessary evidence. Give them the question, answer and cited excerpts in context. For metadata-only operators, offer triage and referral actions so unsupported accuracy decisions do not enter the review record. [Screenshot](docs/ux-audit/admin-review-queue.png)

## Medium severity

### M01 · Attaching a body map clears the question draft

**Reproduce.** In **Chatbot**, type a question. Open **Body map**, select an area, fill in pain type and duration, choose **Done → Attach to chatbot**. The shorter **Body map → Back to chatbot** round trip also reproduces it.

**Observed.** Chatbot returns with an empty question field. The map attaches successfully on the first path. Switching between **Ask a question** and **My submissions** preserves the draft, so it is specifically the map round trip that surprises the user.

**Improve.** Keep the draft and category in the active tab through the map round trip. Return focus to the composer and keep approval for an external request a deliberate per-submission choice. [Before opening the map](docs/ux-audit/cross-draft-before.png) · [After attaching](docs/ux-audit/cross-draft-after.png)

### M02 · Body-map copy implies one submission while the attachment applies repeatedly

**Reproduce.** Attach one area, submit two educational questions in the same tab, and leave the attachment in place.

**Observed.** The card says “Included with your next question.” Both sent messages show “Body map attached · 1 area,” and the card stays attached. This makes it easy to overlook context being applied to later questions in the workspace.

**Improve.** Say that the map stays attached for subsequent questions until removed or replaced. Keep the included areas and an **Exclude from this question** or **Remove** control visible near the submit action. [Screenshot](docs/ux-audit/patient-attachment.png)

### M03 · Keyboard navigation in the 2D map visits repeated destinations

**Reproduce.** Open **Body map → 2D map**, focus the view toggle and use Tab toward the torso or lower limbs without the pointer.

**Observed.** The first pass visits four consecutive controls named **Open head**. Several shoulder and arm fragments repeat **Open left arm** or **Open right arm** before the torso fragments repeat **Open torso**. Enter opens the detail chooser, but the repeated stops make the overview slow to traverse and the identical labels obscure which visual target has focus. [2D overview](docs/ux-audit/patient-map.png)

**Improve.** Offer one keyboard stop per distinct drill-down destination, or a labeled region list with arrow-key navigation. Keep the detailed pointer targets. Give each keyboard stop a visible focus indication and name that describes its destination.

### M04 · Verification recovery is hidden when users need it

**Reproduce.** Create a patient or doctor account. Read the **Check your email** state, then try signing in before verification. Open a previously used verification URL to see the failed-link state.

**Observed.** Signup leaves the filled form and **Create account** button in place. Resending is reached through a footer link called **Verification status**, which opens a form with an empty email field. Unverified sign-in says “Verify your email before signing in,” but offers password reset and account creation. The failed verification link offers only **Return to sign in**.

**Improve.** Replace the post-signup form with a purpose-built check-email state. Put **Resend verification email** next to the unverified or invalid-link message and carry forward the entered address where appropriate. Keep public request confirmations generic. [Signup state](docs/ux-audit/public-signup-pending.png) · [Unverified sign-in](docs/ux-audit/public-unverified-login.png) · [Failed link](docs/ux-audit/public-verification-link-recovery.png)

### M05 · The interface language setting saves a choice without applying it

**Reproduce.** Open patient **Settings → Preferences → Interface language**, choose **Arabic**, then reload and revisit Preferences.

**Observed.** Arabic remains selected. Navigation, headings and form labels remain in English and the layout stays left-to-right.

**Improve.** Apply the selected locale and reading direction across the supported interface, or label the control as a saved preference and indicate the interface languages currently available. [Screenshot](docs/ux-audit/patient-language.png)

### M06 · Clinicians see citation markers without the sources they refer to

**Reproduce.** Open **Patient threads → Conversation** for a patient with a shared, cited answer.

**Observed.** The answer ends in “[1]” and shows **Reference attached**. There is no source title, excerpt or link in the thread. Patient submission history exposes all three for the synthetic answer.

**Improve.** Show the numbered references in the shared thread using an expandable source card inside the existing access boundary. Keep the marker connected to the corresponding reference. [Screenshot](docs/ux-audit/doctor-thread.png)

### M07 · A shared thread loses the status of an individual question

**Reproduce.** In a shared thread containing answered and abstained submissions, read down the **Conversation** timeline.

**Observed.** The abstained question appears as an ordinary patient message with no adjacent assistant outcome. The list or header can show a status for the thread, but the skipped response in a mixed timeline could appear pending or missing.

**Improve.** Place a submission status and a short reason alongside each unanswered question. Keep the label tied to that question when later answered messages appear. [Screenshot](docs/ux-audit/doctor-thread.png)

### M08 · Consultation-note answer choices are identifiable only by time

**Reproduce.** Open an assigned patient with multiple answered submissions. In **Patient record → New consultation note**, expand **Related answer**.

**Observed.** Choices show timestamps such as “Dec 17, 2026, 8:06 PM” and “Dec 17, 2026, 8:09 PM.” The clinician must remember the times from the conversation or guess. Questions within the same displayed minute can look identical.

**Improve.** Put a distinctive question snippet first in each choice with the timestamp second. Show a short preview of the selected question and answer before saving the note.

### M09 · Paused posting still invites a draft and discards it on rejection

**Reproduce.** As admin, turn off **Operations → Settings → Community posting** and save. In a separate patient session open **Community → Start a topic**, enter a title and discussion, and choose **Publish topic**.

**Observed.** **Start a topic** and **Post reply** remain available with no advance notice. Publishing fails, the dialog stays open with both fields cleared, and “Community unavailable” appears behind the modal. Existing topics remain readable.

**Improve.** Communicate read-only status near the composer and disable posting actions while the setting is off. If posting changes during editing or submission fails, preserve the draft and put the error inside the dialog. A smaller version of the late-state problem occurs when public registration is closed and the form only explains this after submission. [Screenshot](docs/ux-audit/cross-posting-disabled.png)

### M10 · Reporting a community topic requires guessing acceptable input

**Reproduce.** Open a community discussion, choose **Report this topic**, then type a natural-language reason such as “Synthetic audit report.”

**Observed.** A browser prompt expects one of its listed reasons as free text. Other input is discarded and the page title for the error is “Community unavailable.” Using the listed **Other** option works.

**Improve.** Use a labeled reason picker with an optional details field and a clear submit action. Show validation or confirmation next to the report form. [Screenshot](docs/ux-audit/patient-report-error.png)

### M11 · Moderation reports lack the topic name and do not lead clearly to it

**Reproduce.** Use **Forum moderation** with multiple topics and an open report. Scroll to **Reports** and click **Open discussion** for a report tied to a different topic. At 1050 × 700, inspect the viewport after it loads.

**Observed.** The report row shows reason, time and comment without the reported topic name. **Open discussion** changes the selection above while the page remains scrolled down. In the smaller desktop check, the newly selected heading began above the viewport. At that width the topic pane also becomes narrow with unused space to its right and a clipped search placeholder.

**Improve.** Show the topic title and report target in each row. Take the user to the selected discussion and move focus to its heading, with a clear return to the reports list. Reflow the filters and use the available width for discussion text at smaller desktop sizes. [Screenshot](docs/ux-audit/cross-admin-forum-1050.png)

## Low severity

### L01 · A retry on an invite changes the action label

**Reproduce.** Open an administrator invitation. Enter a different email, fill the passwords and submit. Correct the email.

**Observed.** The page says the invitation is invalid or expired and changes **Accept invitation** to **Create account**. With the matching email the renamed button still accepts the invitation and opens the admin workspace.

**Improve.** Keep the invite action label stable. Explain that the entered address must match the invitation, while preserving the generic failure for unusable links.

### L02 · The landing animation resumes after returning from sign-in

**Reproduce.** Pause the landing figure, choose **Sign in**, then use browser Back.

**Observed.** The figure resumes and the button returns to **Pause**. The operating-system reduced-motion preference did show a still image.

**Improve.** Keep the manual pause choice across public-page navigation for the current session.

### L03 · Anatomy mesh seams are visible at normal desktop scale

**Reproduce.** View the landing page and patient **Body map → 3D view** from the front and during rotation.

**Observed.** The figure shows jagged joins at the groin and visible seams near the shoulders. Chest selection and a face drill-down worked in the sampled viewer.

**Improve.** Clean up joins in the presentation mesh and retest region hit targets after any geometry change. [Landing](docs/ux-audit/public-landing-seams.png) · [Body map](docs/ux-audit/patient-3d.png)

### L04 · Body-map consent reads as an available report-sharing workflow

**Reproduce.** Read **Settings → Privacy & consent → Body map reports**. Complete a body map and open **Done**.

**Observed.** The consent description describes allowing doctors to review reports. The completion dialog states “Report not sent” and “Unavailable in live mode · no report will be sent.”

**Improve.** Explain that this permission does not deliver a report and that live report sharing is currently unavailable. Keep the attach-to-chat action distinct from doctor sharing.

## Page coverage and successful checks

| Role | Page | Walkthrough |
|---|---|---|
| Visitor | `/` | Read the product and emergency copy, scrolled, paused animation, returned with Back and checked the reduced-motion still. |
| Visitor | `/login` | Checked unverified and wrong-password messages, signed into each role, reloaded an authenticated session and signed out. A logged-out Settings deep link returned to Settings after sign-in. A patient opening an admin URL was sent back to Chatbot with a role notice. |
| Visitor | `/signup` | Created both public roles, sampled password confirmation, accepted an administrator invitation with the matching address after a rejected attempt, and checked the closed-registration message. |
| Visitor | `/verify-email` | Opened the resend form, submitted a resend request, followed mailbox links and saw a used link fail. The newly verified doctor could sign in. |
| Visitor | `/forgot-password` | Requested a reset, followed the mailbox link, saved a new password, saw the old credential rejected and signed in with the new one. |
| Patient | `/patient/body-map` | First-time onboarding and skip, front 2D torso detail, mouse selection in 3D, pain details, review and attachment. Sampled keyboard confirmation and Escape focus return. |
| Patient | `/patient/chat` | Sent approved fixture questions, followed a source link, left feedback, checked history and verified that a simulated knowledge-base failure persisted after reload. |
| Patient | `/patient/consent` | Visited Account, Preferences, Privacy & consent and Access history. Changed a sharing setting and reloaded. Sampled the deletion dialog and keyboard focus return. |
| Patient | `/patient/forum` | Created a topic, replied and submitted a report that appeared in the admin queue. Observed a posting-disabled rejection in a separate session. |
| Doctor | `/doctor/dashboard` | Read queue and controls and opened an assigned patient thread. Queue fit at 1024 × 768 without page-level horizontal scrolling. |
| Doctor | `/doctor/chat` | Switched between two assigned patients, reviewed shared questions and Patient record, saved and edited a synthetic note, then checked that it persisted after reload. Saw the unlinked-chart state. |
| Doctor | `/doctor/questions` | Opened directly after checking the menu, submitted an approved synthetic question and received a cited answer. |
| Doctor | `/doctor/forum` | Opened the patient's topic and posted a reply visible in the same discussion. |
| Administrator | `/admin/dashboard` | Read Overview, Users, Questions, Analytics, Review queue and Settings. Invited an admin, suspended and restored a spare account, recorded a follow-up assessment, exercised the registration and posting switches and restored them. |
| Administrator | `/admin/security` | Opened the audit console and inspected returned activity metadata. |
| Administrator | `/admin/forum` | Opened a seeded report, hid and restored its discussion, resolved the report and found it in the Resolved list. |
| Administrator | `/admin/evaluation` | Opened RAG evaluation and checked the reachable, no-reviewed-run presentation. |

Changes are limited to this report, its screenshots and the coordination board. Synthetic state and local mail belong to the disposable audit instance.
