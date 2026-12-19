import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { pool, query } from "../db/index";
import { decrypt } from "../lib/server/core";
import { applyDeliveryResult } from "../lib/server/delivery";
const source = new URL(process.env.DATABASE_URL!);
assert.ok(
  ["localhost", "127.0.0.1"].includes(source.hostname),
  "Recovery exercise requires a local source",
);
const database = "relationship_recovery_" + randomBytes(6).toString("hex"),
  folder = await mkdtemp(path.join(tmpdir(), "relationship-recovery-"));
const target = new URL(source);
target.pathname = "/" + database;
const env = {
  ...process.env,
  BACKUP_PASSWORD: randomBytes(32).toString("hex"),
};
const run = promisify(execFile);
let recovery: pg.Pool | undefined,
  created = false;
try {
  const [original] = await query(
    "SELECT (SELECT count(*)::int FROM users) owners,(SELECT count(*)::int FROM people) people,(SELECT count(*)::int FROM relationships) relationships",
  );
  await run(process.execPath, ["scripts/ops/backup.mjs", folder], { env });
  await pool.query("CREATE DATABASE " + database);
  created = true;
  await run(
    process.execPath,
    ["scripts/ops/restore.mjs", path.join(folder, (await readdir(folder))[0])],
    {
      env: {
        ...env,
        DATABASE_URL: target.toString(),
        RESTORE_ACK: "I_HAVE_STOPPED_SMS",
      },
    },
  );
  recovery = new pg.Pool({ connectionString: target.toString() });
  const restored = (
    await recovery.query(
      "SELECT (SELECT count(*)::int FROM users) owners,(SELECT count(*)::int FROM people) people,(SELECT count(*)::int FROM relationships) relationships",
    )
  ).rows[0];
  assert.deepEqual(restored, original);
  assert.equal(
    (
      await recovery.query(
        "SELECT count(*)::int n FROM users WHERE sms_enabled",
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await recovery.query(
        "SELECT count(*)::int n FROM outbox_messages WHERE state='processing'",
      )
    ).rows[0].n,
    0,
  );
  const encrypted = (
    await recovery.query(
      "SELECT address FROM people WHERE address IS NOT NULL AND address<>'' LIMIT 1",
    )
  ).rows[0];
  if (encrypted) assert.ok(decrypt(encrypted.address));
  // Simulate post-backup provider activity inside the disposable restore only.
  const db = await recovery.connect();
  try {
    await db.query("BEGIN");
    const {
      rows: [owner],
    } = await db.query(
      "INSERT INTO users(email,password_hash,display_name,sms_enabled) VALUES($1,'disabled','Recovery fixture',true) RETURNING id",
      [database + "@example.test"],
    );
    const {
      rows: [contact],
    } = await db.query(
      "INSERT INTO people(user_id,first_name,display_name,normalized_search) VALUES($1,'QA','QA','qa') RETURNING id",
      [owner.id],
    );
    const {
      rows: [reminder],
    } = await db.query(
      "INSERT INTO reminders(user_id,person_id,channel,message,scheduled_at) VALUES($1,$2,'sms','sample',now()) RETURNING id",
      [owner.id, contact.id],
    );
    const {
      rows: [intent],
    } = await db.query(
      "INSERT INTO outbox_messages(user_id,reminder_id,channel,dedupe_key,schedule_version,scheduled_at) VALUES($1,$2,'sms','recovery-sample',1,now()) RETURNING id",
      [owner.id, reminder.id],
    );
    await db.query(await readFile("scripts/ops/restore-guard.sql", "utf8"));
    const state = async () =>
      (
        await db.query("SELECT state FROM outbox_messages WHERE id=$1", [
          intent.id,
        ])
      ).rows[0].state;
    assert.equal(await state(), "unknown");
    for (let i = 0; i < 2; i++)
      await applyDeliveryResult(db, owner.id, intent.id, {
        state: "accepted",
        provider_id: "sandbox:recovered",
      });
    assert.equal(await state(), "accepted");
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM notifications WHERE outbox_message_id=$1",
          [intent.id],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int n FROM outbox_messages WHERE user_id=$1 AND state IN('queued','retry_wait')",
          [owner.id],
        )
      ).rows[0].n,
      0,
    );
    console.log(
      "PASS restored due SMS held for simulated reconciliation, duplicate provider result applied once with no resend.",
    );
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
  console.log(
    "PASS encrypted backup/isolated restore: owner/person/relationship counts preserved, private data decrypts, SMS disabled, no processing messages. Recovery database removed after verification.",
  );
} finally {
  await recovery?.end();
  if (created) await pool.query("DROP DATABASE " + database);
  await rm(folder, { recursive: true, force: true });
  await pool.end();
}
