import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { StorageClient } from '@supabase/storage-js';
import type { Config } from '../config';

export interface SignedUpload {
  url: string;
  headers: Record<string, string>;
}

/** File storage for attachments. Supabase Storage in production; local disk in dev and tests. */
export interface Storage {
  readonly kind: 'supabase' | 'local';
  createUploadUrl(path: string, mimeType: string): Promise<SignedUpload>;
  createDownloadUrl(path: string, expiresInSeconds: number): Promise<string>;
}

export function createStorage(config: Config): Storage {
  if (config.SUPABASE_URL && config.SUPABASE_SERVICE_KEY) {
    return new SupabaseStorage(config.SUPABASE_URL, config.SUPABASE_SERVICE_KEY, config.STORAGE_BUCKET);
  }
  return new LocalStorage(config.SERVER_PUBLIC_URL, config.JWT_SECRET, resolve(process.cwd(), 'uploads'));
}

/**
 * Supabase accepts two kinds of server keys: the legacy `service_role` key (a JWT, sent as both
 * `apikey` and `Authorization: Bearer`) and the newer `sb_secret_…` key, which is not a JWT and is
 * rejected in the Authorization header, so it goes in `apikey` only.
 */
export function storageHeaders(serviceKey: string): Record<string, string> {
  const isJwt = serviceKey.split('.').length === 3;
  return isJwt ? { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } : { apikey: serviceKey };
}

class SupabaseStorage implements Storage {
  readonly kind = 'supabase' as const;
  private readonly client: StorageClient;
  constructor(
    url: string,
    serviceKey: string,
    private readonly bucket: string,
  ) {
    this.client = new StorageClient(`${url}/storage/v1`, storageHeaders(serviceKey));
  }
  async createUploadUrl(path: string, mimeType: string): Promise<SignedUpload> {
    const { data, error } = await this.client.from(this.bucket).createSignedUploadUrl(path);
    if (error) throw new Error(`Storage error: ${error.message}`);
    return { url: data.signedUrl, headers: { 'content-type': mimeType, 'x-upsert': 'false' } };
  }
  async createDownloadUrl(path: string, expiresInSeconds: number): Promise<string> {
    const { data, error } = await this.client.from(this.bucket).createSignedUrl(path, expiresInSeconds);
    if (error) throw new Error(`Storage error: ${error.message}`);
    return data.signedUrl;
  }
}

/**
 * Local-disk storage with HMAC-signed URLs, so dev and tests behave like the real signed-URL flow.
 * The matching routes live in routes/localStorage.ts.
 */
export class LocalStorage implements Storage {
  readonly kind = 'local' as const;
  constructor(
    private readonly publicUrl: string,
    private readonly secret: string,
    readonly root: string,
  ) {}

  sign(op: 'put' | 'get', path: string, exp: number): string {
    return createHmac('sha256', this.secret).update(`${op}:${path}:${exp}`).digest('base64url');
  }

  verify(op: 'put' | 'get', path: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Date.now()) return false;
    const expected = Buffer.from(this.sign(op, path, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private url(op: 'put' | 'get', path: string, expiresInSeconds: number): string {
    const exp = Date.now() + expiresInSeconds * 1000;
    const qs = new URLSearchParams({ exp: String(exp), sig: this.sign(op, path, exp) });
    return `${this.publicUrl}/api/local-storage/${op}/${encodeURIComponent(path)}?${qs}`;
  }

  async createUploadUrl(path: string, mimeType: string): Promise<SignedUpload> {
    return { url: this.url('put', path, 10 * 60), headers: { 'content-type': mimeType } };
  }

  async createDownloadUrl(path: string, expiresInSeconds: number): Promise<string> {
    return this.url('get', path, expiresInSeconds);
  }

  private filePath(path: string): string {
    const full = resolve(this.root, path);
    if (!full.startsWith(this.root + sep)) throw new Error('Invalid storage path');
    return full;
  }

  async write(path: string, data: Buffer): Promise<void> {
    const full = this.filePath(path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, data);
  }

  async read(path: string): Promise<Buffer> {
    return readFile(this.filePath(path));
  }
}
