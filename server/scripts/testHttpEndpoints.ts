/// <reference path="../src/types.d.ts" />
import assert from 'node:assert/strict';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';

async function runHttpTests() {
  console.log('--- Comprehensive HTTP Auth & Security Test Suite ---');

  const tempDbPath = path.join(os.tmpdir(), `nutronics_test_${Date.now()}.sqlite`);
  console.log(`[TEST DB] Initializing temporary database: ${tempDbPath}`);
  process.env.DATABASE_PATH = tempDbPath;
  assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");
  console.log(`[TEST DB] Running test suite against isolated scratch database: ${process.env.DATABASE_PATH}`);
  process.env.NODE_ENV = 'development';

  const { config } = await import('../src/config.js');
  const { db } = await import('../src/db/schema.js');
  const { authRouter } = await import('../src/routes/auth.js');
  const { auth } = await import('../src/middleware/auth.js');
  const { isAllowedOrigin } = await import('../src/corsConfig.js');
  const { attachRoutes } = await import('../src/routes.js');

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
  app.use(express.json());
  app.use('/api/auth', authRouter);
  attachRoutes(app);

  // Test protected endpoint to verify auth middleware
  app.get('/api/test-protected', auth, (req, res) => {
    res.json({ ok: true, user: req.user });
  });

  const port = 4006;
  const server = app.listen(port);
  const base = `http://localhost:${port}/api/auth`;

  try {
    const testEmail = `patient-${Date.now()}@example.com`;
    const testPassword = 'Password123!';

    // TEST 1: Register
    console.log('\n[TEST 1] Register new user');
    const regRes = await fetch(`${base}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Patient',
        email: testEmail,
        password: testPassword,
        age: 40,
        conditions: ['HYPERTENSION'],
      }),
    });
    if (regRes.status !== 201) throw new Error(`Register failed: ${await regRes.text()}`);
    const regData = await regRes.json();
    console.log('✓ Successfully registered PATIENT user');

    // TEST 2: Exact Set-Cookie Header Verification
    console.log('\n[TEST 2] Exact Set-Cookie header check');
    const setCookie = regRes.headers.get('set-cookie');
    if (!setCookie) throw new Error('Missing Set-Cookie header');
    console.log('   Received Set-Cookie (under NODE_ENV=development):', setCookie);
    if (!setCookie.includes('HttpOnly') && !setCookie.includes('httponly')) {
      throw new Error('Set-Cookie must contain HttpOnly');
    }
    if (!setCookie.includes('SameSite=Lax') && !setCookie.includes('samesite=lax')) {
      throw new Error('Set-Cookie must contain SameSite=Lax');
    }
    if (!setCookie.includes('Path=/api/auth')) {
      throw new Error('Set-Cookie must contain Path=/api/auth');
    }
    // In development mode, Secure flag must NOT be set on HTTP
    if (setCookie.includes('Secure') || setCookie.includes('secure')) {
      throw new Error('Under NODE_ENV=development, Set-Cookie must NOT contain Secure');
    }
    console.log('✓ Set-Cookie has HttpOnly, SameSite=Lax, Path=/api/auth, and NO Secure under NODE_ENV=development');

    // Verify NODE_ENV unset -> Set-Cookie MUST contain Secure (strict fail-closed default)
    const prevEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    try {
      const unsetRegRes = await fetch(`${base}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `patient-cookie-unset-${Date.now()}@example.com`,
          password: 'Password123!',
          name: 'Cookie Unset Test Patient',
          role: 'PATIENT',
        }),
      });
      if (unsetRegRes.status !== 201) throw new Error('Unset NODE_ENV register failed');
      const unsetCookie = unsetRegRes.headers.get('set-cookie') || '';
      console.log('   Received Set-Cookie (under NODE_ENV unset):', unsetCookie);
      if (!unsetCookie.includes('Secure') && !unsetCookie.includes('secure')) {
        throw new Error('When NODE_ENV is unset, Set-Cookie MUST contain Secure');
      }
      console.log('✓ When NODE_ENV is unset, Set-Cookie contains Secure');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }

    const initialRefreshToken = setCookie.match(/nutronics_refresh=([^;]+)/)![1];

    // TEST 3: Token Version Claim Check (v: 2)
    console.log('\n[TEST 3] Token Version Check (old-style token rejected, new accepted)');
    const oldStyleToken = jwt.sign({ id: regData.user.id }, config.jwtSecret, { expiresIn: '7d' });
    const oldRes = await fetch(`http://localhost:${port}/api/test-protected`, {
      headers: { Authorization: `Bearer ${oldStyleToken}` },
    });
    if (oldRes.status !== 401) {
      throw new Error(`Expected 401 for old token without v: 2 claim, got ${oldRes.status}`);
    }
    console.log('✓ Old-style token without v: 2 claim rejected with 401');

    const newRes = await fetch(`http://localhost:${port}/api/test-protected`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    if (newRes.status !== 200) {
      throw new Error(`Expected 200 for new token with v: 2 claim, got ${newRes.status}`);
    }
    console.log('✓ New token with v: 2 claim accepted with 200');

    // TEST 4: Token Rotation & Grace Window
    console.log('\n[TEST 4] Token rotation and server-side grace window');
    const rotRes1 = await fetch(`${base}/refresh`, {
      method: 'POST',
      headers: { Cookie: `nutronics_refresh=${initialRefreshToken}` },
    });
    if (rotRes1.status !== 200) throw new Error('Rotation 1 failed');
    const rotatedCookie = rotRes1.headers.get('set-cookie')!.match(/nutronics_refresh=([^;]+)/)![1];

    // Present initialRefreshToken again immediately (within 10s grace window)
    const graceRes = await fetch(`${base}/refresh`, {
      method: 'POST',
      headers: { Cookie: `nutronics_refresh=${initialRefreshToken}` },
    });
    if (graceRes.status !== 200) {
      throw new Error(`Expected 200 within grace window, got ${graceRes.status}`);
    }
    console.log('✓ Just-rotated token accepted within 10s grace window without revoking user session');

    // TEST 5: Refresh Token Reuse Detection (outside grace window)
    console.log('\n[TEST 5] Token reuse outside grace window revokes ALL user tokens');
    // Set revoked_at to 20 seconds ago to simulate request arriving after grace window
    const pastTime = new Date(Date.now() - 20000).toISOString();
    const initHash = createHash('sha256').update(initialRefreshToken).digest('hex');
    db.prepare('UPDATE refresh_tokens SET revoked_at=? WHERE token_hash=?').run(pastTime, initHash);

    const attackRes = await fetch(`${base}/refresh`, {
      method: 'POST',
      headers: { Cookie: `nutronics_refresh=${initialRefreshToken}` },
    });
    if (attackRes.status !== 401) throw new Error('Expected 401 for token reuse outside grace window');

    // Verify active token was revoked
    const activeCheck = await fetch(`${base}/refresh`, {
      method: 'POST',
      headers: { Cookie: `nutronics_refresh=${rotatedCookie}` },
    });
    if (activeCheck.status !== 401) throw new Error('Expected active token to be revoked following reuse attack');
    console.log('✓ Token reuse outside grace window revoked ALL user refresh tokens');

    // TEST 6: Single-Flight Refresh with 5 Parallel Requests
    console.log('\n[TEST 6] Single-flight refresh: 5 parallel requests with expired access token');
    const freshLogin = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, password: testPassword }),
    });
    const freshLoginCookie = freshLogin.headers.get('set-cookie')!.match(/nutronics_refresh=([^;]+)/)![1];

    const expiredToken = jwt.sign(
      { id: regData.user.id, v: 2 },
      config.jwtSecret,
      { expiresIn: '-5m' }
    );

    // Single-flight client simulation with shared in-flight refreshPromise & token store
    let clientInFlightRefresh: Promise<string> | null = null;
    let refreshCallCount = 0;
    let clientStoredToken = expiredToken;

    async function getClientRefreshedToken(): Promise<string> {
      if (!clientInFlightRefresh) {
        clientInFlightRefresh = (async () => {
          refreshCallCount++;
          const refRes = await fetch(`${base}/refresh`, {
            method: 'POST',
            headers: { Cookie: `nutronics_refresh=${freshLoginCookie}` },
          });
          const data = await refRes.json();
          clientStoredToken = data.token;
          return data.token;
        })().finally(() => {
          clientInFlightRefresh = null;
        });
      }
      return clientInFlightRefresh;
    }

    async function clientApiRequest(endpoint: string, initialToken: string): Promise<any> {
      const res = await fetch(`http://localhost:${port}${endpoint}`, {
        headers: { Authorization: `Bearer ${initialToken}` },
      });

      if (res.status === 401) {
        const newToken = clientStoredToken !== initialToken
          ? clientStoredToken
          : await getClientRefreshedToken();

        const retryRes = await fetch(`http://localhost:${port}${endpoint}`, {
          headers: { Authorization: `Bearer ${newToken}` },
        });
        return retryRes.json();
      }
      return res.json();
    }

    // Fire 5 requests in parallel with the expired token
    const parallelResults = await Promise.all([
      clientApiRequest('/api/test-protected', expiredToken),
      clientApiRequest('/api/test-protected', expiredToken),
      clientApiRequest('/api/test-protected', expiredToken),
      clientApiRequest('/api/test-protected', expiredToken),
      clientApiRequest('/api/test-protected', expiredToken),
    ]);

    for (const r of parallelResults) {
      if (!r.ok || r.user.id !== regData.user.id) {
        throw new Error('Parallel request failed to stay signed in');
      }
    }
    if (refreshCallCount !== 1) {
      throw new Error(`Expected exactly 1 refresh call for 5 parallel requests, got ${refreshCallCount}`);
    }
    console.log(`✓ 5 parallel requests shared exactly 1 refresh call; all 5 stayed signed in`);

    // TEST 7: Google-only Account Password Login
    console.log('\n[TEST 7] Password login for Google-only account (no valid local password)');
    const googleUserEmail = `googleonly-${Date.now()}@example.com`;
    const googleUserId = `user-google-${Date.now()}`;
    db.prepare(`
      INSERT INTO users(id, email, password, name, role, auth_provider, google_id)
      VALUES(?,?,?,?,?,?,?)
    `).run(googleUserId, googleUserEmail, bcrypt.hashSync(randomBytes(16).toString('hex'), 10), 'Google Only', 'PATIENT', 'google', 'google-sub-123');

    const googlePassLogin = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: googleUserEmail, password: 'AnyPasswordAttempt123!' }),
    });
    if (googlePassLogin.status !== 401) {
      throw new Error(`Expected 401 for Google-only password login, got ${googlePassLogin.status}`);
    }
    const googlePassData = await googlePassLogin.json();
    if (googlePassData.error !== 'Email or password is incorrect') {
      throw new Error(`Expected generic error message, got: ${googlePassData.error}`);
    }
    console.log('✓ Google-only account password login safely returns generic 401 without crashing');

    // TEST 8: New Forgot-Password Request Invalidates Older Unused Tokens
    console.log('\n[TEST 8] New forgot-password request invalidates older unused reset tokens');
    // Request reset token 1
    await fetch(`${base}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail }),
    });
    const token1Row: any = db.prepare('SELECT * FROM password_reset_tokens WHERE user_id=? ORDER BY id DESC LIMIT 1').get(regData.user.id);

    // Request reset token 2
    await fetch(`${base}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail }),
    });
    const token1After: any = db.prepare('SELECT * FROM password_reset_tokens WHERE id=?').get(token1Row.id);
    if (token1After.used !== 1) {
      throw new Error('Previous unused reset token was NOT invalidated by the new request!');
    }
    console.log('✓ First reset token was marked used (invalidated) when second was requested');

    // TEST 9: Expired Reset Token Check
    console.log('\n[TEST 9] Expired reset token is rejected');
    const expiredRawToken = 'raw-expired-reset-token-xyz';
    const expiredTokenHash = createHash('sha256').update(expiredRawToken).digest('hex');
    const pastExpires = new Date(Date.now() - 60000).toISOString(); // Expired 1 min ago
    db.prepare('INSERT INTO password_reset_tokens(user_id, token_hash, expires_at, used) VALUES(?,?,?,0)').run(regData.user.id, expiredTokenHash, pastExpires);

    const expiredResetRes = await fetch(`${base}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: expiredRawToken, password: 'NewSecurePassword123!' }),
    });
    if (expiredResetRes.status !== 400) {
      throw new Error(`Expected 400 for expired reset token, got ${expiredResetRes.status}`);
    }
    const expiredData = await expiredResetRes.json();
    if (!expiredData.error.includes('expired')) {
      throw new Error(`Expected expiration error message, got: ${expiredData.error}`);
    }
    console.log('✓ Expired reset token rejected with 400 ("Password reset link has expired")');

    // TEST 10: Reset Token Reuse
    console.log('\n[TEST 10] Reset token reuse is rejected (single-use only)');
    const validRawReset = 'raw-valid-reset-token-123';
    const validResetHash = createHash('sha256').update(validRawReset).digest('hex');
    const futureExpires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO password_reset_tokens(user_id, token_hash, expires_at, used) VALUES(?,?,?,0)').run(regData.user.id, validResetHash, futureExpires);

    // Use it once
    const firstUseRes = await fetch(`${base}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: validRawReset, password: 'BrandNewPassword123!' }),
    });
    if (firstUseRes.status !== 200) throw new Error('First reset attempt failed');
    console.log('   First reset succeeded');

    // Attempt to reuse it
    const reuseAttemptRes = await fetch(`${base}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: validRawReset, password: 'AnotherPassword456!' }),
    });
    if (reuseAttemptRes.status !== 400) {
      throw new Error(`Expected 400 for reset token reuse, got ${reuseAttemptRes.status}`);
    }
    console.log('✓ Reused reset token rejected with 400 ("Invalid or already used")');

    // TEST 11: Doctor-Patient Scoping and Registration Auto-Assignment Verification
    console.log('\n[TEST 11] Doctor-Patient scoping: new patient has NO auto-assignment');
    const doctorId = `doc-${Date.now()}`;
    const doctorEmail = `doctor-${Date.now()}@example.com`;
    db.prepare(`
      INSERT INTO users(id, email, password, name, role)
      VALUES(?,?,?,?,?)
    `).run(doctorId, doctorEmail, bcrypt.hashSync('DoctorSecurePass123!', 10), 'Dr. Test', 'DOCTOR');

    const doctorToken = jwt.sign({ id: doctorId, v: 2 }, config.jwtSecret, { expiresIn: '1h' });

    // Ensure AUTO_ASSIGN_DEMO_DOCTOR is off (default)
    delete process.env.AUTO_ASSIGN_DEMO_DOCTOR;

    const unassignedPatientEmail = `unassigned-${Date.now()}@example.com`;
    const regRes2 = await fetch(`${base}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Unassigned Patient',
        email: unassignedPatientEmail,
        password: 'Password123!',
        age: 35,
        conditions: ['DIABETES_TYPE_2'],
      }),
    });
    if (regRes2.status !== 201) throw new Error('Unassigned patient registration failed');
    const regData2 = await regRes2.json();
    const unassignedPatientId = regData2.user.id;

    // Verify DB: no assignment was created
    const assignmentCount: any = db.prepare(
      'SELECT COUNT(*) as count FROM doctor_patient_assignments WHERE patient_id = ?'
    ).get(unassignedPatientId);
    if (assignmentCount.count !== 0) {
      throw new Error(`Expected 0 assignments for newly registered patient, found ${assignmentCount.count}`);
    }

    // Check doctor dashboard: patient must be absent
    const docDashRes = await fetch(`http://localhost:${port}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${doctorToken}` },
    });
    if (docDashRes.status !== 200) {
      throw new Error(`Expected 200 for doctor dashboard, got ${docDashRes.status}`);
    }
    const docDashData = await docDashRes.json();
    const isPatientInDashboard = docDashData.patients.some((p: any) => p.id === unassignedPatientId);
    if (isPatientInDashboard) {
      throw new Error('Unassigned patient unexpectedly visible in doctor dashboard!');
    }
    console.log('✓ Unassigned patient is absent from doctor dashboard');

    // Check doctor patient detail route: must return 403 Forbidden
    const docDetailRes = await fetch(`http://localhost:${port}/api/doctor/patients/${unassignedPatientId}`, {
      headers: { Authorization: `Bearer ${doctorToken}` },
    });
    if (docDetailRes.status !== 403) {
      throw new Error(`Expected 403 Forbidden for unassigned patient detail, got ${docDetailRes.status}`);
    }
    const docDetailData = await docDetailRes.json();
    if (!docDetailData.error?.includes('not assigned')) {
      throw new Error(`Expected assignment error message, got: ${JSON.stringify(docDetailData)}`);
    }
    console.log('✓ Doctor request for unassigned patient details rejected with 403 Forbidden');

    // Verification Queue Scoping: Unassigned patient's pending chat & review_queue items must be absent from queue
    db.prepare(`
      INSERT INTO chat(user_id, question, answer, status)
      VALUES(?,?,?,'PENDING')
    `).run(unassignedPatientId, 'Is ginger safe for me?', 'Ginger is generally safe in culinary amounts.');
    const unassignedChatId = (db.prepare('SELECT last_insert_rowid() as id').get() as any).id;

    const { chatRepository } = await import('../src/db/repositories/chatRepository.js');
    const unassignedConvId = chatRepository.createConversation(unassignedPatientId);
    const unassignedQId = chatRepository.addMessage({
      conversationId: unassignedConvId,
      userId: unassignedPatientId,
      role: 'user',
      content: 'Is ginger safe for me?',
    });
    const unassignedMsgId = chatRepository.addMessage({
      conversationId: unassignedConvId,
      userId: unassignedPatientId,
      role: 'assistant',
      content: 'Ginger can be reviewed with your care team.',
      trustLabel: 'Needs review',
    });
    chatRepository.enqueueMessageReview({
      userId: unassignedPatientId,
      conversationId: unassignedConvId,
      messageId: unassignedMsgId,
      questionMessageId: unassignedQId,
      reviewReasons: ['SPECIAL_POPULATION_FLAGGED'],
    });

    const queueBeforeAssignRes = await fetch(`http://localhost:${port}/api/doctor/verification-queue`, {
      headers: { Authorization: `Bearer ${doctorToken}` },
    });
    if (queueBeforeAssignRes.status !== 200) {
      throw new Error(`Expected 200 for verification queue, got ${queueBeforeAssignRes.status}`);
    }
    const queueBeforeData = await queueBeforeAssignRes.json();
    const isChatInQueue = queueBeforeData.items.some((item: any) => item.id === unassignedChatId);
    if (isChatInQueue) {
      throw new Error("Unassigned patient's pending chat item unexpectedly appeared in doctor verification queue!");
    }
    console.log("✓ Unassigned patient's chat item is absent from doctor verification queue");

    // Check dashboard queue count is 0 for unassigned doctor
    const docDashBeforeRes = await fetch(`http://localhost:${port}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${doctorToken}` },
    });
    const docDashBeforeData = await docDashBeforeRes.json();
    if (docDashBeforeData.queue !== 0) {
      throw new Error(`Expected doctor dashboard queue count to be 0 for unassigned patient items, got ${docDashBeforeData.queue}`);
    }
    console.log('✓ Doctor dashboard queue count is scoped to assigned patients (0 items pending)');

    // Attempt direct review via PATCH: must return 403 Forbidden
    const patchBeforeAssignRes = await fetch(`http://localhost:${port}/api/doctor/verification-queue/${unassignedChatId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doctorToken}`,
      },
      body: JSON.stringify({ status: 'VERIFIED', doctorNote: 'Unauthorized review attempt' }),
    });
    if (patchBeforeAssignRes.status !== 403) {
      throw new Error(`Expected 403 on direct review of unassigned patient chat item, got ${patchBeforeAssignRes.status}`);
    }
    console.log('✓ Direct PATCH on unassigned patient chat item rejected with 403 Forbidden');

    // Explicitly assign patient to doctor
    db.prepare('INSERT INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?,?)').run(doctorId, unassignedPatientId);

    // Now item must appear in verification queue
    const queueAfterAssignRes = await fetch(`http://localhost:${port}/api/doctor/verification-queue`, {
      headers: { Authorization: `Bearer ${doctorToken}` },
    });
    const queueAfterData = await queueAfterAssignRes.json();
    const isChatInQueueAfter = queueAfterData.items.some((item: any) => item.id === unassignedChatId);
    if (!isChatInQueueAfter) {
      throw new Error('Assigned patient chat item missing from verification queue after assignment!');
    }
    console.log('✓ Assigned patient chat item appears in verification queue');

    // Dashboard queue count is now 1
    const docDashAfterRes = await fetch(`http://localhost:${port}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${doctorToken}` },
    });
    const docDashAfterData = await docDashAfterRes.json();
    if (docDashAfterData.queue !== 1) {
      throw new Error(`Expected doctor dashboard queue count 1 after assignment, got ${docDashAfterData.queue}`);
    }
    console.log('✓ Doctor dashboard queue count correctly increments to 1 for assigned patient items');

    // Doctor can now review item
    const patchAfterAssignRes = await fetch(`http://localhost:${port}/api/doctor/verification-queue/${unassignedChatId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doctorToken}`,
      },
      body: JSON.stringify({ status: 'VERIFIED', doctorNote: 'Verified for culinary portion' }),
    });
    if (patchAfterAssignRes.status !== 200) {
      throw new Error(`Expected 200 on reviewing assigned patient chat item, got ${patchAfterAssignRes.status}`);
    }
    console.log('✓ Assigned doctor successfully reviews item with 200 OK');

    // TEST 12: CORS Origin Allowlist Verification
    console.log('\n[TEST 12] CORS Origin verification: dev private LAN vs prod fail-closed');
    // 1. Allowed dev origin (loopback and private network IPs) ONLY when explicitly in development
    if (!isAllowedOrigin('http://localhost:5173', { nodeEnv: 'development' })) {
      throw new Error('Expected http://localhost:5173 to be allowed in development');
    }
    if (!isAllowedOrigin('http://127.0.0.1:5173', { nodeEnv: 'development' })) {
      throw new Error('Expected 127.0.0.1 to be allowed in development');
    }
    if (!isAllowedOrigin('http://192.168.1.50:5173', { nodeEnv: 'development' })) {
      throw new Error('Expected 192.168.x.x to be allowed in development');
    }
    if (!isAllowedOrigin('http://10.0.0.5:3000', { nodeEnv: 'development' })) {
      throw new Error('Expected 10.x.x.x to be allowed in development');
    }
    if (!isAllowedOrigin('http://172.20.0.1:5173', { nodeEnv: 'development' })) {
      throw new Error('Expected 172.16-31.x.x to be allowed in development');
    }
    console.log('✓ Explicit development mode allows localhost, 127.0.0.1, and private LAN IPs');

    // 2. Disallowed external origin in dev
    if (isAllowedOrigin('https://malicious-site.com', { nodeEnv: 'development' })) {
      throw new Error('Expected external origin to be rejected in development');
    }
    if (isAllowedOrigin('http://192.169.1.1:5173', { nodeEnv: 'development' })) {
      throw new Error('Expected non-private IP to be rejected in development');
    }
    console.log('✓ Development mode rejects external and non-private origins');

    // 3. Unset / undefined NODE_ENV fails closed (production-like default)
    if (isAllowedOrigin('http://localhost:5173', { nodeEnv: undefined, corsAllowedOrigins: '' })) {
      throw new Error('Unset NODE_ENV must fail closed for localhost when no allowlist');
    }
    if (isAllowedOrigin('https://nutronics.app', { nodeEnv: undefined, corsAllowedOrigins: '' })) {
      throw new Error('Unset NODE_ENV must fail closed when CORS_ALLOWED_ORIGINS is empty');
    }
    if (isAllowedOrigin('http://192.168.1.50:5173', { nodeEnv: undefined, corsAllowedOrigins: '' })) {
      throw new Error('Unset NODE_ENV must NOT allow LAN origins without explicit allowlist');
    }
    // With explicit allowlist in unset NODE_ENV:
    if (!isAllowedOrigin('https://nutronics.app', { nodeEnv: undefined, corsAllowedOrigins: 'https://nutronics.app' })) {
      throw new Error('Unset NODE_ENV with explicit allowlist should permit configured origin');
    }
    console.log('✓ Unset NODE_ENV behaves fail-closed by default (requires explicit CORS_ALLOWED_ORIGINS)');

    // 4. Production mode with unset / empty allowlist (fails closed)
    if (isAllowedOrigin('http://localhost:5173', { nodeEnv: 'production', corsAllowedOrigins: '' })) {
      throw new Error('Expected localhost to be rejected in production when allowlist is empty');
    }
    if (isAllowedOrigin('https://nutronics.app', { nodeEnv: 'production', corsAllowedOrigins: '' })) {
      throw new Error('Production mode must fail closed when CORS_ALLOWED_ORIGINS is empty');
    }
    if (isAllowedOrigin('https://nutronics.app', { nodeEnv: 'production', corsAllowedOrigins: undefined })) {
      throw new Error('Production mode must fail closed when CORS_ALLOWED_ORIGINS is undefined');
    }
    if (isAllowedOrigin('http://192.168.1.50:5173', { nodeEnv: 'production', corsAllowedOrigins: '' })) {
      throw new Error('Production mode must fail closed for LAN origins when allowlist is empty');
    }
    console.log('✓ Production mode fails closed when CORS_ALLOWED_ORIGINS is empty or unset');

    // 5. Production mode with explicit allowlist (match vs mismatch)
    const prodConfig = {
      nodeEnv: 'production',
      corsAllowedOrigins: 'https://nutronics.health, https://admin.nutronics.health',
    };
    if (!isAllowedOrigin('https://nutronics.health', prodConfig)) {
      throw new Error('Expected configured origin to be allowed in production');
    }
    if (!isAllowedOrigin('https://admin.nutronics.health', prodConfig)) {
      throw new Error('Expected secondary configured origin to be allowed in production');
    }
    if (isAllowedOrigin('https://evil.com', prodConfig)) {
      throw new Error('Expected unlisted origin to be rejected in production');
    }
    if (isAllowedOrigin('http://localhost:5173', prodConfig)) {
      throw new Error('Expected localhost to be rejected in production even with other allowlists');
    }
    console.log('✓ Production mode correctly allows only explicit CORS_ALLOWED_ORIGINS allowlist entries');

    // 5. Express HTTP request headers check
    const allowedCorsRes = await fetch(`http://localhost:${port}/api/test-protected`, {
      method: 'GET',
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: `Bearer ${regData.token}`,
      },
    });
    if (allowedCorsRes.headers.get('access-control-allow-origin') !== 'http://localhost:5173') {
      throw new Error(`Expected Access-Control-Allow-Origin header for allowed origin, got ${allowedCorsRes.headers.get('access-control-allow-origin')}`);
    }
    const disallowedCorsRes = await fetch(`http://localhost:${port}/api/test-protected`, {
      method: 'GET',
      headers: {
        Origin: 'https://attacker-site.com',
        Authorization: `Bearer ${regData.token}`,
      },
    });
    if (disallowedCorsRes.headers.get('access-control-allow-origin') !== null) {
      throw new Error('Access-Control-Allow-Origin header must NOT be present for rejected origin');
    }
    console.log('✓ Express HTTP server correctly sets and omits CORS headers based on origin validation');

    console.log('\n======================================================');
    console.log('✓ ALL 12 COMPREHENSIVE TESTS PASSED WITH 100% SUCCESS');
    console.log('======================================================\n');
  } finally {
    server.close();
    try {
      const { db } = await import('../src/db/schema.js');
      db.close();
    } catch {}
    try {
      fs.unlinkSync(tempDbPath);
      console.log(`[TEST DB] Cleaned up temporary database: ${tempDbPath}`);
    } catch {}
  }
}

runHttpTests().catch(err => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
