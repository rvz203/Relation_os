-- Work due since the snapshot may already have reached the provider.
-- Only verified provider results may resolve those SMS references.
UPDATE users SET sms_enabled=false;
UPDATE outbox_messages
SET state='unknown', error_code='RESTORE_RECONCILIATION_REQUIRED',
    locked_until=NULL, next_attempt_at=NULL, updated_at=now()
WHERE channel='sms' AND (state='processing' OR
    (state IN ('queued','retry_wait') AND scheduled_at<=now()));
-- In-app notifications are local and unique per intent, so replay is safe.
UPDATE outbox_messages SET state='queued',locked_until=NULL,updated_at=now()
WHERE channel='in_app' AND state='processing';
