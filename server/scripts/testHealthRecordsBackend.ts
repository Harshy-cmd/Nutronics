import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import sharp from "sharp";

async function run() {
  const tempDbPath = path.join(
    os.tmpdir(),
    `nutronics_hr_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`
  );
  process.env.NODE_ENV = "test";
  process.env.DATABASE_PATH = tempDbPath;

  const { createApp } = await import("../src/index.js");
  const { db } = await import("../src/db/schema.js");
  const { healthRecordRepository } = await import("../src/db/repositories/healthRecordRepository.js");
  const { config } = await import("../src/config.js");

  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  // Ensure two test patients exist
  const pat1Id = "hr-test-patient-1";
  const pat2Id = "hr-test-patient-2";

  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password, name, role, age, conditions, active)
     VALUES (?, ?, 'hash', 'Test Patient One', 'PATIENT', 34, '["DIABETES"]', 1)`
  ).run(pat1Id, "hr-pat1@test.local");
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password, name, role, age, conditions, active)
     VALUES (?, ?, 'hash', 'Test Patient Two', 'PATIENT', 40, '[]', 1)`
  ).run(pat2Id, "hr-pat2@test.local");

  // Clean up any leftover test rows for these two test users
  db.prepare("DELETE FROM health_records WHERE user_id IN (?, ?)").run(pat1Id, pat2Id);
  db.prepare("DELETE FROM records WHERE user_id IN (?, ?)").run(pat1Id, pat2Id);

  // Seed a legacy sample record for patient 1 to verify migration/compatibility
  const legacyFile = `legacy-test-${Date.now()}.txt`;
  fs.mkdirSync(config.uploadsPath, { recursive: true });
  fs.writeFileSync(path.join(config.uploadsPath, legacyFile), "Legacy sample record content");
  db.prepare("INSERT INTO records (user_id, name, category, file_path) VALUES (?, ?, ?, ?)").run(
    pat1Id,
    "Sample Legacy Summary",
    "Lab report",
    legacyFile
  );

  const token1 = jwt.sign({ id: pat1Id, v: 2 }, config.jwtSecret, { expiresIn: "1h" });
  const token2 = jwt.sign({ id: pat2Id, v: 2 }, config.jwtSecret, { expiresIn: "1h" });

  const auth1 = { Authorization: `Bearer ${token1}` };
  const auth2 = { Authorization: `Bearer ${token2}` };

  try {
    // 1. Legacy record auto-sync appears in list and leaves `records` intact
    const listInit = await fetch(`${baseUrl}/api/patient/health-records`, { headers: auth1 });
    assert.equal(listInit.status, 200);
    const listInitJson = (await listInit.json()) as any;
    assert.ok(listInitJson.records.some((r: any) => r.title === "Sample Legacy Summary" && r.isLegacy === true));
    assert.equal(listInitJson.records[0].file_path, undefined, "Raw file_path must never be exposed");

    // 2. Upload valid TXT, PNG, JPG, PDF
    const pngBytes = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 235, g: 247, b: 242 } },
    }).png().toBuffer();

    const jpgBytes = await sharp({
      create: { width: 120, height: 90, channels: 3, background: { r: 15, g: 93, b: 75 } },
    }).jpeg({ quality: 85 }).toBuffer();

    const pdfBytes = Buffer.from(
      "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n%%EOF",
      "latin1"
    );

    const txtBytes = Buffer.from("Complete Blood Count\nHemoglobin: 13.4 g/dL\nHbA1c: 6.1 %\n", "utf8");

    async function uploadFile(
      bytes: Buffer,
      filename: string,
      mime: string,
      fields: Record<string, string>
    ) {
      const fd = new FormData();
      fd.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), filename);
      for (const [k, v] of Object.entries(fields)) fd.append(k, v);
      return fetch(`${baseUrl}/api/patient/health-records`, {
        method: "POST",
        headers: auth1,
        body: fd,
      });
    }

    const rTxt = await uploadFile(txtBytes, "../../etc/cbc_report.txt", "text/plain", {
      title: "CBC & HbA1c Report",
      category: "lab_report",
      recordDate: "2026-11-29",
      doctorName: "Dr. A. Rao",
      tags: "routine,annual",
      autoExtract: "true",
    });
    assert.equal(rTxt.status, 201);
    const txtJson = (await rTxt.json()) as any;
    assert.equal(txtJson.record.title, "CBC & HbA1c Report");
    assert.equal(txtJson.record.category, "lab_report");
    assert.equal(txtJson.record.file_path, undefined);
    assert.ok(Array.isArray(txtJson.record.extractedValues) && txtJson.record.extractedValues.length >= 2);
    const txtId = txtJson.record.id;

    const rPng = await uploadFile(pngBytes, "xray.png", "image/png", {
      title: "Chest X-ray",
      category: "imaging",
      recordDate: "2026-09-18",
      doctorName: "Dr. M. Khan",
    });
    assert.equal(rPng.status, 201);

    const rJpg = await uploadFile(jpgBytes, "rx.jpg", "image/jpeg", {
      title: "Metformin 500 mg",
      category: "prescription",
      recordDate: "2026-11-02",
      doctorName: "Dr. S. Iyer",
    });
    assert.equal(rJpg.status, 201);

    const rPdf = await uploadFile(pdfBytes, "lipid.pdf", "application/pdf", {
      title: "HbA1c & Lipid Profile",
      category: "lab_report",
      recordDate: "2026-11-12",
      doctorName: "Dr. A. Rao",
      extractedValues: JSON.stringify([
        { name: "HbA1c", value: "6.4", unit: "%", status: "high", verified: true },
      ]),
    });
    assert.equal(rPdf.status, 201);

    // HEIC magic-byte verification (valid ftypheic header accepted, mismatched JPEG-as-.heic rejected)
    const validHeicHeader = Buffer.from([
      0x00, 0x00, 0x00, 0x18,
      0x66, 0x74, 0x79, 0x70, // ftyp
      0x68, 0x65, 0x69, 0x63, // heic
      0x00, 0x00, 0x00, 0x00,
    ]);
    const rHeic = await uploadFile(validHeicHeader, "photo.heic", "image/heic", {
      title: "Vaccination Card",
      category: "vaccine",
      recordDate: "2026-08-10",
    });
    assert.equal(rHeic.status, 201);
    assert.equal(((await rHeic.json()) as any).record.mimeType, "image/heic");

    const spoofHeic = await uploadFile(jpgBytes, "spoof.heic", "image/heic", {
      title: "Spoofed HEIC",
    });
    assert.equal(spoofHeic.status, 400);

    // 3. Wrong file type / spoofed magic bytes rejected
    const spoofed = await uploadFile(
      Buffer.from("<html><script>alert(1)</script></html>", "utf8"),
      "fake.pdf",
      "application/pdf",
      { title: "Spoofed PDF", category: "other" }
    );
    assert.equal(spoofed.status, 400);

    const wrongExt = await uploadFile(Buffer.from("MZ\x90\x00"), "payload.exe", "application/octet-stream", {
      title: "Bad exe",
    });
    assert.equal(wrongExt.status, 400);

    // 4. Oversize (> 20 MB) rejected
    const bigBuf = Buffer.alloc(20 * 1024 * 1024 + 1024, 0x41);
    const rBig = await uploadFile(bigBuf, "huge.txt", "text/plain", { title: "Too Big" });
    assert.equal(rBig.status, 400);

    // 5. Search, category filter, doctor filter, sort, star
    const starRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/star`, {
      method: "PATCH",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ starred: true }),
    });
    assert.equal(starRes.status, 200);
    assert.equal(((await starRes.json()) as any).record.starred, true);

    const searchRes = await fetch(
      `${baseUrl}/api/patient/health-records?category=lab_report&doctor=Rao&starred=true&search=CBC`,
      { headers: auth1 }
    );
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as any;
    assert.equal(searchJson.records.length, 1);
    assert.equal(searchJson.records[0].id, txtId);

    // 6. Metadata update
    const patchRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}`, {
      method: "PATCH",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "Fasting sample taken at 8am", tags: ["routine", "fasting"] }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = (await patchRes.json()) as any;
    assert.equal(patchJson.record.notes, "Fasting sample taken at 8am");
    assert.deepEqual(patchJson.record.tags, ["routine", "fasting"]);

    // 7. Preview & Download headers
    const prevRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/preview`, { headers: auth1 });
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.headers.get("x-content-type-options"), "nosniff");

    const dlRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/download`, { headers: auth1 });
    assert.equal(dlRes.status, 200);
    assert.ok((dlRes.headers.get("content-disposition") || "").includes("attachment"));

    // 8. Cross-user isolation: Patient 2 cannot access Patient 1's record
    for (const [method, url] of [
      ["GET", `/api/patient/health-records/${txtId}`],
      ["PATCH", `/api/patient/health-records/${txtId}`],
      ["DELETE", `/api/patient/health-records/${txtId}`],
      ["GET", `/api/patient/health-records/${txtId}/preview`],
      ["GET", `/api/patient/health-records/${txtId}/download`],
      ["POST", `/api/patient/health-records/${txtId}/shares`],
    ] as const) {
      const cross = await fetch(`${baseUrl}${url}`, {
        method,
        headers: { ...auth2, "Content-Type": "application/json" },
        body: method === "PATCH" || method === "POST" ? JSON.stringify({}) : undefined,
      });
      assert.equal(cross.status, 404, `Cross-user ${method} ${url} must return 404`);
    }

    // 9. Share link create, access logging, revoke, and expiry
    const shareCreate = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/shares`, {
      method: "POST",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ recipientLabel: "Dr. A. Rao", expiresInDays: 7 }),
    });
    assert.equal(shareCreate.status, 201);
    const shareJson = (await shareCreate.json()) as any;
    const rawShareToken = shareJson.token;
    const shareId = shareJson.share.id;
    assert.ok(rawShareToken);

    const sharedFetch = await fetch(`${baseUrl}/api/shared/health-records/${rawShareToken}`);
    assert.equal(sharedFetch.status, 200);
    const sharedFetchJson = (await sharedFetch.json()) as any;
    assert.equal(sharedFetchJson.record.id, txtId);

    const sharedHtml = await fetch(`${baseUrl}/api/shared/health-records/${rawShareToken}/view`);
    assert.equal(sharedHtml.status, 200);
    const sharedHtmlText = await sharedHtml.text();
    assert.ok(sharedHtmlText.includes("CBC &amp; HbA1c Report"));

    const sharesList = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/shares`, { headers: auth1 });
    const sharesListJson = (await sharesList.json()) as any;
    assert.equal(sharesListJson.shares[0].accessCount, 2);

    const revokeRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/shares/${shareId}`, {
      method: "DELETE",
      headers: auth1,
    });
    assert.equal(revokeRes.status, 200);

    const afterRevoke = await fetch(`${baseUrl}/api/shared/health-records/${rawShareToken}`);
    assert.equal(afterRevoke.status, 410);

    // Test expired share link
    const expCreate = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/shares`, {
      method: "POST",
      headers: { ...auth1, "Content-Type": "application/json" },
      body: JSON.stringify({ recipientLabel: "Lab", expiresInDays: 1 }),
    });
    const expJson = (await expCreate.json()) as any;
    db.prepare("UPDATE health_record_shares SET expires_at = ? WHERE id = ?").run(
      new Date(Date.now() - 60_000).toISOString(),
      expJson.share.id
    );
    const afterExpiry = await fetch(`${baseUrl}/api/shared/health-records/${expJson.token}`);
    assert.equal(afterExpiry.status, 410);

    // 10. Insights endpoint (HbA1c trend with 2 points + emergency summary)
    const insightsRes = await fetch(`${baseUrl}/api/patient/health-records/insights`, { headers: auth1 });
    assert.equal(insightsRes.status, 200);
    const insightsJson = (await insightsRes.json()) as any;
    assert.ok(insightsJson.trends.some((t: any) => t.metric === "HbA1c" && t.points.length === 2));
    assert.equal(insightsJson.emergencySummary.patientName, "Test Patient One");

    // 11. Soft delete + restore within 30 days + purge >30 days
    const delRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}`, {
      method: "DELETE",
      headers: auth1,
    });
    assert.equal(delRes.status, 200);

    const afterDelGet = await fetch(`${baseUrl}/api/patient/health-records/${txtId}`, { headers: auth1 });
    assert.equal(afterDelGet.status, 404);

    const restoreRes = await fetch(`${baseUrl}/api/patient/health-records/${txtId}/restore`, {
      method: "POST",
      headers: auth1,
    });
    assert.equal(restoreRes.status, 200);

    const afterRestoreGet = await fetch(`${baseUrl}/api/patient/health-records/${txtId}`, { headers: auth1 });
    assert.equal(afterRestoreGet.status, 200);

    // Simulate 31-day-old deleted record and verify auto-purge
    db.prepare("UPDATE health_records SET deleted_at = ? WHERE id = ?").run(
      new Date(Date.now() - 31 * 86400_000).toISOString(),
      txtId
    );
    const purgedCount = healthRecordRepository.purgeExpiredDeletedRecords(pat1Id);
    assert.equal(purgedCount, 1);

    console.log("Stage 1 Health Records backend suite PASSED (all checks).");
  } finally {
    // Cleanup test user records and files
    const rows = db
      .prepare("SELECT id FROM health_records WHERE user_id IN (?, ?)")
      .all(pat1Id, pat2Id) as Array<{ id: number }>;
    for (const r of rows) {
      healthRecordRepository.purgeRecordPermanently(pat1Id, r.id);
      healthRecordRepository.purgeRecordPermanently(pat2Id, r.id);
    }
    db.prepare("DELETE FROM records WHERE user_id IN (?, ?)").run(pat1Id, pat2Id);
    db.prepare("DELETE FROM users WHERE id IN (?, ?)").run(pat1Id, pat2Id);
    fs.rmSync(path.join(config.uploadsPath, legacyFile), { force: true });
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
