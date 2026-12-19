# Verification on 19 December 2026

The final Next.js production build ran against an isolated local PostgreSQL database with synthetic people and sandbox SMS. No message went to a real recipient. The [coverage matrix](SPECIFICATION_REVIEW.md) maps the 20 findings, 15 acceptance criteria and nine risk scenarios to these checks.

## Test results

| Check | Result |
| --- | --- |
| TypeScript and production build | Passed. The build output check also passed. |
| Domain tests | 8 passed, 0 failed. Includes Tehran midnight, plain dates at UTC+14, calendar recurrence, leap policies, DST, normalization and encrypted fields. |
| API and database integration | 47 passed. The 18 new scenarios include concurrent updates and uploads, SMS approvals and receipts, reminders, ownership and contract checks. |
| Generated OpenAPI | Regeneration produced identical output. Runtime checks cover response codes, empty bodies, public routes and required headers. |
| Encrypted recovery | Disposable restore preserved owner, person and relationship counts. A private address decrypted. SMS was disabled. Duplicate simulated reconciliation produced one notification without resending. |
| Worker, monitor and maintenance | One pass of each completed on the test database. A fresh scheduler heartbeat was verified on the running local app. |
| Local upgrade | Migration 006 applied. A second migration run made no changes. The health endpoint, login, dashboard, people, network, actions, messages, settings, operations, CSV template and logout passed. The closed session returned 401. |

## Browser checks

- At 360 px, creating a synthetic person with Persian digits and two expertise values opened the profile in about five seconds in one automated run. Both expertise values and the introduction path were present. The one-minute usability target still needs owner testing.
- Opening a scheduled reminder from the home screen showed the profile and next action. Selecting a birthday moved flower delivery to that occurrence. A manual change retained the chosen date and showed the mismatch warning. Resetting filters cleared the displayed date.
- An accepted sandbox order exposed the correction form and disabled sending the original again. A separate correction was accepted once. The final SMS preview and profile stayed within the 360 px viewport.
- The CSV preview showed split tags and an ambiguous parent. After explicit selection, the job committed two people with zero errors. The keyboard-accessible network list expanded and collapsed a branch with Enter. The final browser checks recorded no console errors.

## Local performance

The [last measured run](performance-local.json) used 10,000 synthetic people, 50,000 relationships and ten authenticated sessions. Each route received 150 measured requests after warm-up. The 95th percentile for all list and search routes met the 800 ms target.

| Route | Median | 95th percentile |
| --- | ---: | ---: |
| People list | 15 ms | 24 ms |
| Persian name search | 20 ms | 33 ms |
| Company search | 14 ms | 33 ms |
| Two-level network, capped at 200 nodes | 98 ms | 150 ms |

## Reproducing the checks

Use a dedicated local test database and upload directory, a test encryption key, `SMS_MODE=sandbox` and an `APP_ORIGIN` matching the test server. Leave real gateway and operations URLs unset. Use compatible PostgreSQL client utilities and OpenSSL. Recovery needs permission to create and remove a temporary database. Keep the continuous worker stopped during the integration suite so that the tests control queue timing.

1. Run `npm ci`, `npm run db:migrate` and `npm run db:seed` on the fresh test environment.
2. Run `npm run api:generate`, `npm run typecheck`, `npm test` and `npm run build`.
3. Start the production build on the configured local port. Run `npm run test:integration`, `npm run test:recovery` and `npm run test:performance` one at a time in a second terminal.
4. Run `npm run worker -- --once`, `npm run monitor -- --once` and `npm run maintenance` on the same test environment. Use the [operations guide](OPERATIONS.md) for deployment steps.

## Remaining production checks

Real gateway behavior, production hosting and encrypted storage, alert delivery, scheduled backup rotation, measured recovery objectives and production load testing depend on the target environment. Real-device accessibility, representative import data and product-owner approval of operating defaults remain acceptance work. The queue uses PostgreSQL. There is no Redis service to restart.
