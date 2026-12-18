# MedAssist engineering guide

Read [the shared board](.coord/BOARD.md) and the relevant [SRS](docs/SRS.md) sections before starting. Check `git status --short -uall`. Work from the local tree, preserving uncommitted work, untracked files and intentional deletions. Never reset, clean, stash, commit or push without authorization.

## Architecture and scope

- Keep the project explainable on an 8 GB laptop. Prefer the standard library and maintained packages. Add a dependency or abstraction only for a concrete need.
- Use MVC. Handwritten HTML, CSS and vanilla JS modules render views. Symfony controllers handle public requests. PHP domain services and Doctrine DBAL own behavior and application data in SQLite. Doctrine Migrations advances the schema after adoption. Keep the legacy FastAPI and Alembic sources available for the release rollback procedure.
- Keep one public API contract in `contracts/public.openapi.json` and one browser client in `frontend/api/client.js`. Preserve authentication, server-side RBAC, record ownership, consent, hierarchical role menus and complete CRUD. Keep the Groq Adapter and queue sorting Strategy easy to demonstrate.
- Preserve routes, accessibility, visual design and existing interactions during functional work. Schedule redesign separately with explicit approval. Keep fictional demo data opt-in and visibly labelled. Never fall back to it on a live error.
- Load the repository root `.env` with process environment overrides. Apply Doctrine migrations before serving, check `/ready`, and keep frontend development on port 5173 unless CORS is configured for another origin.
- New public accounts verify an email before sign-in. Keep first-admin bootstrap in the CLI and use purpose-bound invitations for later admins. Use the private local email outbox for coursework and SMTP for delivery. Reset and suspension invalidate sessions.
- Keep question authorship separate from doctor assignment. Patient and doctor questions use the same RAG endpoint. Consultation notes require current assignment, conversation sharing and separate note consent.
- Use the existing EHR's FHIR R4 endpoint with an operator-managed chart crosswalk. Confirm exports explicitly and use conditional create plus read-back before marking delivery confirmed. Export clinician text only. Use synthetic records for verification.

## Evidence and privacy

- The owner supplies and tunes the knowledge base. Provide only local document ingestion, chunking, indexing and retrieval. No dataset collection, corpus generation or automated search.
- Use conventional RAG with the original question, local evidence and at most one Groq `openai/gpt-oss-120b` generation per submission. No runtime agents, rewriting, judges, tools, retries or model switching.
- Require explicit permission before sending a non-identifying educational question and bounded excerpts. Keep keys server-side and pass only allowlisted settings to the private worker. Exclude identity, maps, history and notes. Never log secrets or patient content.
- Abstain without a call when evidence is insufficient. Validate citations against retrieved passages before displaying an answer. Keep medical safety notices and refuse personal diagnosis or treatment decisions. Report unavailable features and unmeasured results honestly.

## Coordination

Choose the smallest suitable model and set effort explicitly using available agent controls. Sol handles small tasks directly. Delegate substantial work that can be done independently.

| Responsibility | Allocation |
|---|---|
| Difficult research and architectural planning | Astra Pro |
| Orchestration, complex decisions and integration | Sol High |
| Routine implementation | Luna Medium |
| Complex implementation, debugging and independent review | Luna High |

If a requested setting is unavailable, use the closest supported setting and disclose the substitution. These roles apply only to development.

- Sol keeps the board short. Record decisions, shared contracts, one writer per path, dependencies and acceptance checks. Every agent checks it before editing and at handoff.
- Stay within assigned paths. Report proposed contract changes, affected consumers and blockers to Sol before changing shared behavior. Hand off files, decisions, test results, open risks and the next dependency.
- Sol owns integration, diff review and final verification. Keep task status on the board. Update this guide when a permanent convention or architecture decision changes.

## Verification

- Test normal user journeys, essential validation, authorization and persistence. Use disposable databases, nonmedical fixtures and a fake provider. Never spend a live request or touch the owner's index in routine tests.
- Run PHPUnit from `web/`, the private AI tests, and the HTTP and storage parity suites in `tests/parity/`. During the rollback window also run `ruff check backend shared/python` and `pytest -q backend/tests`. Test schema changes on fresh and populated disposable databases. Verify access denial, consent revocation, citation integrity and zero/one-call behavior where affected.
- In `frontend/` run `npm run lint`, `node --test`, and `npm run build`. Test both build flags when demo handling changes. Use focused browser smoke tests for affected user journeys. Record actual outcomes and unrun checks. Run broader compatibility and visual checks in the relevant frontend phase.
