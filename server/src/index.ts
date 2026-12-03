import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { config } from './config.js';
import { db } from './db/schema.js';
import { auth, roles } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { DISCLAIMER } from './services/aiEngine.js';
import { foods, medicines } from './services/dataService.js';
import { ensurePatientStarterData } from './services/starterDataService.js';
import { computeWeeklyAdherence } from './services/adherenceService.js';
import {
  usdaLookup,
  openFoodFactsLookup,
  rxNavLookup,
  fdaLookup,
  medlineLookup,
} from './services/externalDataService.js';
import { authRouter, safeUser } from './routes/auth.js';
import { attachRoutes } from './routes.js';
import { createAssistantRouter, type AssistantRouterOptions } from './routes/assistant.js';
import { GeminiProvider } from './services/llm/geminiProvider.js';
import { consentRouter } from './routes/consent.js';
import {
  createPatientHealthRecordsRouter,
  createSharedHealthRecordsRouter,
} from './routes/healthRecords.js';
import { downloadRecordObject } from './services/recordStorageService.js';
import { escapeCsvCell } from './utils/csv.js';
import { chatRepository } from './db/repositories/chatRepository.js';

fs.mkdirSync(config.uploadsPath, { recursive: true });

const upload = multer({
  dest: config.uploadsPath,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    cb(null, /\.(pdf|png|jpe?g|txt)$/i.test(file.originalname)),
});

import { isAllowedOrigin } from './corsConfig.js';
export { isAllowedOrigin };

export function createApp(options?: { assistant?: AssistantRouterOptions }) {
  const app = express();
  if (config.trustProxy) {
    app.set('trust proxy', config.trustProxy);
  }

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

const rows = (sql: string, ...args: any[]) => db.prepare(sql).all(...args);
const one = (sql: string, ...args: any[]) => db.prepare(sql).get(...args) as any;
const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, service: 'Nutronics API' })
);

// Mount dedicated auth routes (register, login, google, refresh, logout, forgot-password, reset-password, me)
app.use('/api/auth', authRouter);

// Expiring, revocable health-record share links (tokenized access, no patient session required)
app.use('/api/shared/health-records', createSharedHealthRecordsRouter());

// Patient routes
app.use('/api/patient', auth, roles('PATIENT'));

app.get('/api/patient/dashboard', (req, res) => {
  const uid = req.user!.id;
  ensurePatientStarterData(uid);
  const today = new Date().toISOString().slice(0, 10);
  const latest = one('SELECT * FROM logs WHERE user_id=? ORDER BY date DESC LIMIT 1', uid);
  const recentLogs = rows(
    'SELECT date, adherence, water, meals FROM logs WHERE user_id=? ORDER BY date DESC LIMIT 30',
    uid
  );
  const todays = rows('SELECT * FROM meals WHERE user_id=? AND day=0', uid).map(
    (m: any) => ({ ...m, ...foods.find((f: any) => f.id === m.food_id) })
  );
  const reminders = rows('SELECT * FROM reminders WHERE user_id=? ORDER BY time', uid);
  const weeklyAdherence = computeWeeklyAdherence({
    todayIso: today,
    logs: recentLogs as any[],
    reminders: reminders as any[],
    todaysMealsCount: todays.length,
  });
  res.json({
    user: safeUser(one('SELECT * FROM users WHERE id=?', uid)),
    today,
    adherence: weeklyAdherence.weeklyPercent,
    weeklyAdherence,
    log: latest,
    meals: todays,
    reminders,
    disclaimer: DISCLAIMER,
  });
});

app.get('/api/patient/diet', (req, res) => {
  ensurePatientStarterData(req.user!.id);
  res.json({
    meals: rows(
      'SELECT * FROM meals WHERE user_id=? ORDER BY day,slot',
      req.user!.id
    ).map((m: any) => ({ ...m, ...foods.find((f: any) => f.id === m.food_id) })),
    foods: foods.slice(0, 40),
    disclaimer: DISCLAIMER,
  });
});

app.post('/api/patient/diet/swap', (req, res) => {
  const p = z.object({ mealId: z.number(), foodId: z.string() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Invalid meal swap' });
  const meal = one('SELECT * FROM meals WHERE id=? AND user_id=?', p.data.mealId, req.user!.id);
  if (!meal) return res.status(404).json({ error: 'Meal not found' });
  run("UPDATE meals SET food_id=?,status='PENDING' WHERE id=?", p.data.foodId, p.data.mealId);
  res.json({ ok: true, verificationStatus: 'PENDING' });
});

app.get('/api/patient/reminders', (req, res) => {
  ensurePatientStarterData(req.user!.id);
  res.json({
    reminders: rows('SELECT * FROM reminders WHERE user_id=? ORDER BY time', req.user!.id),
  });
});

app.post('/api/patient/reminders', (req, res) => {
  const p = z
    .object({
      label: z.string().min(1),
      kind: z.enum(['Medicine', 'Water', 'Meal']),
      time: z.string(),
    })
    .safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Invalid reminder' });
  const result = run(
    'INSERT INTO reminders(user_id,label,kind,time) VALUES(?,?,?,?)',
    req.user!.id,
    p.data.label,
    p.data.kind,
    p.data.time
  );
  res.status(201).json(one('SELECT * FROM reminders WHERE id=?', result.lastInsertRowid));
});

app.patch('/api/patient/reminders/:id', (req, res) => {
  const id = Number(req.params.id);
  const item = one('SELECT * FROM reminders WHERE id=? AND user_id=?', id, req.user!.id);
  if (!item) return res.status(404).json({ error: 'Reminder not found' });
  if (req.body.done !== undefined)
    run('UPDATE reminders SET done=? WHERE id=?', req.body.done ? 1 : 0, id);
  if (req.body.snooze)
    run("UPDATE reminders SET snoozed_until=datetime('now','+15 minutes') WHERE id=?", id);
  res.json(one('SELECT * FROM reminders WHERE id=?', id));
});

app.delete('/api/patient/reminders/:id', (req, res) => {
  run('DELETE FROM reminders WHERE id=? AND user_id=?', Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

app.get('/api/patient/progress', (req, res) => {
  ensurePatientStarterData(req.user!.id);
  res.json({
    logs: rows('SELECT * FROM logs WHERE user_id=? ORDER BY date', req.user!.id),
  });
});

app.post('/api/patient/progress', (req, res) => {
  const p = z
    .object({
      weight: z.number().optional(),
      water: z.number().optional(),
      calories: z.number().optional(),
      systolic: z.number().optional(),
      diastolic: z.number().optional(),
      glucose: z.number().optional(),
      meals: z.number().optional(),
      symptoms: z.string().optional(),
    })
    .safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Invalid progress values' });
  const today = new Date().toISOString().slice(0, 10);
  const prior = one('SELECT * FROM logs WHERE user_id=? AND date=?', req.user!.id, today);
  const v = { ...prior, ...p.data };
  if (prior)
    run(
      'UPDATE logs SET weight=?,water=?,calories=?,systolic=?,diastolic=?,glucose=?,meals=?,symptoms=?,adherence=? WHERE id=?',
      v.weight || null,
      v.water || null,
      v.calories || null,
      v.systolic || null,
      v.diastolic || null,
      v.glucose || null,
      v.meals || 0,
      v.symptoms || '',
      Math.min(100, (v.meals || 0) * 30),
      prior.id
    );
  else
    run(
      'INSERT INTO logs(user_id,date,adherence,weight,water,calories,systolic,diastolic,glucose,meals,symptoms) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      req.user!.id,
      today,
      80,
      v.weight || null,
      v.water || null,
      v.calories || null,
      v.systolic || null,
      v.diastolic || null,
      v.glucose || null,
      v.meals || 0,
      v.symptoms || ''
    );
  res.json({ log: one('SELECT * FROM logs WHERE user_id=? AND date=?', req.user!.id, today) });
});

let assistantOptions = options?.assistant;
if (!assistantOptions?.provider && process.env.AI_ENABLED === 'true') {
  assistantOptions = {
    ...assistantOptions,
    provider: new GeminiProvider(),
  };
}
app.use('/api/patient/assistant', createAssistantRouter(assistantOptions));
app.use('/api/patient/consent', consentRouter);
app.use('/api/patient/health-records', createPatientHealthRecordsRouter());

app.get('/api/patient/records', (req, res) =>
  res.json({
    records: rows(
      'SELECT id,name,category,created_at FROM records WHERE user_id=? ORDER BY id DESC',
      req.user!.id
    ),
  })
);

app.post('/api/patient/records', upload.single('file'), (req, res) => {
  if (!req.file)
    return res.status(400).json({ error: 'Select a PDF, image, or text file under 5 MB' });
  const id = run(
    'INSERT INTO records(user_id,name,category,file_path) VALUES(?,?,?,?)',
    req.user!.id,
    req.body.name || req.file.originalname,
    req.body.category || 'Other',
    req.file.filename
  ).lastInsertRowid;
  res.status(201).json(one('SELECT id,name,category,created_at FROM records WHERE id=?', id));
});

app.get('/api/patient/records/:id/download', (req, res) => {
  const rec = one(
    'SELECT * FROM records WHERE id=? AND user_id=?',
    Number(req.params.id),
    req.user!.id
  );
  if (!rec) return res.status(404).json({ error: 'Record not found' });
  res.download(path.join(config.uploadsPath, rec.file_path), rec.name);
});

app.delete('/api/patient/records/:id', (req, res) => {
  const rec = one(
    'SELECT * FROM records WHERE id=? AND user_id=?',
    Number(req.params.id),
    req.user!.id
  );
  if (rec) {
    fs.rmSync(path.join(config.uploadsPath, rec.file_path), { force: true });
    run('DELETE FROM records WHERE id=?', rec.id);
  }
  res.json({ ok: true });
});

app.get('/api/patient/profile', (req, res) => {
  ensurePatientStarterData(req.user!.id);
  res.json({
    user: safeUser(one('SELECT * FROM users WHERE id=?', req.user!.id)),
    contacts: rows('SELECT * FROM contacts WHERE user_id=?', req.user!.id),
    activity: rows(
      "SELECT a.action,a.entity_type,a.entity_id,a.created_at,u.name actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE a.actor_id=? OR (a.entity_type='patient' AND a.entity_id=?) ORDER BY a.id DESC LIMIT 50",
      req.user!.id,
      req.user!.id
    ),
  });
});

function buildPatientExportData(userId: string) {
  const user = one('SELECT id,email,name,role,age,conditions,settings,created_at FROM users WHERE id=?', userId);
  const logs = rows('SELECT * FROM logs WHERE user_id=? ORDER BY date', userId);
  const reminders = rows('SELECT * FROM reminders WHERE user_id=? ORDER BY time', userId);
  const meals = rows('SELECT * FROM meals WHERE user_id=? ORDER BY day,slot', userId);
  // Strip clinical notes (doctor_note) from legacy chat export
  const conversations = rows('SELECT id,question,answer,status,created_at FROM chat WHERE user_id=? ORDER BY id', userId);
  const assistantConversations = rows(
    'SELECT id,title,created_at,updated_at FROM conversations WHERE user_id=? ORDER BY created_at,id',
    userId
  );
  const assistantMessages = rows(
    'SELECT id,conversation_id,role,content,intent,trust_label,is_offline_guidance,reply_kind,escalation_status,created_at FROM messages WHERE user_id=? ORDER BY id',
    userId
  ).map((m: any) => {
    const isAssistant = m.role === 'assistant';
    const reviewState = isAssistant ? chatRepository.getMessageReviewState(m.id) : 'NONE';
    const isApproved = isAssistant ? chatRepository.isMessageDoctorApproved(m.id) : false;
    const safeTrustLabel = isAssistant
      ? (isApproved ? 'Doctor approved' : (m.trust_label === 'Doctor approved' ? 'Needs review' : (m.trust_label ?? null)))
      : (m.trust_label ?? null);
    return {
      id: m.id,
      conversation_id: m.conversation_id,
      role: m.role,
      content: m.content,
      intent: m.intent ?? null,
      trust_label: safeTrustLabel,
      is_offline_guidance: Boolean(m.is_offline_guidance),
      reply_kind: m.reply_kind ?? null,
      escalation_status: m.escalation_status,
      review_state: reviewState,
      created_at: m.created_at,
    };
  });
  const consentHistory = rows(
    'SELECT id,consented,version,consented_at,revoked_at FROM patient_consent WHERE user_id=? ORDER BY id',
    userId
  ).map((c: any) => ({ ...c, consented: Boolean(c.consented) }));
  const records = rows('SELECT id,name,category,created_at FROM records WHERE user_id=? ORDER BY id', userId);
  const contacts = rows('SELECT id,name,phone,relationship FROM contacts WHERE user_id=?', userId);
  const sos = rows('SELECT id,created_at FROM sos WHERE user_id=? ORDER BY id', userId);
  const notifications = rows('SELECT id,message,read,created_at FROM notifications WHERE user_id=? ORDER BY id', userId);
  return {
    user,
    logs,
    reminders,
    meals,
    conversations,
    assistantConversations,
    assistantMessages,
    consentHistory,
    records,
    contacts,
    sos,
    notifications,
  };
}

app.get('/api/patient/export', (req, res) => {
  const data = buildPatientExportData(req.user!.id);
  res.setHeader('Content-Disposition', 'attachment; filename="nutronics-data-export.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    note: 'Health record files are not bundled; download them separately from Health records.',
    ...data,
  });
});

app.get('/api/patient/export.csv', (req, res) => {
  const data = buildPatientExportData(req.user!.id);
  const sections: Array<[string, any[]]> = [
    ['profile', data.user ? [data.user] : []],
    ['logs', data.logs],
    ['reminders', data.reminders],
    ['meals', data.meals],
    ['conversations', data.conversations],
    ['assistant_conversations', data.assistantConversations],
    ['assistant_messages', data.assistantMessages],
    ['consent_history', data.consentHistory],
    ['records', data.records],
    ['contacts', data.contacts],
    ['sos', data.sos],
    ['notifications', data.notifications],
  ];
  const lines = ['section,record_json'];
  for (const [name, recs] of sections) {
    for (const record of recs) {
      lines.push(`${escapeCsvCell(name)},${escapeCsvCell(JSON.stringify(record))}`);
    }
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nutronics-data-export.csv"');
  res.send(lines.join('\r\n'));
});

app.post('/api/patient/deletion-request', (req, res) => {
  run("INSERT OR IGNORE INTO deletion_requests(user_id,status) VALUES(?,'PENDING')", req.user!.id);
  run("INSERT INTO audit_logs(actor_id,action,entity_type,entity_id) VALUES(?,?,?,?)", req.user!.id, 'account_deletion_requested', 'user', req.user!.id);
  res.status(202).json({ ok: true, message: 'Your request was recorded. Account and file deletion requires administrator follow-up; this request does not immediately erase data.' });
});

app.patch('/api/patient/profile', (req, res) => {
  const user = one('SELECT * FROM users WHERE id=?', req.user!.id);
  const settings = { ...JSON.parse(user.settings || '{}'), ...(req.body.settings || {}) };
  run(
    'UPDATE users SET name=?,age=?,conditions=?,settings=? WHERE id=?',
    req.body.name || user.name,
    req.body.age || user.age,
    JSON.stringify(req.body.conditions || JSON.parse(user.conditions)),
    JSON.stringify(settings),
    user.id
  );
  res.json({ user: safeUser(one('SELECT * FROM users WHERE id=?', user.id)) });
});

app.post('/api/patient/contacts', (req, res) => {
  const p = z
    .object({
      name: z.string().min(1),
      phone: z.string().min(5),
      relationship: z.string().min(1),
    })
    .safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Enter contact details' });
  const r = run(
    'INSERT INTO contacts(user_id,name,phone,relationship) VALUES(?,?,?,?)',
    req.user!.id,
    p.data.name,
    p.data.phone,
    p.data.relationship
  );
  res.status(201).json(one('SELECT * FROM contacts WHERE id=?', r.lastInsertRowid));
});

app.delete('/api/patient/contacts/:id', (req, res) => {
  run('DELETE FROM contacts WHERE id=? AND user_id=?', Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

app.get('/api/patient/devices', (req, res) => {
  ensurePatientStarterData(req.user!.id);
  res.json({ devices: rows('SELECT * FROM devices WHERE user_id=?', req.user!.id) });
});

app.post('/api/patient/devices', (req, res) => {
  const name = String(req.body.name || 'Health Tracker');
  const r = run('INSERT INTO devices(user_id,name,paired) VALUES(?,?,0)', req.user!.id, name);
  res.status(201).json(one('SELECT * FROM devices WHERE id=?', r.lastInsertRowid));
});

app.patch('/api/patient/devices/:id', (req, res) => {
  run(
    'UPDATE devices SET paired=? WHERE id=? AND user_id=?',
    req.body.paired ? 1 : 0,
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

// TODO(device): integrate Web Bluetooth API / flutter_blue_plus in the mobile app
app.post('/api/patient/devices/:id/sync', (req, res) => {
  const existing = one(
    'SELECT * FROM devices WHERE id=? AND user_id=?',
    Number(req.params.id),
    req.user!.id
  );
  if (!existing) return res.status(404).json({ error: 'Device not found' });
  const reading = {
    weight: 68 + Math.round(Math.random() * 15),
    water: 1700,
    systolic: 120 + Math.round(Math.random() * 15),
    diastolic: 75 + Math.round(Math.random() * 8),
    glucose: 100 + Math.round(Math.random() * 25),
    meals: 2,
    calories: 1600,
  };
  res.json({ reading });
});

app.get('/api/patient/notifications', (req, res) =>
  res.json({
    notifications: rows(
      'SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC',
      req.user!.id
    ),
  })
);

app.patch('/api/patient/notifications/:id', (req, res) => {
  run(
    'UPDATE notifications SET read=1 WHERE id=? AND user_id=?',
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

app.post('/api/patient/sos', (req, res) => {
  run('INSERT INTO sos(user_id) VALUES(?)', req.user!.id);
  run(
    "INSERT INTO notifications(user_id,message) SELECT id,? FROM users WHERE role='DOCTOR'",
    'SOS alert dispatched by ' + req.user!.name
  );
  res.json({
    recorded: true,
    dispatched: false,
    contacts: rows('SELECT name,phone,relationship FROM contacts WHERE user_id=?', req.user!.id),
    message: 'The event was recorded and an in-app notice was created for assigned doctors. No SMS, phone call, or emergency service was contacted.',
  });
});

attachRoutes(app);

app.get('/api/doctor/patients/:patientId/records/:recordId/download', async (req, res) => {
  const patientId = String(req.params.patientId);
  const assignment = one(
    'SELECT 1 FROM doctor_patient_assignments WHERE doctor_id=? AND patient_id=?',
    req.user!.id,
    patientId
  );
  if (!assignment) {
    return res.status(403).json({ error: 'Doctor is not assigned to this patient' });
  }

  const recordIdStr = String(req.params.recordId);
  if (recordIdStr.includes('..') || !/^\d+$/.test(recordIdStr)) {
    return res.status(400).json({ error: 'Invalid record ID: path traversal or invalid format rejected' });
  }
  const recordId = Number(recordIdStr);

  const record = one(
    `SELECT r.id,r.name,r.file_path FROM records r
     JOIN users p ON p.id=r.user_id AND p.role='PATIENT' AND p.active=1
     WHERE r.id=? AND r.user_id=?`,
    recordId,
    patientId
  );
  if (!record) return res.status(404).json({ error: 'Record not found' });

  if (record.file_path.includes('..') || path.isAbsolute(record.file_path)) {
    return res.status(400).json({ error: 'Invalid record file path: path traversal rejected' });
  }

  try {
    const file = await downloadRecordObject(record.file_path);
    run("INSERT INTO audit_logs(actor_id,action,entity_type,entity_id) VALUES(?,?,?,?)", req.user!.id, 'assigned_patient_record_downloaded', 'record', String(record.id));
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(record.name)}`);
    res.send(Buffer.from(file.bytes));
  } catch (err: any) {
    if (err.message && err.message.includes('Path traversal')) {
      return res.status(400).json({ error: err.message });
    }
    res.status(404).json({ error: err.message || 'File not found' });
  }
});

app.post('/api/admin/lookup', async (req, res) => {
  const q = String(req.body.query || '');
  const fallback = {
    source: 'local',
    results: foods.filter((f: any) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 5),
  };
  if (req.body.kind === 'medicine')
    return res.json({
      data: await rxNavLookup(
        q,
        medicines.filter((m: any) => m.genericName.toLowerCase().includes(q.toLowerCase()))
      ),
    });
  if (req.body.kind === 'condition') return res.json({ data: await medlineLookup(q, fallback) });
  const [usda, off] = await Promise.all([
    usdaLookup(q, fallback),
    openFoodFactsLookup(q, fallback),
  ]);
  res.json({ usda, openFoodFacts: off, fda: await fdaLookup(q, { source: 'local' }) });
});

app.get('/api/shared/foods', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  res.json({
    foods: foods.filter((f: any) => !q || f.name.toLowerCase().includes(q)),
    disclaimer: DISCLAIMER,
  });
});

app.get('/api/shared/medicines', (_req, res) =>
  res.json({
    medicines,
    disclaimer: DISCLAIMER,
  })
);

app.get('/api/shared/guidelines', (_req, res) =>
  res.json({
    guidelines: rows('SELECT * FROM guidelines').map((g: any) => JSON.parse(g.data)),
    disclaimer: DISCLAIMER,
  })
);

app.use(errorHandler);
  return app;
}

export const app = createApp();

if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  app.listen(config.port, config.host, () =>
    console.log(`Nutronics API listening on http://${config.host}:${config.port}`)
  );
}
// TODO(email): integrate transactional email provider
// TODO(sms): integrate Twilio / native SMS gateway
