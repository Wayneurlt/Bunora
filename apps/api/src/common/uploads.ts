import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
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
 * Files live under UPLOAD_DIR/<businessId>/ with random names.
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
  const absolute = resolveUpload(relative);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, file.buffer, { flag: 'wx' });
  return { relativePath: relative, mime: sig.mime, size: file.size };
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
