import { hash, verify } from '@node-rs/argon2';

// argon2id with the library defaults (memory-hard; OWASP-recommended parameters).
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}
