import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const BUCKET = 'patient-records';
const MAX_FILE_SIZE = 5 * 1024 * 1024;

function hasSupabaseStorage() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function storageConfig() {
  const baseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for record storage');
  }
  return { baseUrl: baseUrl.replace(/\/$/, ''), serviceRoleKey };
}

function objectUrl(key: string) {
  const { baseUrl } = storageConfig();
  return `${baseUrl}/storage/v1/object/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

function headers(contentType?: string) {
  const { serviceRoleKey } = storageConfig();
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    ...(contentType ? { 'Content-Type': contentType } : {}),
  };
}

async function responseError(response: Response) {
  const message = await response.text().catch(() => '');
  return new Error(`Supabase Storage request failed (${response.status}): ${message.slice(0, 300)}`);
}

function getLocalFilePath(key: string) {
  const safeName = key.replaceAll('/', '_');
  return path.join(config.uploadsPath, safeName);
}

export async function ensureRecordBucket() {
  if (!hasSupabaseStorage()) {
    fs.mkdirSync(config.uploadsPath, { recursive: true });
    return;
  }
  const { baseUrl } = storageConfig();
  const response = await fetch(`${baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...headers('application/json'), Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: BUCKET,
      name: BUCKET,
      public: false,
      file_size_limit: MAX_FILE_SIZE,
      allowed_mime_types: ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'],
    }),
  });
  if (response.ok || response.status === 409) return;
  const exists = await fetch(`${baseUrl}/storage/v1/bucket/${BUCKET}`, { headers: headers() });
  if (exists.ok) return;
  throw await responseError(response);
}

export async function uploadRecordObject(key: string, bytes: Uint8Array, contentType: string) {
  if (bytes.byteLength > MAX_FILE_SIZE) throw new Error('Record file exceeds the 5 MB limit');
  if (!hasSupabaseStorage()) {
    fs.mkdirSync(config.uploadsPath, { recursive: true });
    fs.writeFileSync(getLocalFilePath(key), Buffer.from(bytes));
    return;
  }
  const response = await fetch(objectUrl(key), {
    method: 'POST',
    headers: { ...headers(contentType), 'x-upsert': 'true' },
    body: Buffer.from(bytes),
  });
  if (!response.ok) throw await responseError(response);
}

function readLocalRecordObject(key: string) {
  const localPath = getLocalFilePath(key);
  const directPath = path.join(config.uploadsPath, key);
  const targetPath = fs.existsSync(localPath) ? localPath : fs.existsSync(directPath) ? directPath : null;
  if (!targetPath) {
    return null;
  }
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(config.uploadsPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep) && resolvedTarget !== resolvedBase) {
    throw new Error(`Path traversal detected: ${key}`);
  }
  const ext = path.extname(targetPath).toLowerCase();
  const mimeByExt: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.txt': 'text/plain',
  };
  return {
    bytes: new Uint8Array(fs.readFileSync(targetPath)),
    contentType: mimeByExt[ext] || 'application/octet-stream',
  };
}

export async function downloadRecordObject(key: string) {
  if (key.includes('..') || path.isAbsolute(key)) {
    throw new Error(`Path traversal detected: ${key}`);
  }
  if (!hasSupabaseStorage()) {
    const localFile = readLocalRecordObject(key);
    if (!localFile) {
      throw new Error(`File not found: ${key}`);
    }
    return localFile;
  }
  const response = await fetch(`${objectUrl(key).replace('/object/', '/object/authenticated/')}`, {
    headers: headers(),
  });
  if (!response.ok) {
    const localFallback = readLocalRecordObject(key);
    if (localFallback) {
      return localFallback;
    }
    throw await responseError(response);
  }
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

export async function deleteRecordObject(key: string) {
  if (!hasSupabaseStorage()) {
    const localPath = getLocalFilePath(key);
    const directPath = path.join(config.uploadsPath, key);
    if (fs.existsSync(localPath)) fs.rmSync(localPath, { force: true });
    if (fs.existsSync(directPath)) fs.rmSync(directPath, { force: true });
    return;
  }
  const response = await fetch(objectUrl(key), { method: 'DELETE', headers: headers() });
  if (!response.ok && response.status !== 404) throw await responseError(response);
}
