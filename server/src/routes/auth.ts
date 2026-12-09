import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID, randomBytes, randomInt, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { isDevelopment } from '../envConfig.js';
import { db } from '../db/schema.js';
import { ensurePatientStarterData } from '../services/starterDataService.js';
import { auth } from '../middleware/auth.js';
import { getUnverifiedFirebaseClaims, verifyFirebaseIdToken } from '../services/firebaseToken.js';
import {
  syncGoogleIdToSupabase,
  syncUserFromSupabaseByEmail,
  upsertUserToSupabase,
} from '../services/supabaseUserSync.js';

export const authRouter = Router();

const REFRESH_COOKIE_NAME = 'nutronics_refresh';
const googleClient = new OAuth2Client(config.googleClientId);

const rows = (sql: string, ...args: any[]) => db.prepare(sql).all(...args);
const one = (sql: string, ...args: any[]) => db.prepare(sql).get(...args) as any;
const run = (sql: string, ...args: any[]) => db.prepare(sql).run(...args);

async function findUserByEmailWithSync(emailLower: string) {
  // A confirmed absence from Supabase revokes cached access immediately.
  // During a Supabase outage, retain the cached account as a temporary fallback.
  const lookup = await syncUserFromSupabaseByEmail(emailLower);
  if (lookup === 'missing') return null;
  return one('SELECT * FROM users WHERE email=?', emailLower);
}

export function safeUser(u: any) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    age: u.age,
    conditions: JSON.parse(u.conditions || '[]'),
    allergies: JSON.parse(u.allergies || '[]'),
    settings: JSON.parse(u.settings || '{}'),
    phone: u.phone || null,
    avatarUrl: u.avatar_url || null,
    profileData: JSON.parse(u.profile_data || '{}'),
    google_id: u.google_id || null,
    auth_provider: u.auth_provider || 'local',
  };
}

function parseCookies(header?: string): Record<string, string> {
  const list: Record<string, string> = {};
  if (!header) return list;
  for (const item of header.split(';')) {
    const [key, ...v] = item.trim().split('=');
    if (key) list[key] = decodeURIComponent(v.join('='));
  }
  return list;
}

function setRefreshTokenCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: config.nodeEnv === 'production' ? 'none' : 'lax',
    secure: !isDevelopment(),
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

function clearRefreshTokenCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: config.nodeEnv === 'production' ? 'none' : 'lax',
    secure: !isDevelopment(),
    path: '/api/auth',
  });
}

// Access tokens now carry version claim v: 2 to invalidate pre-change 7-day tokens
function createAccessToken(userId: string): string {
  return jwt.sign({ id: userId, v: 2 }, config.jwtSecret, { expiresIn: '15m' });
}

function issueRefreshToken(userId: string): string {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  run(
    'INSERT INTO refresh_tokens(user_id, token_hash, expires_at) VALUES(?,?,?)',
    userId,
    tokenHash,
    expiresAt
  );
  return rawToken;
}

async function sendResetEmail(email: string, resetUrl: string) {
  if (config.smtpHost && config.smtpUser) {
    try {
      const transporter = nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpPort === 465,
        auth: {
          user: config.smtpUser,
          pass: config.smtpPass,
        },
      });

      await transporter.sendMail({
        from: config.smtpFrom,
        to: email,
        subject: 'Password Reset Request - Nutronics',
        text: `Hello,\n\nYou requested a password reset for your Nutronics account.\nClick the link below to set a new password:\n\n${resetUrl}\n\nThis link will expire in 30 minutes.\nIf you did not request this, you can safely ignore this email.\n`,
        html: `
          <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; color: #193b37;">
            <h2 style="color: #167d73;">Password Reset Request</h2>
            <p>You requested a password reset for your Nutronics health companion account.</p>
            <p><a href="${resetUrl}" style="display: inline-block; background: #167d73; color: white; padding: 10px 20px; text-decoration: none; border-radius: 8px; font-weight: bold;">Reset My Password</a></p>
            <p style="font-size: 12px; color: #758985;">This link will expire in 30 minutes. If you did not request this, you can safely ignore this email.</p>
          </div>
        `,
      });
    } catch (err) {
      console.error('Failed to send reset email via SMTP:', (err as Error).message);
    }
  } else if (config.nodeEnv !== 'production') {
    console.log(`[DEV] Password reset link for ${email}: ${resetUrl}`);
  }
}

async function sendLoginOtpEmail(email: string, code: string) {
  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
    throw new Error('Email OTP is not configured');
  }
  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: { user: config.smtpUser, pass: config.smtpPass },
  });
  await transporter.sendMail({
    from: config.smtpFrom,
    to: email,
    subject: 'Your Nutronics sign-in code',
    text: `Your Nutronics sign-in code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email.`,
    html: `<div style="font-family:sans-serif;max-width:500px;margin:0 auto;padding:20px;color:#193b37"><h2 style="color:#167d73">Your sign-in code</h2><p>Enter this code to sign in to Nutronics:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p></div>`,
  });
}

// Rate limiters
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again after 15 minutes.' },
});

const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many code requests. Try again in 15 minutes.' },
});

const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' },
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please try again later.' },
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please try again later.' },
});

const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset attempts. Please try again later.' },
});

const staffRoleSchema = z.enum(['DOCTOR', 'ADMIN']);
const DEMO_EMAILS = [
  'aarav.demo@nutronics.org',
  'meera.demo@nutronics.org',
  'kabir.demo@nutronics.org',
  'priya.doctor@nutronics.org',
  'vikram.admin@nutronics.org',
];

const isProductionDemoEmail = (email: string) =>
  config.nodeEnv === 'production' && DEMO_EMAILS.includes(email);

function codeHash(userId: string, code: string) {
  return createHmac('sha256', config.jwtSecret).update(`${userId}:${code}`).digest('hex');
}

// POST /api/auth/login
authRouter.post('/login', loginLimiter, async (req: Request, res: Response) => {
  const parsed = z
    .object({
      email: z.string().trim().email('Enter a valid email address'),
      password: z.string().min(1, 'Password is required'),
      portalRole: staffRoleSchema.optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a valid email and password' });
  }

  const emailLower = parsed.data.email.toLowerCase();

  // Reject demo accounts in production
  if (isProductionDemoEmail(emailLower)) {
    return res.status(403).json({ error: 'Demo accounts are disabled in production' });
  }

  const user = await findUserByEmailWithSync(emailLower);

  let passwordValid = false;
  try {
    passwordValid =
      !!user && !!user.password && bcrypt.compareSync(parsed.data.password, user.password);
  } catch {
    passwordValid = false;
  }

  if (!user || !user.active || !passwordValid) {
    return res.status(401).json({ error: 'Email or password is incorrect' });
  }

  // Enforce portal role only after credential verification to prevent email enumeration
  if (parsed.data.portalRole && user.role !== parsed.data.portalRole) {
    return res.status(403).json({ error: 'This account does not have access to that portal.' });
  }

  const accessToken = createAccessToken(user.id);
  const refreshToken = issueRefreshToken(user.id);
  setRefreshTokenCookie(res, refreshToken);

  res.json({
    token: accessToken,
    user: safeUser(user),
  });
});

// POST /api/auth/otp/request
authRouter.post('/otp/request', otpRequestLimiter, async (req: Request, res: Response) => {
  const parsed = z.object({
    email: z.string().trim().email(),
    portalRole: staffRoleSchema,
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address.' });

  const email = parsed.data.email.toLowerCase();
  const genericResponse = { message: 'If an eligible account exists, a sign-in code has been sent.' };
  if (isProductionDemoEmail(email)) return res.json(genericResponse);
  const user = await findUserByEmailWithSync(email);
  if (!user || !user.active || user.role !== parsed.data.portalRole) return res.json(genericResponse);

  const code = String(randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  run('UPDATE email_login_otps SET used=1 WHERE user_id=? AND used=0', user.id);
  run(
    'INSERT INTO email_login_otps(user_id,code_hash,expires_at) VALUES(?,?,?)',
    user.id,
    codeHash(user.id, code),
    expiresAt,
  );
  if (config.smtpHost && config.smtpUser && config.smtpPass) {
    try {
      await sendLoginOtpEmail(user.email, code);
    } catch (error) {
      run('UPDATE email_login_otps SET used=1 WHERE user_id=? AND used=0', user.id);
      console.error('Failed to send staff login OTP:', (error as Error).message);
      return res.status(503).json({ error: 'Could not send a sign-in code. Try again later.' });
    }
  } else if (isDevelopment()) {
    console.log(`[DEV] Staff sign-in OTP for ${email}: ${code}`);
  }
  return res.json(genericResponse);
});

// POST /api/auth/otp/verify
authRouter.post('/otp/verify', otpVerifyLimiter, async (req: Request, res: Response) => {
  const parsed = z.object({
    email: z.string().trim().email(),
    code: z.string().regex(/^\d{6}$/),
    portalRole: staffRoleSchema,
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email and 6-digit code.' });

  const email = parsed.data.email.toLowerCase();
  const matched = await findUserByEmailWithSync(email);
  const user = matched && matched.active ? matched : null;
  if (!user || user.role !== parsed.data.portalRole || isProductionDemoEmail(email)) {
    return res.status(401).json({ error: 'The code is invalid or expired.' });
  }
  const otp = one(
    'SELECT * FROM email_login_otps WHERE user_id=? AND used=0 ORDER BY created_at DESC LIMIT 1',
    user.id,
  );
  if (!otp || new Date(otp.expires_at).getTime() <= Date.now() || otp.attempts >= 5) {
    if (otp && !otp.used) run('UPDATE email_login_otps SET used=1 WHERE id=?', otp.id);
    return res.status(401).json({ error: 'The code is invalid or expired.' });
  }
  const expected = Buffer.from(otp.code_hash, 'hex');
  const supplied = Buffer.from(codeHash(user.id, parsed.data.code), 'hex');
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    run('UPDATE email_login_otps SET attempts=attempts+1, used=CASE WHEN attempts+1>=5 THEN 1 ELSE used END WHERE id=? AND used=0', otp.id);
    return res.status(401).json({ error: 'The code is invalid or expired.' });
  }
  const consumed = run('UPDATE email_login_otps SET used=1 WHERE id=? AND used=0', otp.id);
  if (!consumed.changes) return res.status(401).json({ error: 'The code is invalid or expired.' });

  const accessToken = createAccessToken(user.id);
  const refreshToken = issueRefreshToken(user.id);
  setRefreshTokenCookie(res, refreshToken);
  res.json({ token: accessToken, user: safeUser(user) });
});

// POST /api/auth/register
authRouter.post('/register', registerLimiter, async (req: Request, res: Response) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
      email: z.string().trim().email('Enter a valid email address'),
      password: z.string().min(8, 'Password must be at least 8 characters').max(128, 'Password must be 128 characters or fewer'),
      age: z.coerce.number().int().min(18).max(120).optional().default(30),
      conditions: z.array(z.string()).optional().default([]),
      privacyConsent: z.boolean().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Please check your registration details' });
  }

  const emailLower = parsed.data.email.toLowerCase();

  const existing = await findUserByEmailWithSync(emailLower);
  if (existing) {
    return res.status(400).json({
      error: 'Unable to register with that email. If you already have an account, please sign in.',
    });
  }
  if (one('SELECT id FROM users WHERE email=?', emailLower)) {
    return res.status(400).json({
      error: 'Unable to register with that email. If you already have an account, please sign in.',
    });
  }

  const id = `user-${randomUUID()}`;
  const settings = parsed.data.privacyConsent
    ? JSON.stringify({ privacyConsentedAt: new Date().toISOString() })
    : '{}';
  const passwordHash = bcrypt.hashSync(parsed.data.password, 10);

  try {
    await upsertUserToSupabase({
      id,
      email: emailLower,
      password: passwordHash,
      name: parsed.data.name,
      role: 'PATIENT',
      age: parsed.data.age,
      conditions: JSON.stringify(parsed.data.conditions),
      settings,
      authProvider: 'local',
    });
  } catch {
    return res.status(503).json({ error: 'The account directory is unavailable. Please try again shortly.' });
  }

  try {
    run(
      'INSERT INTO users(id, email, password, name, role, age, conditions, settings, auth_provider) VALUES(?,?,?,?,?,?,?,?,?)',
      id,
      emailLower,
      passwordHash,
      parsed.data.name,
      'PATIENT',
      parsed.data.age,
      JSON.stringify(parsed.data.conditions),
      settings,
      'local'
    );

    const user = one('SELECT * FROM users WHERE id=?', id);
    ensurePatientStarterData(id);

    if (process.env.AUTO_ASSIGN_DEMO_DOCTOR === 'true') {
      const doc = one("SELECT id FROM users WHERE role='DOCTOR' LIMIT 1");
      if (doc) {
        run('INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?,?)', doc.id, id);
      }
    }

    const accessToken = createAccessToken(id);
    const refreshToken = issueRefreshToken(id);
    setRefreshTokenCookie(res, refreshToken);

    res.status(201).json({
      token: accessToken,
      user: safeUser(user),
    });
  } catch {
    res.status(400).json({
      error: 'Unable to complete registration. Please check your details and try again.',
    });
  }
});

// POST /api/auth/google
authRouter.post('/google', async (req: Request, res: Response) => {
  const parsed = z
    .object({
      credential: z.string().min(1, 'Google credential token is required'),
      portalRole: staffRoleSchema.optional(),
      privacyConsent: z.boolean().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Google credential token is required' });
  }

  const unverifiedFirebaseClaims = getUnverifiedFirebaseClaims(parsed.data.credential);
  let payload: any;
  let firebaseIdentity = false;
  if (
    config.firebaseProjectId &&
    unverifiedFirebaseClaims?.iss === `https://securetoken.google.com/${config.firebaseProjectId}`
  ) {
    try {
      payload = await verifyFirebaseIdToken(parsed.data.credential, config.firebaseProjectId);
      firebaseIdentity = true;
    } catch {
      return res.status(401).json({ error: 'Invalid Firebase authentication token' });
    }
  } else {
    if (!config.googleClientId) {
      return res.status(503).json({ error: 'Google sign-in is not configured on this server' });
    }
    let ticket;
    try {
      ticket = await googleClient.verifyIdToken({
        idToken: parsed.data.credential,
        audience: config.googleClientId,
      });
    } catch {
      return res.status(401).json({ error: 'Invalid Google authentication token' });
    }
    payload = ticket.getPayload();
  }

  if (!payload || !payload.email || payload.email_verified !== true) {
    return res.status(401).json({ error: 'Google account email is not verified' });
  }

  const emailLower = payload.email.toLowerCase();
  let user = await findUserByEmailWithSync(emailLower);

  if (parsed.data.portalRole) {
    if (!user || user.role !== parsed.data.portalRole || !payload.sub) {
      return res.status(403).json({
        error: 'Google sign-in is not authorized for this staff account.',
      });
    }
    if (user.google_id) {
      if (user.google_id !== payload.sub) {
        return res.status(403).json({
          error: 'Google sign-in is not authorized for this staff account.',
        });
      }
      if (!user.active) {
        return res.status(401).json({ error: 'Account unavailable or deactivated' });
      }
    } else {
      if (!user.active) {
        return res.status(401).json({ error: 'Account unavailable or deactivated' });
      }
      // A verified Google identity may claim an active staff record provisioned
      // in Supabase when its email exactly matches the allowlisted account.
      const duplicate = one(
        'SELECT id FROM users WHERE google_id=? AND id<>?',
        payload.sub,
        user.id
      );
      if (duplicate) {
        return res.status(403).json({
          error: 'Google sign-in is not authorized for this staff account.',
        });
      }
      run('UPDATE users SET google_id=? WHERE id=?', payload.sub, user.id);
      user = one('SELECT * FROM users WHERE id=?', user.id);
      void syncGoogleIdToSupabase(emailLower, payload.sub);
    }
  } else {
    if (user) {
      if (!user.active) {
        return res.status(401).json({ error: 'Account unavailable or deactivated' });
      }
      if (user.role === 'DOCTOR' || user.role === 'ADMIN') {
        return res.status(403).json({
          error:
            'Google sign-in is not permitted for clinical or administrative accounts from this page. Please use the staff portal.',
        });
      }
      if (!user.google_id && payload.sub) {
        const duplicate = one('SELECT id FROM users WHERE google_id=? AND id<>?', payload.sub, user.id);
        if (!duplicate) {
          const nextProvider =
            user.auth_provider === 'local'
              ? firebaseIdentity
                ? 'firebase'
                : 'google'
              : user.auth_provider;
          run(
            'UPDATE users SET google_id=?, auth_provider=? WHERE id=?',
            payload.sub,
            nextProvider,
            user.id
          );
          user = one('SELECT * FROM users WHERE id=?', user.id);
          void syncGoogleIdToSupabase(emailLower, payload.sub);
        }
      }
    } else {
      if (one('SELECT id FROM users WHERE email=?', emailLower)) {
        return res.status(403).json({
          error: 'This account was removed from the active user directory. Contact an administrator if you need access restored.',
        });
      }
      const id = `user-${randomUUID()}`;
      const dummyPasswordHash = bcrypt.hashSync(randomUUID(), 10);
      const name = payload.name || payload.email.split('@')[0];
      const settings = parsed.data.privacyConsent
        ? JSON.stringify({ privacyConsentedAt: new Date().toISOString() })
        : '{}';

      try {
        await upsertUserToSupabase({
          id,
          email: emailLower,
          password: dummyPasswordHash,
          name,
          role: 'PATIENT',
          age: null,
          conditions: '[]',
          settings,
          authProvider: firebaseIdentity ? 'firebase' : 'google',
          googleId: payload.sub || null,
        });
      } catch {
        return res.status(503).json({ error: 'The account directory is unavailable. Please try again shortly.' });
      }

      run(
        'INSERT INTO users(id, email, password, name, role, age, conditions, settings, google_id, auth_provider) VALUES(?,?,?,?,?,?,?,?,?,?)',
        id,
        emailLower,
        dummyPasswordHash,
        name,
        'PATIENT',
        null,
        '[]',
        settings,
        payload.sub,
        firebaseIdentity ? 'firebase' : 'google'
      );
      user = one('SELECT * FROM users WHERE id=?', id);
      ensurePatientStarterData(id);
    }
  }

  const accessToken = createAccessToken(user.id);
  const refreshToken = issueRefreshToken(user.id);
  setRefreshTokenCookie(res, refreshToken);

  res.json({
    token: accessToken,
    user: safeUser(user),
  });
});

// POST /api/auth/refresh
authRouter.post('/refresh', (req: Request, res: Response) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[REFRESH_COOKIE_NAME];

  if (!rawToken) {
    return res.status(401).json({ error: 'Refresh token missing' });
  }

  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const record = one('SELECT * FROM refresh_tokens WHERE token_hash=?', tokenHash);

  const GRACE_WINDOW_MS = 10 * 1000;

  if (!record || record.revoked) {
    if (record?.revoked) {
      const isWithinGrace =
        record.revoked_at &&
        Date.now() - new Date(record.revoked_at).getTime() < GRACE_WINDOW_MS;

      if (isWithinGrace) {
        const user = one('SELECT * FROM users WHERE id=? AND active=1', record.user_id);
        if (user) {
          const newAccessToken = createAccessToken(user.id);
          return res.json({ token: newAccessToken, user: safeUser(user) });
        }
      }

      run('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?', record.user_id);
    }

    clearRefreshTokenCookie(res);
    return res.status(401).json({ error: 'Refresh token expired or invalid' });
  }

  if (new Date(record.expires_at) < new Date()) {
    run('UPDATE refresh_tokens SET revoked=1 WHERE id=?', record.id);
    clearRefreshTokenCookie(res);
    return res.status(401).json({ error: 'Refresh token expired' });
  }

  const user = one('SELECT * FROM users WHERE id=? AND active=1', record.user_id);
  if (!user) {
    clearRefreshTokenCookie(res);
    return res.status(401).json({ error: 'Account unavailable or deactivated' });
  }

  const nowIso = new Date().toISOString();
  run('UPDATE refresh_tokens SET revoked=1, revoked_at=? WHERE id=?', nowIso, record.id);
  const newRefreshToken = issueRefreshToken(user.id);
  setRefreshTokenCookie(res, newRefreshToken);

  const newAccessToken = createAccessToken(user.id);
  res.json({
    token: newAccessToken,
    user: safeUser(user),
  });
});

// POST /api/auth/logout
authRouter.post('/logout', (req: Request, res: Response) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[REFRESH_COOKIE_NAME];

  if (rawToken) {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    run('UPDATE refresh_tokens SET revoked=1 WHERE token_hash=?', tokenHash);
  }

  clearRefreshTokenCookie(res);
  res.json({ ok: true });
});

// POST /api/auth/forgot-password
authRouter.post('/forgot-password', forgotPasswordLimiter, async (req: Request, res: Response) => {
  const parsed = z
    .object({
      email: z.string().trim().email('Enter a valid email address'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }

  const emailLower = parsed.data.email.toLowerCase();
  const genericResponse = {
    message: 'If an account exists with that email, password reset instructions have been sent.',
  };

  const matched = await findUserByEmailWithSync(emailLower);
  const user = matched && matched.active ? matched : null;
  if (!user) {
    return res.json(genericResponse);
  }

  run('UPDATE password_reset_tokens SET used=1 WHERE user_id=? AND used=0', user.id);

  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  run(
    'INSERT INTO password_reset_tokens(user_id, token_hash, expires_at) VALUES(?,?,?)',
    user.id,
    tokenHash,
    expiresAt
  );

  const resetUrl = `${config.clientOrigin}/auth/reset-password?token=${rawToken}`;
  await sendResetEmail(user.email, resetUrl);

  res.json(genericResponse);
});

// POST /api/auth/reset-password
authRouter.post('/reset-password', resetPasswordLimiter, (req: Request, res: Response) => {
  const parsed = z
    .object({
      token: z.string().min(1, 'Reset token is required'),
      password: z.string().min(8, 'Password must be at least 8 characters').max(128, 'Password must be 128 characters or fewer'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: 'Please enter a valid password of at least 8 characters and provide a reset token.',
    });
  }

  const tokenHash = createHash('sha256').update(parsed.data.token).digest('hex');
  const record = one('SELECT * FROM password_reset_tokens WHERE token_hash=?', tokenHash);

  if (!record || record.used === 1) {
    return res.status(400).json({
      error: 'Invalid or already used password reset link. Please request a new one.',
    });
  }

  if (new Date(record.expires_at) < new Date()) {
    return res.status(400).json({
      error: 'Password reset link has expired. Please request a new one.',
    });
  }

  run('UPDATE password_reset_tokens SET used=1 WHERE id=?', record.id);

  const newHash = bcrypt.hashSync(parsed.data.password, 10);
  run('UPDATE users SET password=? WHERE id=?', newHash, record.user_id);
  run('UPDATE refresh_tokens SET revoked=1 WHERE user_id=?', record.user_id);

  res.json({
    message: 'Password has been reset successfully. Please sign in with your new password.',
  });
});

// GET /api/auth/me
authRouter.get('/me', auth, (req: Request, res: Response) => {
  const user = one('SELECT * FROM users WHERE id=?', req.user!.id);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  res.json({ user: safeUser(user) });
});
