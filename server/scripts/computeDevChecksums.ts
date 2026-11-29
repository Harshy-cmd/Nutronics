import path from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const dbPath = path.resolve(import.meta.dirname, "../data/nutronics.sqlite");
const db = new DatabaseSync(dbPath, { readOnly: true });

// Scheme 1: full table names
const s1 = {
  users: db.prepare("SELECT * FROM users ORDER BY id").all(),
  chat: db.prepare("SELECT * FROM chat ORDER BY id").all(),
  meals: db.prepare("SELECT * FROM meals ORDER BY id").all(),
  logs: db.prepare("SELECT * FROM logs ORDER BY id").all(),
  patient_consent: db.prepare("SELECT * FROM patient_consent ORDER BY id").all(),
  doctor_approvals: db.prepare("SELECT * FROM doctor_approvals ORDER BY id").all(),
};
const hash1 = createHash("sha256").update(JSON.stringify(s1)).digest("hex");

// Scheme 2: shorthand keys
const s2 = {
  users: s1.users,
  chat: s1.chat,
  meals: s1.meals,
  logs: s1.logs,
  consent: s1.patient_consent,
  approvals: s1.doctor_approvals,
};
const hash2 = createHash("sha256").update(JSON.stringify(s2)).digest("hex");

console.log("=== DEV DATABASE CHECKSUMS (READ-ONLY) ===");
console.log("Scheme 1 (Full table names):", hash1);
console.log("Scheme 2 (Shorthand keys):  ", hash2);

db.close();
