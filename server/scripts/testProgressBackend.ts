import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import sharp from "sharp";

async function run() {
  const tempDbPath = path.join(
    os.tmpdir(),
    `nutronics_progress_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.NODE_ENV = "test";
  process.env.DATABASE_PATH = tempDbPath;

  const { createApp } = await import("../src/index.js");
  const { db } = await import("../src/db/schema.js");
  const { config } = await import("../src/config.js");

  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const pat1Id = "prog-test-pat-1";
  const pat2Id = "prog-test-pat-2";
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password, name, role, age, conditions, active)
     VALUES (?, ?, 'hash', 'Progress Patient 1', 'PATIENT', 36, '["DIABETES"]', 1)`
  ).run(pat1Id, "prog-pat1@test.local");
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password, name, role, age, conditions, active)
     VALUES (?, ?, 'hash', 'Progress Patient 2', 'PATIENT', 40, '[]', 1)`
  ).run(pat2Id, "prog-pat2@test.local");

  const token1 = jwt.sign({ id: pat1Id, v: 2 }, config.jwtSecret, { expiresIn: "1h" });
  const token2 = jwt.sign({ id: pat2Id, v: 2 }, config.jwtSecret, { expiresIn: "1h" });
  const auth1 = { Authorization: `Bearer ${token1}` };
  const auth2 = { Authorization: `Bearer ${token2}` };

  try {
    // 1. Backward-compatible GET /api/patient/progress
    const initRes = await fetch(`${baseUrl}/api/patient/progress`, { headers: auth1 });
    assert.equal(initRes.status, 200);
    const initJson = (await initRes.json()) as any;
    assert.ok(Array.isArray(initJson.logs) && initJson.logs.length > 0);
    assert.ok(initJson.summary && initJson.goals);

    // 2. Partial tile update via PATCH /entries/:date (preserving other fields + accepting 0)
    const today = new Date().toISOString().slice(0, 10);
    const patchWater = await fetch(`${baseUrl}/api/patient/progress/entries/${today}`, {
      method: "PATCH",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ water: 1750, symptomChips: ["Energetic"], notes: "Felt great" }),
    });
    assert.equal(patchWater.status, 200);
    const patchedJson = (await patchWater.json()) as any;
    assert.equal(patchedJson.entry.water, 1750);
    assert.deepEqual(patchedJson.entry.symptomChips, ["Energetic"]);
    assert.equal(patchedJson.entry.notes, "Felt great");

    const zeroCal = await fetch(`${baseUrl}/api/patient/progress/entries/${today}`, {
      method: "PATCH",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ calories: 0 }),
    });
    assert.equal(zeroCal.status, 200);
    assert.equal(((await zeroCal.json()) as any).entry.calories, 0, "0 calories must not be coerced to null");

    // 3. Backfill past date via PUT & delete
    const pastDate = new Date(Date.now() - 20 * 86400_000).toISOString().slice(0, 10);
    const putPast = await fetch(`${baseUrl}/api/patient/progress/entries/${pastDate}`, {
      method: "PUT",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({
        weight: 73.5,
        water: 2000,
        systolic: 122,
        diastolic: 78,
        glucose: 96,
      }),
    });
    assert.equal(putPast.status, 200);
    assert.equal(((await putPast.json()) as any).entry.weight, 73.5);

    // 4. Server-side validation rejects impossible values
    for (const badBody of [
      { weight: 500 },
      { water: -50 },
      { systolic: 110, diastolic: 120 },
      { glucose: 999 },
    ]) {
      const badRes = await fetch(`${baseUrl}/api/patient/progress/entries/${today}`, {
        method: "PATCH",
        headers: { ...auth1, "Content-Type": "application/json" },
        body: JSON.stringify(badBody),
      });
      assert.equal(badRes.status, 400, `Expected 400 for ${JSON.stringify(badBody)}`);
    }

    const futureDate = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
    const futureRes = await fetch(`${baseUrl}/api/patient/progress/entries/${futureDate}`, {
      method: "PUT",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ weight: 70 }),
    });
    assert.equal(futureRes.status, 400);

    // 5. Goals CRUD
    const putGoals = await fetch(`${baseUrl}/api/patient/progress/goals`, {
      method: "PUT",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ weightTargetKg: 68, waterTargetMl: 2500 }),
    });
    assert.equal(putGoals.status, 200);
    assert.equal(((await putGoals.json()) as any).goals.waterTargetMl, 2500);

    // 6. Summary stats (averages, deltas, streak, insights)
    const sumRes = await fetch(`${baseUrl}/api/patient/progress/summary`, { headers: auth1 });
    assert.equal(sumRes.status, 200);
    const sumJson = (await sumRes.json()) as any;
    assert.ok(sumJson.streakDays >= 1);
    assert.ok(sumJson.averages && sumJson.deltas);
    assert.ok(Array.isArray(sumJson.insights));

    // 7. Progress Photos upload, authenticated serve, cross-user isolation, delete
    const imgWithExif = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 22, g: 125, b: 115 } },
    })
      .withMetadata({ exif: { IFD0: { ImageDescription: "SecretGPSMarker" } } })
      .jpeg({ quality: 85 })
      .toBuffer();

    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(imgWithExif)], { type: "image/jpeg" }), "check.jpg");
    fd.append("category", "front");
    fd.append("photoDate", today);
    fd.append("note", "Morning check");

    const uploadPhoto = await fetch(`${baseUrl}/api/patient/progress/photos`, {
      method: "POST",
      headers: auth1,
      body: fd,
    });
    assert.equal(uploadPhoto.status, 201);
    const photoJson = (await uploadPhoto.json()) as any;
    const photoId = photoJson.photo.id;
    assert.equal(photoJson.photo.file_path, undefined, "Raw path must never be exposed");

    // Wrong file type rejected
    const badFd = new FormData();
    badFd.append("file", new Blob([Buffer.from("<html>bad</html>")], { type: "text/html" }), "bad.jpg");
    const badPhoto = await fetch(`${baseUrl}/api/patient/progress/photos`, {
      method: "POST",
      headers: auth1,
      body: badFd,
    });
    assert.equal(badPhoto.status, 400);

    // Authenticated file fetch works for owner and strips EXIF
    const fileRes = await fetch(`${baseUrl}/api/patient/progress/photos/${photoId}/file`, { headers: auth1 });
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get("x-content-type-options"), "nosniff");
    const returnedBuf = Buffer.from(await fileRes.arrayBuffer());
    assert.equal(returnedBuf.includes(Buffer.from("SecretGPSMarker")), false, "EXIF metadata must be stripped");

    // Cross-user isolation: Patient 2 cannot read or delete Patient 1's photo or entry
    const crossPhoto = await fetch(`${baseUrl}/api/patient/progress/photos/${photoId}/file`, { headers: auth2 });
    assert.equal(crossPhoto.status, 404);
    const crossDel = await fetch(`${baseUrl}/api/patient/progress/entries/${pastDate}`, {
      method: "DELETE",
      headers: auth2,
    });
    assert.equal(crossDel.status, 404);

    // Delete entry and delete all photos
    const delEntry = await fetch(`${baseUrl}/api/patient/progress/entries/${pastDate}`, {
      method: "DELETE",
      headers: auth1,
    });
    assert.equal(delEntry.status, 200);

    const delAllPhotos = await fetch(`${baseUrl}/api/patient/progress/photos`, {
      method: "DELETE",
      headers: auth1,
    });
    assert.equal(delAllPhotos.status, 200);
    assert.equal(((await delAllPhotos.json()) as any).deletedCount, 1);

    console.log("Stage 1 Progress backend suite PASSED (all checks).");
  } finally {
    server.close();
    db.close();
    fs.rmSync(tempDbPath, { force: true });
    fs.rmSync(`${tempDbPath}-wal`, { force: true });
    fs.rmSync(`${tempDbPath}-shm`, { force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
