import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";

async function run() {
  const tempDbPath = path.join(
    os.tmpdir(),
    `nutronics_rem_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.NODE_ENV = "test";
  process.env.DATABASE_PATH = tempDbPath;

  const { createApp } = await import("../src/index.js");
  const { db } = await import("../src/db/schema.js");
  const { config } = await import("../src/config.js");

  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const patId = "rem-test-pat-1";
  db.prepare(
    `INSERT INTO users(id, email, password, name, role, age, conditions, active)
     VALUES(?, ?, 'hash', 'Reminder Patient', 'PATIENT', 40, '["DIABETES"]', 1)`
  ).run(patId, "rem-pat@test.local");

  const auth = { Authorization: `Bearer ${jwt.sign({ id: patId, v: 2 }, config.jwtSecret, { expiresIn: "1h" })}` };

  try {
    const initRes = await fetch(`${baseUrl}/api/patient/reminders`, { headers: auth });
    assert.equal(initRes.status, 200);
    const initJson = (await initRes.json()) as any;
    assert.ok(Array.isArray(initJson.reminders) && initJson.reminders.length === 4);
    assert.ok(Array.isArray(initJson.weeklyCompletion) && initJson.weeklyCompletion.length === 7);

    // Create reminder with frequency
    const createRes = await fetch(`${baseUrl}/api/patient/reminders`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        label: "Afternoon walk water",
        kind: "Water",
        time: "15:30",
        frequency: "Weekdays",
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as any;
    assert.equal(created.label, "Afternoon walk water");
    assert.equal(created.frequency, "Weekdays");

    // Snooze 15m -> snoozed_until set in future
    const snoozeRes = await fetch(`${baseUrl}/api/patient/reminders/${created.id}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ snooze: true }),
    });
    assert.equal(snoozeRes.status, 200);
    const snoozed = (await snoozeRes.json()) as any;
    assert.ok(snoozed.snoozed_until && new Date(snoozed.snoozed_until).getTime() > Date.now());

    // Mark done -> sets done=1, done_at ISO, clears snoozed_until, updates weeklyCompletion
    const doneRes = await fetch(`${baseUrl}/api/patient/reminders/${created.id}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ done: true }),
    });
    assert.equal(doneRes.status, 200);
    const doneJson = (await doneRes.json()) as any;
    assert.equal(doneJson.done, 1);
    assert.ok(doneJson.done_at);
    assert.equal(doneJson.snoozed_until, null);

    // Edit label/time/frequency
    const editRes = await fetch(`${baseUrl}/api/patient/reminders/${created.id}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Evening water", time: "16:00", frequency: "Daily" }),
    });
    assert.equal(editRes.status, 200);
    const edited = (await editRes.json()) as any;
    assert.equal(edited.label, "Evening water");
    assert.equal(edited.time, "16:00");
    assert.equal(edited.frequency, "Daily");

    // Undo done
    const undoRes = await fetch(`${baseUrl}/api/patient/reminders/${created.id}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ done: false }),
    });
    assert.equal(undoRes.status, 200);
    const undone = (await undoRes.json()) as any;
    assert.equal(undone.done, 0);
    assert.equal(undone.done_at, null);

    // Delete reminder
    const delRes = await fetch(`${baseUrl}/api/patient/reminders/${created.id}`, {
      method: "DELETE",
      headers: auth,
    });
    assert.equal(delRes.status, 200);

    console.log("✓ ALL REMINDERS BACKEND TESTS PASSED!");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      db.close();
    } catch {}
    for (const p of [tempDbPath, `${tempDbPath}-wal`, `${tempDbPath}-shm`]) {
      fs.rmSync(p, { force: true });
    }
  }
}

run().catch((err) => {
  console.error("Reminders backend test failed:", err);
  process.exit(1);
});
