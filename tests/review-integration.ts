import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { lockOwner, pool, query, transaction } from "../db";
import { applyDeliveryResult } from "../lib/server/delivery";
import { saveAction } from "../lib/server/dates-actions";
import {
  generateReminders,
  processOneMessage,
  providerSend,
} from "../lib/server/messaging";
import type { Owner } from "../lib/server/auth";

type Request = (
  path: string,
  method?: string,
  body?: unknown,
  key?: ReturnType<typeof randomUUID>,
) => Promise<{ status: number; body: any }>;

export async function reviewChecks(
  user: string,
  request: Request,
  peer: Request,
  check: (message: string) => void,
) {
  const call = async (
    path: string,
    method = "GET",
    body?: unknown,
    status = 200,
  ) => {
    const response = await request(path, method, body);
    assert.equal(
      response.status,
      status,
      path + " " + JSON.stringify(response.body),
    );
    return response.body;
  };
  const post = (path: string, data: unknown) => call(path, "POST", data, 201);
  const owner: Owner = await call("auth/me");
  const now = DateTime.now().setZone(owner.timezone);
  const person = await post("people", {
    display_name: "Test Parent",
    mobile: "۰۹۱۲۳۴۵۶۹۸۷",
    expertise: ["مهندس"],
    labels: ["مهندس"],
  });
  for (const q of [
    "09123456987",
    "۰۹۱۲۳۴۵۶۹۸۷",
    "٠٩١٢٣٤٥٦٩٨٧",
    "+989123456987",
    "0912 345 6987",
    "912345",
  ]) {
    assert.equal(
      (await call("people?q=" + encodeURIComponent(q))).items[0]?.id,
      person.id,
    );
  }
  const graph = await call("network?center_person_id=" + person.id);
  assert.deepEqual(
    graph.nodes.find((n: { id: string }) => n.id === person.id).expertise,
    ["مهندس"],
  );
  check(
    "local and international phone search, Persian and Arabic digits, graph expertise",
  );
  const updated = await call("people/" + person.id, "PATCH", {
    version: person.version,
    city: "Qom",
  });
  assert.deepEqual(updated.labels, ["مهندس"]);
  assert.deepEqual(updated.expertise, ["مهندس"]);
  const tag = updated.tag_objects.find(
    (t: { kind: string }) => t.kind === "label",
  );
  await call("tags/" + tag.id, "PATCH", { is_active: false });
  const changed = await call("people/" + person.id, "PATCH", {
    version: updated.version,
    city: "Yazd",
  });
  assert.equal(changed.labels.length, 0);
  assert.equal(
    (await query("SELECT is_active FROM tags WHERE id=$1", [tag.id]))[0]
      .is_active,
    false,
  );
  check(
    "unrelated edits preserve both tag kinds and never reactivate a disabled tag",
  );

  const other = await post("people", { display_name: "QA contact" });
  const type = await post("relationship-types", {
    label: "Directed",
    code: "known_by",
    is_directed: true,
  });
  await call("relationship-types/" + type.id, "PATCH", { label: "Relabelled" });
  const edge = {
    person_a_id: person.id,
    person_b_id: other.id,
    relationship_type_id: type.id,
  };
  const relation = await post("relationships", edge);
  const symmetric = (await call("relationship-types")).items.find(
    (t: { code: string }) => t.code === "friend",
  );
  await post("relationships", { ...edge, relationship_type_id: symmetric.id });
  assert.equal(
    (await call("people/" + person.id + "/relationships")).items.length,
    2,
  );
  await call(
    "relationship-types/" + type.id,
    "PATCH",
    { is_directed: false },
    422,
  );
  assert.equal(
    await call("relationships/" + relation.id, "DELETE", undefined, 204),
    null,
  );
  check(
    "optional reverse label allows PATCH, direction remains protected, multiple types and empty delete",
  );

  const csv =
    "person_name,parent,expertise,tags\nChild,Test Parent,A;B,C؛D\nTest Parent,,,\n";
  const upload = () => {
    const f = new FormData();
    f.set("file", new File([csv], "same.csv", { type: "text/csv" }));
    return call("imports/people", "POST", f, 202);
  };
  const jobs = await Promise.all(Array.from({ length: 6 }, upload));
  assert.equal(new Set(jobs.map((j) => j.job_id)).size, 1);
  assert.equal(jobs.filter((j) => !j.duplicate).length, 1);
  const jobPath = "imports/" + jobs[0].job_id;
  const decision = { operation: "new", confirmed: true };
  const ambiguous = await call(jobPath + "/mapping", "PATCH", {
    decisions: { 3: decision },
  });
  assert.equal(ambiguous.valid, false);
  const row = ambiguous.rows[0];
  assert.equal(row.parent_choices.length, 2);
  assert.deepEqual(row.expertise, ["A", "B"]);
  assert.deepEqual(row.labels, ["C", "D"]);
  const resolved = await call(jobPath + "/mapping", "PATCH", {
    decisions: { 2: { ...decision, parent_ref: "@person:" + person.id } },
  });
  assert.equal(resolved.valid, true, JSON.stringify(resolved.rows));
  assert.equal(resolved.rows[0].data._parent_identity, person.id);
  check(
    "concurrent uploads share one job and ambiguous parents require a reviewed identity with parsed tag previews",
  );

  const florist = await post("florists", {
    name: "Sandbox florist",
    mobile: "+989000000001",
  });
  const flower = (days: number) => ({
    person_id: person.id,
    action_type: "flower",
    title: "Test order",
    due_at: now
      .plus({ days })
      .set({ hour: 16, minute: 45, second: 0, millisecond: 0 })
      .toISO()!,
    flower: {
      florist_id: florist.id,
      budget_amount: 50000,
      currency: "IRR",
      delivery_date: now.plus({ days }).toISODate()!,
      delivery_address: "Test address",
      card_message: "Test card",
    },
  });
  const first = flower(4);
  await call(
    "actions",
    "POST",
    { ...first, flower: { ...first.flower, currency: undefined } },
    422,
  );
  const order = await post("actions", first);
  const eligible = async (id: string) =>
    (
      await query(
        "UPDATE outbox_messages SET scheduled_at=now()-interval '10 seconds' WHERE user_id=$1 AND action_id=$2 AND correction_of_id IS NULL RETURNING id",
        [user, id],
      )
    )[0].id;
  const current = async (id: string) =>
    (
      await query(
        "SELECT *,scheduled_at>now() future FROM outbox_messages WHERE user_id=$1 AND id=$2",
        [user, id],
      )
    )[0];
  const intent = await eligible(order.id);
  let calls = 0;
  const send = async () => {
    calls++;
    return { state: "accepted" as const, provider_id: "test-" + randomUUID() };
  };
  // Force selection before an edit commits. Verify the worker actually waited.
  for (const mode of ["reschedule", "retry"]) {
    const db = await pool.connect();
    await db.query("BEGIN");
    await lockOwner(db, user);
    const pid = (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const work = processOneMessage(user, send);
    try {
      let waiting = false;
      for (let i = 0; i < 100 && !waiting; i++) {
        waiting =
          (
            await query(
              "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))",
              [pid],
            )
          ).length > 0;
        if (!waiting) await new Promise((r) => setTimeout(r, 15));
      }
      assert.ok(waiting, "The worker should be blocked by the owner edit");
      if (mode === "reschedule")
        await saveAction(
          owner,
          { ...flower(6), version: order.version },
          order.id,
          db,
        );
      else
        await db.query(
          "UPDATE outbox_messages SET state='retry_wait',next_attempt_at=now()+interval '10 minutes' WHERE id=$1",
          [intent],
        );
      await db.query("COMMIT");
    } finally {
      await db.query("ROLLBACK");
      db.release();
      await work;
    }
    assert.equal(calls, 0);
    if (mode === "reschedule") {
      assert.ok((await current(intent)).future);
      await eligible(order.id);
    }
  }
  check(
    "worker rechecks both scheduled time and retry delay after a concurrent edit",
  );
  await query("UPDATE outbox_messages SET next_attempt_at=now() WHERE id=$1", [
    intent,
  ]);
  await processOneMessage(user, async () => ({
    state: "retry_wait",
    error_code: "RATE_LIMITED",
  }));
  await call("florists/" + florist.id, "PATCH", {
    version: florist.version,
    mobile: "+989000000002",
  });
  await query("UPDATE outbox_messages SET next_attempt_at=now() WHERE id=$1", [
    intent,
  ]);
  await processOneMessage(user, send);
  assert.equal(calls, 0);
  assert.equal((await current(intent)).error_code, "RETRY_REVIEW_REQUIRED");
  assert.equal((await current(intent)).attempt_count, 1);
  check(
    "a changed florist number stops automatic retry without a new provider call",
  );
  const path = "actions/" + order.id;
  const approve = async (data: unknown) =>
    call(path + "/send-now", "POST", data, 202);
  const preview = await call(path + "/sms-preview", "POST", {});
  assert.ok(preview.text.includes("ریال"));
  const approved = await approve({ preview_token: preview.preview_token });
  assert.equal(approved.message_id, intent);
  await processOneMessage(user, send);
  assert.equal(calls, 1);
  for (let i = 0; i < 2; i++)
    await transaction((db) =>
      applyDeliveryResult(db, user, intent, {
        state: "failed",
        error_code: "UNDELIVERABLE",
      }),
    );
  const [log] = await query(
    "SELECT send_status,delivery_status FROM sms_logs WHERE outbox_message_id=$1 ORDER BY attempt_no DESC LIMIT 1",
    [intent],
  );
  assert.deepEqual(log, { send_status: "accepted", delivery_status: "failed" });
  check(
    "missing currency rejected, explicit rial displayed, repeated failure receipts preserve acceptance",
  );
  const correction = {
    reason: "Private test reason",
    message: "Change the card text",
  };
  await call(
    path + "/sms-preview",
    "POST",
    { correction: { ...correction, reason: " " } },
    422,
  );
  const corrected = await call(path + "/sms-preview", "POST", { correction });
  assert.ok(
    corrected.text.includes(correction.message) &&
      !corrected.text.includes(correction.reason),
  );
  const proposal = { preview_token: corrected.preview_token, correction };
  await call(
    path + "/send-now",
    "POST",
    { ...proposal, correction: { ...correction, message: "different" } },
    409,
  );
  await call(
    path + "/send-now",
    "POST",
    { ...proposal, correction: { ...correction, reason: "different" } },
    409,
  );
  const queued = await approve(proposal);
  assert.notEqual(queued.message_id, intent);
  assert.equal((await approve(proposal)).message_id, queued.message_id);
  const detail = await call("messages/" + queued.message_id);
  assert.equal(detail.correction_of_id, intent);
  assert.equal(detail.correction_reason, correction.reason);
  await processOneMessage(user, async (payload) => {
    assert.equal(payload.text, corrected.text);
    return send();
  });
  assert.equal(calls, 2);
  assert.equal((await current(queued.message_id)).state, "accepted");
  assert.equal((await current(intent)).state, "failed");
  assert.equal((await call("people/" + person.id)).last_interaction_at, null);
  check(
    "reason-bound correction sends once with a separate reference and leaves the original and last direct contact intact",
  );

  const replacement = await post("florists", {
    name: "Replacement florist",
    mobile: "+989000000003",
  });
  const denied = await post("actions", flower(7));
  const deniedPath = "actions/" + denied.id;
  const previous = await eligible(denied.id);
  await processOneMessage(user, (payload, reference) =>
    providerSend({ ...payload, to: "invalid" }, reference),
  );
  assert.equal((await current(previous)).state, "failed");
  assert.equal((await current(previous)).error_code, "INVALID_RECIPIENT");
  await call(deniedPath, "PATCH", {
    version: denied.version,
    flower: { ...flower(7).flower, florist_id: replacement.id },
  });
  await eligible(denied.id);
  await processOneMessage(user, send);
  assert.equal((await current(previous)).error_code, "RETRY_REVIEW_REQUIRED");
  const fresh = await call(deniedPath + "/sms-preview", "POST", {});
  assert.equal(fresh.to, replacement.mobile);
  await call(
    deniedPath + "/send-now",
    "POST",
    {
      preview_token: fresh.preview_token,
    },
    202,
  );
  await processOneMessage(user);
  const reassigned = await current(previous);
  assert.equal(reassigned.state, "accepted");
  assert.equal(reassigned.recipient_id, replacement.id);
  const attempts = await query(
    "SELECT send_status,error_code FROM sms_logs WHERE user_id=$1 AND outbox_message_id=$2 ORDER BY attempt_no",
    [user, previous],
  );
  assert.deepEqual(
    attempts.map((row) => row.send_status),
    ["failed", "accepted"],
  );
  assert.equal(attempts[0].error_code, "INVALID_RECIPIENT");
  check(
    "invalid recipient is logged and a replacement florist requires a fresh approval, preserving both attempts",
  );

  const day = now.plus({ days: 4 });
  const event = await post("important-dates", {
    title: "Birthday",
    kind: "birthday",
    calendar: "gregorian",
    month: day.month,
    day: day.day,
    person_id: person.id,
  });
  const linked = await post("actions", {
    ...first,
    important_date_id: event.id,
    occurrence_date: day.toISODate(),
  });
  const actionReminder = await post("reminders", {
    action_id: linked.id,
    message: "Will cancel",
    scheduled_at: day.toISO(),
  });
  await generateReminders(user);
  const next = day.plus({ days: 1 });
  const move = { version: event.version, month: next.month, day: next.day };
  const eventPath = "important-dates/" + event.id;
  const conflict = await call(eventPath, "PATCH", move, 409);
  assert.equal(conflict.error.code, "OCCURRENCE_CONFLICT");
  await call(eventPath, "PATCH", { ...move, cancel_affected: ["stale"] }, 409);
  await call(eventPath, "PATCH", {
    ...move,
    cancel_affected: conflict.error.fields.affected,
  });
  assert.equal((await call("actions/" + linked.id)).status, "cancelled");
  assert.equal(
    (await call("reminders/" + actionReminder.id)).is_enabled,
    false,
  );
  assert.equal(
    (
      await query(
        "SELECT count(*)::int n FROM outbox_messages WHERE (action_id=$1 OR reminder_id=$2) AND state='cancelled'",
        [linked.id, actionReminder.id],
      )
    )[0].n,
    2,
  );
  check(
    "occasion edits require confirmation of affected versions and atomically cancel obsolete orders and reminders",
  );

  const today = await post("reminders", {
    person_id: person.id,
    message: "Today",
    scheduled_at: now.endOf("day").toISO(),
  });
  const annual = await post("reminders", {
    important_date_id: event.id,
    message: "Annual",
    schedule_mode: "per_occurrence",
    offset_days: -2,
    local_time: "10:30",
  });
  const later = await post("reminders", {
    person_id: person.id,
    message: "Later",
    scheduled_at: now.plus({ days: 10 }).toISO(),
  });
  for (const days of [1, 7, 30]) {
    const dashboard = await call("dashboard?days=" + days);
    assert.deepEqual(
      dashboard.reminders.map((t: { id: string }) => t.id),
      [today.id, annual.id, later.id].slice(
        0,
        days === 1 ? 1 : days === 7 ? 2 : 3,
      ),
    );
  }
  await generateReminders(user);
  const entries = (await call("dashboard?days=7")).reminders;
  assert.equal(entries.length, 2);
  assert.equal(
    DateTime.fromISO(entries[1].scheduled_at)
      .setZone(owner.timezone)
      .toFormat("HH:mm"),
    "10:30",
  );
  await call("reminders/" + today.id, "DELETE", undefined, 204);
  await call(eventPath, "DELETE", undefined, 204);
  assert.equal((await call("dashboard?days=7")).reminders.length, 0);
  check(
    "dashboard windows include one-time and recurring reminders before and after the scheduler runs",
  );
  for (const end of ["complete", "cancel"]) {
    const task = await post("actions", {
      title: "Next call",
      person_id: other.id,
      action_type: "call",
      due_at: day.toISO(),
      reminder_at: day.toISO(),
    });
    assert.equal((await call("people/" + other.id)).next_action.id, task.id);
    await generateReminders(user);
    await call("actions/" + task.id + "/" + end, "POST", {});
    const [job] = await query(
      "SELECT o.state FROM outbox_messages o JOIN reminders r ON r.id=o.reminder_id WHERE r.action_id=$1",
      [task.id],
    );
    assert.equal(job.state, "cancelled");
    assert.equal((await call("people/" + other.id)).next_action, null);
  }
  check(
    "profile next action follows completion and cancellation, including immediate reminder job cancellation",
  );
  const pending = await post("actions", flower(8));
  for (const timezone of [owner.timezone, "Europe/Berlin"]) {
    await call("settings", "PATCH", {
      display_name: owner.display_name,
      timezone,
      florist_send_local_time: "11:00",
      sms_enabled: true,
    });
    const saved = await call("actions/" + pending.id);
    assert.equal(
      DateTime.fromISO(saved.due_at).setZone(timezone).toFormat("HH:mm"),
      "16:45",
    );
    assert.equal(
      DateTime.fromISO(saved.calculated_sms_at)
        .setZone(timezone)
        .toFormat("HH:mm"),
      "11:00",
    );
  }
  check(
    "changing florist hour and timezone preserves order due time without optional delivery time",
  );
  const f = await call("florists/" + florist.id);
  await call("florists/" + f.id, "PATCH", {
    version: f.version,
    is_active: false,
  });
  assert.equal(
    (await call("actions/" + pending.id)).error_code,
    "FLORIST_INACTIVE",
  );
  check("florist deactivation cancels an already queued order");

  for (const [days, interaction_type] of [
    [2, "call"],
    [8, "meeting"],
    [1, "note"],
  ] as const) {
    await post("interactions", {
      person_id: person.id,
      occurred_at: now.minus({ days }).toISO(),
      notes: "Fixture",
      interaction_type,
    });
  }
  const history = await call("people/" + person.id + "/timeline?limit=2");
  assert.deepEqual(
    history.items.map(
      (row: { interaction_type: string }) => row.interaction_type,
    ),
    ["note", "note"],
  );
  assert.ok(history.next_cursor);
  const dated = await call("people/" + person.id + "/timeline?type=call");
  assert.equal(dated.items.length, 1);
  assert.equal(
    Date.parse((await call("people/" + person.id)).last_interaction_at),
    now.minus({ days: 2 }).toMillis(),
  );
  check(
    "backdated timeline sorts by occurrence, filters by type and excludes notes from last contact",
  );

  const expired = await post("reminders", {
    person_id: person.id,
    scheduled_at: now.minus({ minutes: 1 }).toISO(),
    message: "Interrupted in-app",
  });
  await generateReminders(user);
  await query(
    "UPDATE outbox_messages SET state='processing',attempt_count=1,locked_until=now()-interval '1 minute' WHERE user_id=$1 AND reminder_id=$2",
    [user, expired.id],
  );
  await processOneMessage(user, send);
  assert.equal(
    (
      await query(
        "SELECT count(*)::int n FROM notifications n JOIN outbox_messages o ON o.id=n.outbox_message_id WHERE o.reminder_id=$1",
        [expired.id],
      )
    )[0].n,
    1,
  );
  assert.equal(calls, 2);
  check(
    "a lost in-app lease recovers through the unique local notification without invoking SMS",
  );

  for (const resource of [
    "people/" + person.id,
    "people/" + person.id + "/timeline",
    "people/" + person.id + "/relationships",
    "people/" + person.id + "/introduction-path",
    "network?center_person_id=" + person.id,
    "actions/" + order.id,
    "florists/" + florist.id,
    "reminders/" + later.id,
    "messages/" + queued.message_id,
    jobPath,
    jobPath + "/errors",
  ]) {
    assert.equal((await peer(resource)).status, 404, resource);
  }
  for (const resource of [
    "actions/" + order.id + "/sms-preview",
    "messages/" + queued.message_id + "/reconcile",
    jobPath + "/commit",
    "actions/" + pending.id + "/cancel",
  ]) {
    assert.equal((await peer(resource, "POST", {})).status, 404, resource);
  }
  check(
    "owner-scoped profile, graph, actions, scheduling, correction, receipt and import operations",
  );
  const api = JSON.parse(await readFile("docs/openapi.json", "utf8"));
  for (const [resource, method, status] of [
    ["/actions", "post", "201"],
    ["/actions/{id}/send-now", "post", "202"],
    ["/imports/{id}/commit", "post", "202"],
    ["/relationships/{id}", "delete", "204"],
  ]) {
    assert.ok(api.paths[resource][method].responses[status]);
  }
  for (const path of ["/people", "/actions", "/actions/{id}/send-now"])
    assert.ok(
      api.paths[path].post.parameters.some(
        (p: { name: string }) => p.name === "Idempotency-Key",
      ),
    );
  for (const path of ["/auth/login", "/sms/webhooks/http"])
    assert.ok(
      !api.paths[path].post.parameters?.some(
        (p: { name: string }) => p.name === "X-CSRF-Token",
      ),
    );
  check(
    "OpenAPI models runtime statuses, public routes and required idempotency headers",
  );
}
