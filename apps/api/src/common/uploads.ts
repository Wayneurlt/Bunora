import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { del, put } from '@vercel/blob';
import { BusinessRuleError } from './http/errors';
import { env } from '../config/env';

const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('ascii') === '%PDF-' },
];

/**
 * Stores an uploaded file after verifying its real type from magic bytes
 * (the client-supplied MIME type and file name are never trusted).
 * With BLOB_READ_WRITE_TOKEN set (Vercel), files go to Vercel Blob and the
 * returned ref is the blob's https URL. Otherwise they live under
 * UPLOAD_DIR/<businessId>/ and the ref is the path relative to it.
 * Names are random either way.
 */
export async function storeUpload(
  businessId: string,
  file: { buffer: Buffer; size: number } | undefined,
  opts: { allowed: string[]; maxBytes: number; prefix: string },
) {
  if (!file?.buffer?.length) throw new BusinessRuleError('FILE_REQUIRED', 'Choose a file to upload.');
  if (file.size > opts.maxBytes) {
    throw new BusinessRuleError('FILE_TOO_LARGE', `The file must be smaller than ${Math.round(opts.maxBytes / 1024 / 1024)} MB.`);
  }
  const sig = SIGNATURES.find((s) => opts.allowed.includes(s.mime) && s.test(file.buffer));
  if (!sig) throw new BusinessRuleError('FILE_TYPE', `Unsupported file type. Allowed: ${opts.allowed.map((m) => m.split('/')[1].toUpperCase()).join(', ')}.`);

  const relative = path.posix.join(businessId, `${opts.prefix}-${randomBytes(12).toString('hex')}.${sig.ext}`);
  const token = env().BLOB_READ_WRITE_TOKEN;
  if (token) {
    const blob = await put(relative, file.buffer, { access: 'public', contentType: sig.mime, token, addRandomSuffix: false });
    return { ref: blob.url, mime: sig.mime, size: file.size };
  }
  if (process.env.VERCEL) {
    // Vercel functions have no lasting disk: refuse rather than lose the file.
    throw new BusinessRuleError('UPLOADS_NOT_CONFIGURED', 'File uploads are not set up on this server yet. Connect Vercel Blob storage to the API project.');
  }
  const absolute = resolveUpload(relative);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, file.buffer, { flag: 'wx' });
  return { ref: relative, mime: sig.mime, size: file.size };
}

/** True when a stored ref points at Vercel Blob rather than the local upload folder. */
export function isRemoteUpload(ref: string) {
  return ref.startsWith('https://');
}

/** Deletes a stored upload; failures are ignored (an orphaned file is harmless). */
export async function deleteUpload(ref: string) {
  if (isRemoteUpload(ref)) {
    const token = env().BLOB_READ_WRITE_TOKEN;
    if (token) await del(ref, { token }).catch(() => undefined);
    return;
  }
  await fs.unlink(resolveUpload(ref)).catch(() => undefined);
}

/** Resolves a stored relative path, refusing anything that escapes the upload root. */
export function resolveUpload(relative: string) {
  const root = path.resolve(env().UPLOAD_DIR);
  const full = path.resolve(root, relative);
  if (!full.startsWith(root + path.sep)) throw new BusinessRuleError('BAD_PATH', 'Invalid file path.');
  return full;
}

export function mimeFromPath(p: string) {
  const ext = p.split('.').pop();
  return SIGNATURES.find((s) => s.ext === ext)?.mime ?? 'application/octet-stream';
}
