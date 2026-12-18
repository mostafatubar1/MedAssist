# MedAssist audit remediation

Inputs are [professor requirements](../professor.txt), the [functional audit](../AUDIT.md), the [desktop UX audit](../UX_AUDIT.md) and the [SRS](SRS.md). The sequence gives priority to required user journeys, incorrect system behavior and risks to patient privacy. Existing MVC, role and consent boundaries, visual identity and opt-in demo mode apply throughout.

| Priority | Consolidated work | Acceptance |
|---|---|---|
| 1 | Doctor access to submission, history, filters and feedback (§§3, 5, 8, H01) | Reach My questions from doctor sign-in by mouse and keyboard. Verify the active menu and the same author-only workflow as the patient. |
| 1 | Grounding, category and request lifecycle (§§3–5, M02) | Offer a category focus without changing the original question. Display only checked source sentences, retaining distinct excerpts from the same passage. Check attachment limits before creating a submission. Expire abandoned requests without replaying them and prevent late completion from overwriting the terminal result. |
| 1 | Reliable feedback triage, accuracy and maintainer follow-through (§§2, 8, H03) | Administrative review shows metadata and supports referral and resolution. Durable triage is independent of ratings, rejects stale actions and can be paged. Reviewed aggregate results must identify their sample and match the configured index. Use owner-approved public or synthetic cases to reproduce and retest findings. |
| 1 | Settings and community availability (§§2, 7, M09) | Two unchanged saves and reload keep both settings. Give advance notice when registration or posting is closed. Keep server checks and preserve community drafts on rejected writes. |
| 2 | Consultation safety and usable records (§6, H02, M06–M08) | Show a consented name and a stable patient ID, with identity guidance when the name is withheld. Show sources and per-question outcomes within the shared thread. Identify a related answer by its question and preview it. Check assignment and consent before chart verification, note writes and export. |
| 2 | Account verification recovery (§1, M04, L01) | Pending signup shows a dedicated email step. Unverified sign-in and failed links offer resend, with the address carried forward where available. Invitation retry retains its action label. |
| 2 | Patient draft and accessibility (M01–M03, M05, L04) | Preserve draft and category across the body map, restore composer focus and require fresh external permission. Explain persistent attachment and provide per-question exclusion. Keep one keyboard stop per map destination and label the current language and report-sharing boundaries. |
| 2 | Community reporting and moderation (§7, M10–M11) | Submit a structured report with optional details. Show its topic and open the discussion with focus, a return action and usable layout at 1050 px. |
| 3 | Landing motion and geometry (L02–L03) | Preserve the manual pause across public navigation. Repair seams only where the existing region hit targets can be retained and verified. |

Verification uses migrated disposable data, private local mail, synthetic people and a fake provider. Run the browser journeys and test suites, then exercise the existing Groq model separately with a non-identifying educational question and only bounded public evidence. Record observed answers, abstentions and errors by outcome without retaining personal information. The owner supplies the corpus and evaluation sample. External SMTP and the institutional EHR require configured test endpoints.

## Feedback follow-through

Use the admin queue to refer a concern using its answer identifier, category and public source or passage identifiers. Triage records track workflow status. Keep question and answer text inside the author's workspace and the existing consented clinical workflow.

The maintainer should locate the referenced public material in the supplied corpus and reproduce the concern with an independent public or synthetic question. Record the case identifier, affected source or generation behavior, the revision made and the outcome when rerunning the same case. The owner reviews any corpus or threshold change and rebuilds the index using the existing command. A qualified reviewer can assess a defined set of public or synthetic cases and supply an aggregate summary to the evaluation page. Keep its sample, date, denominator and index digest with the result. An unresolved case stays referred until there is a verified outcome.

## Verification and outstanding work

Implementation and integrated verification are in progress. Medical accuracy, representative response times, guideline and primary-study coverage, institutional EHR handoff and external SMTP are separate evidence items.
