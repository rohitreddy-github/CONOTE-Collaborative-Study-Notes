import type { FastifyInstance } from 'fastify';
import { LIMITS, attachmentUploadSchema, attachmentUrlSchema, createAttachmentSchema } from '@conote/shared';
import type { AppContext } from '../context';
import { out, parse, requireAuth, userIdOf, type IdParams } from '../http';
import { HttpError, notFound } from '../lib/errors';
import { LocalStorage } from '../lib/storage';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const DOWNLOAD_SECONDS = 3600;

export function attachmentRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, access, storage } = ctx;
  const opts = { preHandler: requireAuth };

  /** Returns a signed upload URL. The browser uploads the file straight to storage. */
  api.post<{ Params: IdParams }>('/pages/:id/attachments', opts, async (req, reply) => {
    const userId = userIdOf(req);
    const { page } = await access.page(userId, req.params.id, 'editor');
    const input = parse(createAttachmentSchema, req.body);
    const att = await db.attachment.create({
      data: { pageId: page.id, storagePath: '', mimeType: input.mimeType, sizeBytes: input.sizeBytes, uploadedBy: userId },
    });
    const storagePath = `${page.groupId}/${page.id}/${att.id}.${EXT[input.mimeType]}`;
    await db.attachment.update({ where: { id: att.id }, data: { storagePath } });
    const upload = await storage.createUploadUrl(storagePath, input.mimeType);
    return reply.status(201).send(out(attachmentUploadSchema, { attachmentId: att.id, uploadUrl: upload.url, headers: upload.headers }));
  });

  api.get<{ Params: IdParams }>('/attachments/:id', opts, async (req) => {
    const att = await db.attachment.findUnique({ where: { id: req.params.id } });
    if (!att) throw notFound('Attachment');
    await access.page(userIdOf(req), att.pageId, 'viewer');
    const url = await storage.createDownloadUrl(att.storagePath, DOWNLOAD_SECONDS);
    return out(attachmentUrlSchema, { url, expiresAt: new Date(Date.now() + DOWNLOAD_SECONDS * 1000).toISOString() });
  });

  /* ---------- local-disk storage driver (dev and tests only) ---------- */
  if (!(storage instanceof LocalStorage)) return;
  const local = storage;

  api.addContentTypeParser(/^image\//, { parseAs: 'buffer', bodyLimit: LIMITS.uploadMaxBytes }, (_req, body, done) =>
    done(null, body),
  );

  type SignedQuery = { exp: string; sig: string };
  api.put<{ Params: { path: string }; Querystring: SignedQuery }>('/local-storage/put/:path', async (req, reply) => {
    const path = decodeURIComponent(req.params.path);
    if (!local.verify('put', path, Number(req.query.exp), req.query.sig ?? '')) {
      throw new HttpError('FORBIDDEN', 'Invalid or expired upload URL');
    }
    if (!Buffer.isBuffer(req.body)) throw new HttpError('VALIDATION_ERROR', 'Expected an image body');
    await local.write(path, req.body);
    return reply.status(200).send({ ok: true });
  });

  api.get<{ Params: { path: string }; Querystring: SignedQuery }>('/local-storage/get/:path', async (req, reply) => {
    const path = decodeURIComponent(req.params.path);
    if (!local.verify('get', path, Number(req.query.exp), req.query.sig ?? '')) {
      throw new HttpError('FORBIDDEN', 'Invalid or expired download URL');
    }
    const att = await db.attachment.findFirst({ where: { storagePath: path } });
    const data = await local.read(path).catch(() => null);
    if (!data || !att) throw notFound('File');
    return reply.header('content-type', att.mimeType).header('cache-control', 'private, max-age=3600').send(data);
  });
}
