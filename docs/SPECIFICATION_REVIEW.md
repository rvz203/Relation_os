# Relationship OS specification review

Reviewed on 19 December 2026 against `Relationship_OS_Technical_Specification_FA (1).docx`, version 1.0, dated 18 September 2026. All 20 findings have fixes and local verification. The [verification report](VERIFICATION.md) describes the environment and limits of each check.

## Audit findings

The numbers follow the original coverage review. Automated checks live in [the integration suite](../tests/integration.ts), [the regression suite](../tests/review-integration.ts) and [the domain tests](../tests/domain.test.ts).

| ID | Specification | Implemented behavior | Evidence |
| --- | --- | --- | --- |
| 01 | §§8–10 · T03 | The worker rechecks send time and retry delay after locking. Moving either into the future prevented the send. | Two blocked-worker races |
| 02 | §10 · AC10 | Automatic retries stop on changed text or recipient. A fresh preview can approve a replacement florist after rejection. Both attempts remain in the history. | Number and identity changes |
| 03 | §9 · AC11 | Selecting a birthday sets delivery to that occurrence. An explicit override remains visible with a mismatch warning and a new preview. | 360 px browser |
| 04 | §§6, 8–9 · T03 | An occasion edit lists invalidated pending orders. Only confirmed versions can be cancelled. Started sends require review. | Conflict, stale decision and cancellation |
| 05 | §§10, 12 · AC10 | Repeated failure receipts preserve the original acceptance and delivery failure. | Attempt log comparison |
| 06 | §13 · AC15, T05 | Concurrent uploads with one checksum return the same job unless a deliberate reimport was selected. | Six concurrent uploads |
| 07 | §13 · AC15 | Ambiguous names across existing people and file rows require an explicit parent selection. | API and browser import |
| 08 | §§5, 11 · AC05 | Unrelated edits preserve expertise and labels. Disabled tags stay disabled. | Profile edit and tag checks |
| 09 | §§8–9 · T07 | The florist send hour leaves the action time intact. Zone changes preserve the intended local time. | Tehran and Berlin |
| 10 | §14 · AC09 | The dashboard includes one-time and recurring reminders in today, seven-day and thirty-day views. It omits processed occurrences. | Before and after scheduling |
| 11 | §§5, 14 · AC05 | Domestic and international mobile numbers match across Latin, Arabic and Persian digits. | Search API |
| 12 | §10 · AC10–11 | After acceptance, a correction uses its own ID, encrypted reason, preview and message history. Reusing the same approval cannot send twice. | Sandbox, API and browser |
| 13 | §§8–10 · AC08–09 | Completion and cancellation stop the linked reminder and its queued work immediately. | Both closure paths |
| 14 | §§6, 9 · AC12 | Every order requires a currency and a positive integer amount. The preview shows the selected unit. | Omission, rial and toman checks |
| 15 | §§5, 14 · AC08 | Profiles show the next pending action, with an empty state once closed. | API and mobile profile |
| 16 | §14 · AC08 | Reset clears both the displayed date and the active action filters. | 360 px browser |
| 17 | §4 · AC04 | Network cards use active expertise when company is missing. A keyboard-accessible list provides the same branch controls. | Network API and keyboard |
| 18 | §13 · AC15 | The preview separates expertise and labels using supported separators. Import results include created, linked, skipped and error counts. | Parsed rows and completed job |
| 19 | §11 · AC03 | Partial relationship-type edits accept a null reverse label while protecting direction. | PATCH and duplicate-edge checks |
| 20 | §§11–13, 17 | OpenAPI covers statuses, headers, filters and request bodies. Archive and soft delete clients handle empty 204 responses. | Generated contract and runtime checks |

## Coverage by section

- **Sections 1–3** cover the Persian, single-owner workspace and architecture. The requested Next.js and PostgreSQL stack uses a Node worker, database locks, a transactional outbox and leases. PostgreSQL holds all durable scheduling state. The dashboard, network and imports are included.
- **Sections 4–7** cover profiles, introductions, typed edges, separate labels and expertise, dates, actions, interactions and operations. [Database migrations](../db/migrations) enforce ownership, versions, uniqueness and linkage. Migration 006 adds correction references and cleans up old reminder jobs for closed actions.
- **Sections 8–10** cover local dates, recurrence, per-occurrence flower budgets, reminder generation, retries, status reconciliation and delivery history. The [operations guide](OPERATIONS.md) explains interrupted sends, manual approvals and corrections.
- **Sections 11–13** cover the [API contract](openapi.json), CSV and XLSX. Settings offers a sample CSV at `GET /api/v1/imports/template`. The worker commits a frozen, validated mapping in a transaction.
- **Section 14** covers the RTL dashboard, people, five profile tabs, graph and list, calendar, actions and settings. The browser review included 360 px layouts, keyboard operation and a complete synthetic import.
- **Sections 15–17** cover owner access, private fields and files, operations, tests and handover. The [setup guide](../README.md) includes the local URL and demo login. The repository includes the lockfile, [.env template](../.env.example), [seed](../scripts/seed.ts), [backup and recovery scripts](../scripts/ops) and [local performance results](performance-local.json).

## Acceptance criteria

| ID | Verified locally |
| --- | --- |
| AC01 | Quick entry opened the saved profile in about five seconds in one automated browser run. The owner still needs to assess the one-minute target. |
| AC02 | Saved introduction paths display on profiles. Self-introduction and cycles are rejected. |
| AC03 | Different relationship types between the same people are allowed. A repeated symmetric edge in reverse order is rejected. |
| AC04 | Bounded, cycle-safe traversal preserves the center and limits visible nodes. The browser expanded and collapsed a branch using Enter. |
| AC05 | Multiple labels and expertise values survive edits. Search normalizes Persian and Arabic spelling and phone digits. |
| AC06 | Jalali annual events preserve the original month and day across years. |
| AC07 | Unknown years and both leap policies work in Jalali and Gregorian calendars. |
| AC08 | Actions belong to a person or a specific occurrence. Concurrent completion creates one interaction. |
| AC09 | Timezone-aware reminders use unique per-occurrence keys, handle the 24-hour grace period and recover interrupted local notifications. |
| AC10 | Accepted and delivered remain distinct. Invalid recipients, timeouts, worker interruptions, signed receipts and retry exhaustion are covered by simulated cases. |
| AC11 | A flower order schedules for 09:00 on the previous local day by default. Delivery-day ordering requires explicit confirmation. |
| AC12 | Budget and unit are required. Invalid amounts fail validation. A new annual occurrence carries no automatic financial commitment. |
| AC13 | Backdated interactions sort by occurrence time. Timeline filters and pagination work with notes and calls. |
| AC14 | Florist coordination and corrections leave direct contact unchanged. Direct SMS counts on confirmed delivery. |
| AC15 | CSV and XLSX checks cover late parents, duplicate decisions, ambiguous names, formula rejection, invalid references, cycles and rollback after a late failure. |

## Risk scenarios

| ID | Verification and scope |
| --- | --- |
| T01 | Concurrent scheduler passes and duplicate work produce one intent and one local notification. |
| T02 | A lost provider response becomes unknown and stops automatic resend. |
| T03 | A locked edit postpones sending. An edit after reservation returns `SEND_STARTED`. A changed preview blocks dispatch. |
| T04 | Cross-owner requests were rejected for people, photos, graph, actions, reminders, florists, messages and imports including job reports. |
| T05 | Idempotent request replay, changed-body conflicts, concurrent file submissions and repeated commits are covered. |
| T06 | Person archival and florist deactivation cancel pending work. |
| T07 | Tests cover midnight in Tehran, plain dates at UTC+14, DST gaps and overlaps, timezone changes, leap dates and day-of-delivery orders. |
| T08 | Redis is absent from this architecture. Durable PostgreSQL schedules, interrupted leases and restart handling cover the underlying recovery requirement. |
| T09 | Encrypted restore preserved counts and decryption. Due SMS were held for review. A simulated provider result applied twice produced one notification and no resend. |

## Production acceptance

- Confirm the default 09:00 send time, leap policy, currency, order wording and retention policy with the owner. Validate real import samples and accessibility on target devices with assistive technology.
- Select a gateway and validate idempotency, text limits, receipts, lost responses, status lookup, balance and post-restore reconciliation in its sandbox.
- Provide HTTPS hosting, encrypted database and file storage, a separately retained key, scheduled backups, maintenance, persistent workers, operations alert delivery and production smoke checks.
- Repeat the benchmark on comparable production infrastructure. Measure the 24-hour recovery point and four-hour recovery time objectives there. Record product-owner acceptance before launch.
