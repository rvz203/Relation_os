-- Each approved correction references the original, owner-scoped order SMS.
ALTER TABLE outbox_messages
  ADD COLUMN correction_of_id uuid,
  ADD COLUMN correction_reason text,
  ADD CONSTRAINT correction_source FOREIGN KEY (user_id, correction_of_id)
    REFERENCES outbox_messages(user_id, id),
  ADD CONSTRAINT correction_shape CHECK (
    (correction_of_id IS NULL AND correction_reason IS NULL) OR
    (correction_of_id IS NOT NULL AND correction_reason IS NOT NULL AND
     correction_of_id <> id AND action_id IS NOT NULL AND channel = 'sms')
  );
CREATE INDEX outbox_corrections ON outbox_messages(user_id,correction_of_id)
  WHERE correction_of_id IS NOT NULL;
CREATE INDEX imports_owner_checksum ON import_jobs(user_id,checksum,created_at DESC);
CREATE INDEX outbox_reminder_lookup ON outbox_messages(user_id,reminder_id)
  WHERE reminder_id IS NOT NULL;

-- Clean up schedules left behind by actions closed before this migration.
UPDATE outbox_messages o SET state='cancelled', error_code='ACTION_CLOSED', updated_at=now()
FROM reminders r JOIN actions a ON a.user_id=r.user_id AND a.id=r.action_id
WHERE o.user_id=r.user_id AND o.reminder_id=r.id AND a.status<>'pending'
  AND o.state IN ('queued','retry_wait');
