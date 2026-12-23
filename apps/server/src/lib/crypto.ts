import { createHash, randomBytes } from 'node:crypto';

/** A random URL-safe token (32 bytes by default). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
