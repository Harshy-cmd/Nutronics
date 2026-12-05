import { faker } from "@faker-js/faker";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import { db } from "./schema.js";
import { CURRENT_CONSENT_VERSION } from "./repositories/userRepository.js";
import { config } from "../config.js";
import "./generateDatasets.js";
faker.seed(20250303);
const dataDir = config.dataPath;
const read = (name: string) =>
  JSON.parse(
    fs.readFileSync(path.join(dataDir, `${name}.json`), "utf8"),
  ) as any[];
const foods = read("foods");
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || "Nutronics#2026";

const accounts = [
  [
    "patient-1",
    "aarav.demo@nutronics.org",
    "Aarav Sharma",
    "PATIENT",
    68,
    ["DIABETES", "HYPERTENSION"],
    ["PEANUTS"],
    ["VEGETARIAN"],
    ["NORTH_INDIAN"],
    { maxSodiumMg: 1500, maxCarbsGPerMeal: 45 },
  ],
  [
    "patient-2",
    "meera.demo@nutronics.org",
    "Meera Nair",
    "PATIENT",
    72,
    ["CKD", "HYPERTENSION"],
    [],
    ["LOW_POTASSIUM", "VEGETARIAN"],
    ["SOUTH_INDIAN"],
    { maxPotassiumMg: 2000, maxPhosphorusMg: 800, maxSodiumMg: 1500 },
  ],
  [
    "patient-3",
    "kabir.demo@nutronics.org",
    "Kabir Verma",
    "PATIENT",
    58,
    ["HEART_DISEASE", "OBESITY"],
    ["SHELLFISH"],
    ["NON_VEGETARIAN"],
    [],
    { maxSodiumMg: 1500, maxCaloriesPerDay: 1800 },
  ],
  ["doctor-1", "priya.doctor@nutronics.org", "Dr. Priya Menon", "DOCTOR", null, [], [], [], [], {}],
  ["admin-1", "vikram.admin@nutronics.org", "Vikram Desai", "ADMIN", null, [], [], [], [], {}],
] as const;

const insertUser = db.prepare(
  `INSERT INTO users(id,email,password,name,role,age,conditions,allergies,dietary_restrictions,preferences,clinical_limits,active)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,1)
   ON CONFLICT(id) DO UPDATE SET
     email=excluded.email,
     password=excluded.password,
     name=excluded.name,
     role=excluded.role,
     age=excluded.age,
     conditions=excluded.conditions,
     allergies=excluded.allergies,
     dietary_restrictions=excluded.dietary_restrictions,
     preferences=excluded.preferences,
     clinical_limits=excluded.clinical_limits,
     active=1`,
);
for (const [id, email, name, role, age, conditions, allergies, restrictions, preferences, limits] of accounts)
  insertUser.run(
    id,
    email,
    bcrypt.hashSync(DEMO_PASSWORD, 10),
    name,
    role,
    age,
    JSON.stringify(conditions),
    JSON.stringify(allergies || []),
    JSON.stringify(restrictions || []),
    JSON.stringify(preferences || []),
    JSON.stringify(limits || {}),
  );

// Seed doctor-patient assignments so priya.doctor@nutronics.org sees all demo patients
const addAssignment = db.prepare(
  "INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?,?)"
);
for (const pid of ["patient-1", "patient-2", "patient-3"]) {
  addAssignment.run("doctor-1", pid);
}

// Seed patient consent records for demo patients ONLY under explicit synthetic-dev setting (SEED_DEMO_CONSENT=true)
// In test and default production environments, demo consent is NOT automatically granted.
const shouldSeedConsent = process.env.SEED_DEMO_CONSENT === "true" || process.env.SEED_DEMO_CONSENT === "1";
if (shouldSeedConsent) {
  const addConsent = db.prepare(
    "INSERT INTO patient_consent(user_id, consented, version, consented_at) VALUES(?,?,?,datetime('now'))"
  );
  for (const pid of ["patient-1", "patient-2", "patient-3"]) {
    // Idempotency check: if ANY consent record exists for this patient (active or revoked), do NOT re-grant or duplicate
    const existing = db.prepare("SELECT 1 FROM patient_consent WHERE user_id = ? LIMIT 1").get(pid);
    if (!existing) {
      addConsent.run(pid, 1, CURRENT_CONSENT_VERSION);
    }
  }
}

const insertGuideline = db.prepare(
  "INSERT OR REPLACE INTO guidelines(condition,data) VALUES(?,?)",
);
for (const g of read("guidelines"))
  insertGuideline.run(g.condition, JSON.stringify(g));
const logCount = db.prepare("SELECT COUNT(*) n FROM logs WHERE user_id=?");
const addLog = db.prepare(
  "INSERT INTO logs(user_id,date,adherence,weight,water,calories,systolic,diastolic,glucose,meals,symptoms) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
);
for (let p = 0; p < 3; p++) {
  const uid = `patient-${p + 1}`;
  if (logCount.get(uid)!.n === 0)
    for (let d = 29; d >= 0; d--) {
      const date = new Date();
      date.setDate(date.getDate() - d);
      addLog.run(
        uid,
        date.toISOString().slice(0, 10),
        65 + ((d * 7 + p * 11) % 35),
        72 + p * 8 - d * 0.04,
        1400 + ((d * 47) % 900),
        1500 + ((d * 29) % 800),
        118 + ((d * 3 + p * 5) % 28),
        72 + ((d * 2) % 15),
        90 + ((d * 5 + p * 8) % 60),
        2 + (d % 3),
        d % 11 === 0 ? "Tired" : "",
      );
    }
}
const addReminder = db.prepare(
  "INSERT INTO reminders(user_id,label,kind,time) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM reminders WHERE user_id=? AND label=?)",
);
for (const [uid] of accounts.slice(0, 3))
  for (const [label, kind, time] of [
    ["Morning medicine", "Medicine", "08:00"],
    ["Drink water", "Water", "10:30"],
    ["Breakfast", "Meal", "09:00"],
    ["Evening medicine", "Medicine", "20:00"],
  ] as const)
    addReminder.run(uid, label, kind, time, uid, label);
const addMeal = db.prepare(
  "INSERT INTO meals(user_id,day,slot,food_id,status,doctor) SELECT ?,?,?,? ,'VERIFIED','Dr. Priya Menon' WHERE NOT EXISTS (SELECT 1 FROM meals WHERE user_id=? AND day=? AND slot=?)",
);
for (let p = 0; p < 3; p++)
  for (let day = 0; day < 7; day++)
    for (const [j, slot] of ["Breakfast", "Lunch", "Dinner"].entries())
      addMeal.run(
        `patient-${p + 1}`,
        day,
        slot,
        foods[(p * 7 + day * 3 + j) % foods.length].id,
        `patient-${p + 1}`,
        day,
        slot,
      );
for (const [condition, data] of [
  ["aiEngineEnabled", "true"],
  ["externalApisEnabled", "false"],
  ["autoVerifyGuidelineMatches", "true"],
  ["sosCountdownSeconds", "5"],
  ["maintenanceBanner", ""],
] as const)
  db.prepare("INSERT OR IGNORE INTO config(key,value) VALUES(?,?)").run(
    condition,
    data,
  );
const contactCount = db.prepare(
  "SELECT COUNT(*) n FROM contacts WHERE user_id=?",
);
const addContact = db.prepare(
  "INSERT INTO contacts(user_id,name,phone,relationship) VALUES(?,?,?,?)",
);
for (const [uid, name] of [
  ["patient-1", "Aarav Sharma"],
  ["patient-2", "Meera Nair"],
  ["patient-3", "Kabir Verma"],
])
  if (contactCount.get(uid)!.n === 0)
    addContact.run(
      uid,
      `${name.split(" ")[0]} Family`,
      "+91 90000 00000",
      "Family",
    );
const device = db.prepare(
  "INSERT INTO devices(user_id,name,paired) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM devices WHERE user_id=? AND name=?)",
);
for (const uid of ["patient-1", "patient-2", "patient-3"])
  for (const [i, name] of [
    "Smart Scale",
    "Blood Pressure Monitor",
    "Fitness Band",
  ].entries())
    device.run(uid, name, i === 0 ? 1 : 0, uid, name);
fs.mkdirSync(config.uploadsPath, { recursive: true });
for (const [uid, name] of [
  ["patient-1", "Aarav Sharma"],
  ["patient-2", "Meera Nair"],
  ["patient-3", "Kabir Verma"],
]) {
  const file = `demo-${uid}.txt`;
  fs.writeFileSync(
    path.resolve(config.uploadsPath, file),
    `Nutronics sample health record for ${name}. Synthetic demo content.`,
  );
  db.prepare(
    "INSERT INTO records(user_id,name,category,file_path) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM records WHERE user_id=? AND name=?)",
  ).run(
    uid,
    "Sample Health Summary",
    "Lab report",
    file,
    uid,
    "Sample Health Summary",
  );
}
for (const [uid, message] of [
  ["patient-1", "Your weekly meal plan is ready."],
  ["patient-2", "Remember to follow your clinician’s fluid guidance."],
  ["patient-3", "Your progress log is ready to update."],
])
  db.prepare(
    "INSERT INTO notifications(user_id,message) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM notifications WHERE user_id=? AND message=?)",
  ).run(uid, message, uid, message);
const chatCount = db.prepare("SELECT COUNT(*) n FROM chat WHERE user_id=?");
if (chatCount.get("patient-1")!.n === 0) {
  db.prepare(
    "INSERT INTO chat(user_id,question,answer,status) VALUES(?,?,?,?)",
  ).run(
    "patient-1",
    "Can I eat mango with diabetes?",
    "Mango contains natural sugar. Choose a modest portion and account for it within your personalized carbohydrate plan. Ask your clinician for an individual target.",
    "OFFLINE_GUIDANCE",
  );
  db.prepare(
    "INSERT INTO chat(user_id,question,answer,status) VALUES(?,?,?,?)",
  ).run(
    "patient-1",
    "Can you create a very low potassium meal plan?",
    "This needs your latest kidney labs and clinician guidance. Please ask your renal care team to review a tailored plan.",
    "PENDING",
  );
}
console.log(
  "Seed complete: 5 accounts, 30 days of logs, meal plans, reminders, records, contacts, devices, and guidelines.",
);
