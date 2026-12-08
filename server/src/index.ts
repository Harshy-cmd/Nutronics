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
import { createProgressRouter } from './routes/progress.js';
import { createDietRouter, type DietRouterOptions } from './routes/diet.js';
import { getDishImageMap, getPatientDietPlan, getVerifiedDietFoods } from './services/diet/dietService.js';
import { getPatientRemindersPayload, syncTodayReminderDailyStatus } from './services/remindersService.js';
import { deriveDishTags, DISH_TAG_THRESHOLDS, type DishTagKey } from './config/dietThresholds.js';
import { deleteRecordObject, downloadRecordObject } from './services/recordStorageService.js';
import { escapeCsvCell } from './utils/csv.js';
import { chatRepository } from './db/repositories/chatRepository.js';
import { syncUsersFromSupabase } from './services/supabaseUserSync.js';

fs.mkdirSync(config.uploadsPath, { recursive: true });

const upload = multer({
  dest: config.uploadsPath,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    cb(null, /\.(pdf|png|jpe?g|txt)$/i.test(file.originalname)),
});

import { isAllowedOrigin } from './corsConfig.js';
export { isAllowedOrigin };

export function createApp(options?: { assistant?: AssistantRouterOptions; diet?: DietRouterOptions }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) {
    app.set('trust proxy', config.trustProxy);
  }

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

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
  const dietPlan = getPatientDietPlan(uid);
  const todays = dietPlan.today.meals.map((m) => ({
    id: m.dishes[0]?.itemId || 0,
    day: m.day,
    slot: m.slot,
    food_id: m.dishes[0]?.foodId || '',
    name: m.dishSummary,
    calories: m.totals.calories,
    proteinG: m.totals.proteinG,
    status: m.status,
  }));
  const reminders = rows('SELECT * FROM reminders WHERE user_id=? ORDER BY time', uid);
  const weeklyAdherence = computeWeeklyAdherence({
    todayIso: today,
    logs: recentLogs as any[],
    reminders: reminders as any[],
    todaysMealsCount: todays.filter((m) => Boolean(m.food_id)).length,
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

app.use('/api/patient/diet', createDietRouter(options?.diet));

app.get('/api/patient/reminders', (req, res) => {
  res.json(getPatientRemindersPayload(req.user!.id));
});

app.post('/api/patient/reminders', (req, res) => {
  const p = z
    .object({
      label: z.string().trim().min(1),
      kind: z.enum(['Medicine', 'Water', 'Meal']),
      time: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format'),
      frequency: z.enum(['Daily', 'Weekdays', 'As needed']).optional().default('Daily'),
    })
    .safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Invalid reminder' });
  const result = run(
    'INSERT INTO reminders(user_id,label,kind,time,frequency) VALUES(?,?,?,?,?)',
    req.user!.id,
    p.data.label,
    p.data.kind,
    p.data.time,
    p.data.frequency
  );
  syncTodayReminderDailyStatus(req.user!.id);
  res.status(201).json(one('SELECT * FROM reminders WHERE id=?', result.lastInsertRowid));
});

app.patch('/api/patient/reminders/:id', (req, res) => {
  const id = Number(req.params.id);
  const item = one('SELECT * FROM reminders WHERE id=? AND user_id=?', id, req.user!.id);
  if (!item) return res.status(404).json({ error: 'Reminder not found' });

  const parsed = z
    .object({
      done: z.boolean().optional(),
      snooze: z.boolean().optional(),
      label: z.string().trim().min(1).optional(),
      kind: z.enum(['Medicine', 'Water', 'Meal']).optional(),
      time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      frequency: z.enum(['Daily', 'Weekdays', 'As needed']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid reminder update' });

  if (parsed.data.done !== undefined) {
    const doneInt = parsed.data.done ? 1 : 0;
    const doneAt = parsed.data.done ? new Date().toISOString() : null;
    run(
      'UPDATE reminders SET done=?, done_at=?, snoozed_until=CASE WHEN ?=1 THEN NULL ELSE snoozed_until END WHERE id=?',
      doneInt,
      doneAt,
      doneInt,
      id
    );
  }
  if (parsed.data.snooze) {
    const snoozedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    run('UPDATE reminders SET snoozed_until=? WHERE id=?', snoozedUntil, id);
  }
  if (
    parsed.data.label !== undefined ||
    parsed.data.kind !== undefined ||
    parsed.data.time !== undefined ||
    parsed.data.frequency !== undefined
  ) {
    run(
      'UPDATE reminders SET label=?, kind=?, time=?, frequency=? WHERE id=?',
      parsed.data.label ?? item.label,
      parsed.data.kind ?? item.kind,
      parsed.data.time ?? item.time,
      parsed.data.frequency ?? item.frequency ?? 'Daily',
      id
    );
  }
  syncTodayReminderDailyStatus(req.user!.id);
  res.json(one('SELECT * FROM reminders WHERE id=?', id));
});

app.delete('/api/patient/reminders/:id', (req, res) => {
  run('DELETE FROM reminders WHERE id=? AND user_id=?', Number(req.params.id), req.user!.id);
  syncTodayReminderDailyStatus(req.user!.id);
  res.json({ ok: true });
});

app.use('/api/patient/progress', createProgressRouter());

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

app.get('/api/patient/records/:id/download', async (req, res) => {
  const rec = one(
    'SELECT * FROM records WHERE id=? AND user_id=?',
    Number(req.params.id),
    req.user!.id
  );
  if (!rec) return res.status(404).json({ error: 'Record not found' });
  if (!rec.file_path || rec.file_path.includes('..') || path.isAbsolute(rec.file_path)) {
    return res.status(400).json({ error: 'Invalid record file path' });
  }
  try {
    const file = await downloadRecordObject(rec.file_path);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(String(rec.name || 'record'))}`
    );
    res.send(Buffer.from(file.bytes));
  } catch (err: any) {
    if (err?.message?.includes('Path traversal')) {
      return res.status(400).json({ error: err.message });
    }
    res.status(404).json({ error: 'Record file not found' });
  }
});

app.delete('/api/patient/records/:id', async (req, res) => {
  const rec = one(
    'SELECT * FROM records WHERE id=? AND user_id=?',
    Number(req.params.id),
    req.user!.id
  );
  if (rec) {
    if (rec.file_path && !rec.file_path.includes('..') && !path.isAbsolute(rec.file_path)) {
      await deleteRecordObject(rec.file_path).catch(() => {});
    }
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

const profilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    age: z.coerce.number().int().min(1).max(120).optional(),
    conditions: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    settings: z.record(z.unknown()).optional(),
  })
  .strict();

app.patch('/api/patient/profile', (req, res) => {
  const parsed = profilePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid profile update' });
  }
  const user = one('SELECT * FROM users WHERE id=?', req.user!.id);
  const existingSettings = JSON.parse(user.settings || '{}');
  const nextSettings = { ...existingSettings };
  if (parsed.data.settings) {
    for (const [k, v] of Object.entries(parsed.data.settings)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      nextSettings[k] = v;
    }
  }
  run(
    'UPDATE users SET name=?,age=?,conditions=?,settings=? WHERE id=?',
    parsed.data.name ?? user.name,
    parsed.data.age ?? user.age,
    JSON.stringify(parsed.data.conditions ?? JSON.parse(user.conditions || '[]')),
    JSON.stringify(nextSettings),
    user.id
  );
  res.json({ user: safeUser(one('SELECT * FROM users WHERE id=?', user.id)) });
});

app.get('/api/patient/contacts', (req, res) => {
  ensurePatientStarterData(req.user!.id);
  res.json({ contacts: rows('SELECT * FROM contacts WHERE user_id=?', req.user!.id) });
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
  const name = String(req.body?.name || 'Health Tracker').trim().slice(0, 80) || 'Health Tracker';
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
    `INSERT INTO notifications(user_id,message)
     SELECT u.id, ?
     FROM users u
     JOIN doctor_patient_assignments dpa ON dpa.doctor_id = u.id
     WHERE dpa.patient_id = ? AND u.role = 'DOCTOR' AND u.active = 1`,
    'SOS alert dispatched by ' + req.user!.name,
    req.user!.id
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
  const q = String(req.query.q || '').trim().toLowerCase();
  const filterParam = String(req.query.filter || 'all');
  const filter = ['all', 'lower_calorie', 'high_protein', 'low_sodium'].includes(filterParam)
    ? (filterParam as 'all' | DishTagKey)
    : 'all';
  const dishImages = getDishImageMap();
  const list = getVerifiedDietFoods()
    .filter((f) => !q || f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q))
    .map((f) => ({
      ...f,
      tags: deriveDishTags(f, 1),
      imageUrl: dishImages.get(f.id) || null,
      imageAlt: `${f.name} (${f.servingSize})`,
    }))
    .filter((f) => filter === 'all' || f.tags.some((t) => t.key === filter));

  res.json({
    foods: list,
    tagConfig: DISH_TAG_THRESHOLDS,
    disclaimer: DISCLAIMER,
  });
});

app.get('/api/shared/dish-images/:filename', (req, res) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!/^[a-z0-9_-]+\.(webp|png|jpe?g)$/i.test(filename)) {
    return res.status(400).json({ error: 'Invalid image filename' });
  }
  const fullPath = path.join(config.dishImagesPath, filename);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Dish image not found' });
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(fullPath);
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
  let userSyncRunning = false;
  let lastUserSyncWarningAt = 0;
  const syncSupabaseUsers = async (source: 'startup' | 'refresh') => {
    if (userSyncRunning) return;
    userSyncRunning = true;
    try {
      await syncUsersFromSupabase();
      lastUserSyncWarningAt = 0;
    } catch (err) {
      if (Date.now() - lastUserSyncWarningAt >= 60000) {
        console.warn(`[supabaseUserSync] ${source} sync failed:`, (err as Error).message);
        lastUserSyncWarningAt = Date.now();
      }
    } finally {
      userSyncRunning = false;
    }
  };
  void syncSupabaseUsers('startup');
  const configuredSyncInterval = Number(process.env.SUPABASE_USER_SYNC_INTERVAL_MS);
  const syncIntervalMs = Number.isInteger(configuredSyncInterval) && configuredSyncInterval >= 2000
    ? Math.min(configuredSyncInterval, 60000)
    : 5000;
  const syncTimer = setInterval(() => void syncSupabaseUsers('refresh'), syncIntervalMs);
  syncTimer.unref();
  app.listen(config.port, config.host, () =>
    console.log(`Nutronics API listening on http://${config.host}:${config.port}`)
  );
}
// TODO(email): integrate transactional email provider
// TODO(sms): integrate Twilio / native SMS gateway
