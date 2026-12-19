# Operations

## Runtime

Use separate development, test and production databases and keys. Run the migration service before the web app and worker. Keep one scheduled worker service; locking and unique keys also protect against overlapping workers. Mount the private upload directory outside public assets. Sessions and private API responses must never enter a public cache.

`GET /api/health` verifies the database connection. `worker_health.last_seen_at` records the scheduler heartbeat. Monitor messages in `unknown`, `failed`, and overdue `queued`/`retry_wait` states. Alert when the scheduler heartbeat or oldest ready message is more than ten minutes old. Settings displays outbound message state and allows provider reconciliation.

`npm run maintenance` applies the implemented retention cleanup: expired imports (seven days), sessions, throttling windows, idempotency responses (seven days), completed message bodies (ninety days) and audit records (one year). Outbound intent keys and completed-action dedupe keys remain durable to prevent replays. Schedule maintenance with the hosting platform. Import staging is purged while checksum/job metadata remains available for duplicate detection. Per-attempt SMS text/recipient snapshots are also purged at ninety days. Review policy and encryption-key rotation before production; automatic key rotation is not configured.

Run `npm run monitor` as an independent service (included in Compose). It checks every minute and creates deduplicated in-app incidents for stale heartbeat, queue delays, unknown messages, repeated API errors and low configured provider credit. Optional `OPS_ALERT_URL`/`OPS_ALERT_TOKEN` deliver incident codes and owner IDs to your HTTPS receiver. Settings and `GET /api/v1/operations` expose these metrics. Configure your actual incident receiver before production; none is connected locally.

The worker also processes frozen import commits asynchronously. Poll the import job until `committed` or `failed`; a failed commit rolls back all network changes. Expired processing leases can be reclaimed. Imported expertise and labels remain separate.

## SMS adapter

Default `SMS_MODE=sandbox` returns a synthetic **accepted** result with a `sandbox:` identifier. It never claims handset delivery. The HTTP adapter is available when `SMS_MODE=http`, `SMS_API_URL` and `SMS_API_TOKEN` are configured.

The adapter sends an HTTPS `POST` with bearer authentication and an `Idempotency-Key` equal to the immutable outbound message UUID:

```json
{ "to": "+989...", "text": "...", "client_reference": "outbox UUID" }
```

The provider gateway must return `{ "status": "accepted", "id": "provider identifier" }` or `{ "status": "rejected" }`. HTTP 429 means definitely unaccepted and may be retried. HTTP 408 is unknown; other 4xx responses are rejected. Timeouts, server errors and malformed success responses become **unknown**, because the provider may have accepted the message. Unknown messages are never automatically resent.

For reconciliation, the gateway must support authenticated `GET SMS_API_URL/{provider_message_id_or_client_reference}` returning `accepted`, `delivered`, `failed` or `unknown`. Adapt this contract to the selected Iranian SMS provider and test its idempotency/status behavior in its sandbox before enabling real sends. No provider-specific integration has been selected or verified.

Optional `SMS_BALANCE_URL` must return `{ "balance": number }` under the same bearer token. The monitor polls it, records the last balance/time and alerts at `SMS_LOW_BALANCE_THRESHOLD`; unset endpoints are displayed as not configured. `SMS_MAX_CHARACTERS`, `SMS_RETRY_MINUTES` and `REMINDER_GRACE_HOURS` expose the adapter limits. Maximum retries remain three after the initial attempt.

Optional receipts go to `POST /api/v1/sms/webhooks/http`. Configure `SMS_WEBHOOK_SECRET`. Headers:

- `X-SMS-Timestamp`: Unix seconds, within five minutes.
- `X-SMS-Signature`: hex HMAC-SHA256 of `timestamp + "." + raw_body` using the webhook secret.

Body: `{ "client_reference": "outbox UUID", "provider_message_id": "...", "status": "accepted|delivered|failed" }`. Receipts are repeatable and cannot downgrade a delivered message. Never log full phone numbers, addresses, SMS text, provider credentials or raw provider responses.

Before enabling real SMS, replace synthetic florist phone numbers, confirm delivery addresses, choose currency and leap policies, verify provider balance, and review a full preview. An accepted florist SMS leaves the flower action pending. Only the owner's completion confirms the action and creates a direct flower interaction.

## Flower timing and recovery

A flower intent sends at the configured local time on the day before delivery. A late registration on that same previous day can still run before its end. A registration on delivery day or later requires explicit manual preview and send. Completing, cancelling or archiving prevents future queued work. Messages already processing or accepted cannot be recalled; the UI warns about manual coordination.

If an SMS lease expires after a crash, the result becomes `unknown`. Check the provider using the original outbound UUID or provider reference. Use the reconciliation control in Settings. Leave ambiguous messages on hold. Never change `unknown` or `accepted` to `queued` in SQL. An interrupted in-app notification can be retried locally because its message ID is unique.

The sender checks the send time, retry delay and current schedule again after acquiring the lock. A retry that would change the recipient or message stops with `RETRY_REVIEW_REQUIRED`. Check the last attempt and ensure the provider definitely rejected it. Review a new preview before authorizing an updated order. Previous attempts retain their own recipient and text snapshots until the retention deadline.

### Correcting an accepted order

Open the pending order's SMS preview, choose the correction button and enter the private reason and the message for the florist. Review the displayed number, order reference and text. Confirm once. The reason is encrypted and stays in the account. The correction gets a separate outbound ID. Settings shows the attempts. The original order stays pending until the owner completes or cancels it. Coordinate directly with the florist for urgent changes.

API clients send `{"correction":{"reason":"Private reason","message":"Revised instructions"}}` to `POST /api/v1/actions/{id}/sms-preview`. Within ten minutes, send the same correction object with `preview_token` to `POST /api/v1/actions/{id}/send-now`. Supply the session CSRF header and origin on both requests and an `Idempotency-Key` on send. Reuse that key for transport retries. A changed reason, message, recipient or action version requires a fresh preview. Resolve any pending or unknown correction before issuing another.

### Changing dates and removing records

If an occasion edit would invalidate pending actions, `409 OCCURRENCE_CONFLICT` lists the affected titles and versioned IDs in `error.fields`. Edit the actions separately, or after explicit confirmation resubmit the date with `cancel_affected` set to the returned `affected` array. The server verifies the versions and cancels those actions and their queued reminders in one transaction. If sending has already begun, review the order with the florist first.

Successful soft deletes and `POST /api/v1/people/{id}/archive` return 204 with no body. See the [API contract](openapi.json) for request headers, statuses and filters.

## Backups and restore

Use encrypted daily database backups and encrypted storage with at least thirty days of rotation. Back up private photo storage and `DATA_ENCRYPTION_KEY` separately. Use a PostgreSQL client compatible with the database server version.

With `DATABASE_URL` and `BACKUP_PASSWORD` in the process environment:

```bash
scripts/ops/backup.sh /secure/backup/directory
```

Successful backups rotate only matching encrypted backup files older than `BACKUP_RETENTION_DAYS` (minimum thirty days). Schedule this command daily using the hosting scheduler and alert on failure; local scripts do not create a production schedule.

To restore into a dedicated recovery database, first stop the worker and point `DATABASE_URL` at the recovery target. The restore replaces that target's objects. Set `RESTORE_ACK=I_HAVE_STOPPED_SMS`, then:

```bash
scripts/ops/restore.sh /secure/backup/file.dump.enc
```

The [restore guard](../scripts/ops/restore-guard.sql) disables SMS for all owners and marks in-progress SMS and already-due queued or retrying SMS as `unknown`. It requeues interrupted in-app notifications. Keep the worker stopped and reconcile all provider activity since the backup timestamp, including sends absent from the snapshot. Resolve each outstanding reference before enabling SMS. If restore or the guard fails, keep the target isolated. Validate login, decryption, graph counts, upcoming dates and message state, then restore uploads and perform a smoke test.

The specification's 24-hour RPO and four-hour RTO are operational targets. They require production backup scheduling, storage and a measured recovery exercise; they are not guaranteed by these scripts.

## Hosting

Run `npm run build`, apply reviewed migrations and start Next.js with `npm start`. Runtime settings are injected by the hosting platform. Docker Compose supplies an isolated PostgreSQL 17 service and waits for migrations before starting the app and worker. The Docker image also retains the administrative TypeScript commands.

The original Sites manifest is retained only as source provenance. Standard Next.js and the `pg` TCP driver need Node-compatible hosting. Do not publish this repository using the original Vinext/Cloudflare Worker workflow without a separate adaptation and a supported external database connection.
