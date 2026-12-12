import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app';
import { createTestDatabase, type TestDatabase } from '../../test-support/test-database';
import type { DrizzleDatabase } from '../drizzle-transaction';
import { FileUploadFacade } from './file-upload-facade';
import { DrizzleFileUploadRepository } from './file-upload-repository';
import { S3ObjectStorageFacade } from './object-storage-facade';

/**
 * Fluxo completo de upload contra o Object Storage real (MinIO de desenvolvimento, bucket
 * `S3_TEST_BUCKET`). Fica de fora quando `S3_ENDPOINT` ou `S3_TEST_BUCKET` não estão definidos.
 */
const endpoint = process.env.S3_ENDPOINT;
const bucket = process.env.S3_TEST_BUCKET;

describe.skipIf(!endpoint || !bucket)('Upload de arquivos (S3 + PostgreSQL)', () => {
  let database: TestDatabase;
  let storage: S3ObjectStorageFacade;
  let facade: FileUploadFacade;
  let app: FastifyInstance;
  const teacherId = randomUUID();

  beforeAll(async () => {
    database = await createTestDatabase();
    storage = new S3ObjectStorageFacade({
      endpoint: endpoint!,
      region: process.env.S3_REGION ?? 'us-east-1',
      bucket: bucket!,
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'test',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'test',
      forcePathStyle: true,
    });
    await storage.ensureBucket();
    facade = new FileUploadFacade(new DrizzleFileUploadRepository(database.db as unknown as DrizzleDatabase), storage);
    app = await buildApp({
      testActorHeaders: true,
      fileUploads: {
        tokenVerifier: { verify: async () => { throw new Error('not used'); } },
        cookieName: 'session',
        fileUploadFacade: facade,
      },
    });
  });

  beforeEach(async () => {
    await database.reset();
  });

  afterAll(async () => {
    await app?.close();
    await database?.dispose();
  });

  const reserve = (body: Record<string, unknown>, key = randomUUID(), role = 'TEACHER') =>
    app.inject({
      method: 'POST',
      url: '/api/v1/files/upload-requests',
      headers: { 'x-actor-user-id': teacherId, 'x-actor-role': role, 'x-idempotency-key': key },
      payload: body,
    });

  const pdf = { purpose: 'LESSON_MATERIAL', fileName: 'lista.pdf', contentType: 'application/pdf', sizeBytes: 11 };

  async function sendForm(upload: { url: string; fields: Record<string, string> }, content: string, type: string) {
    const form = new FormData();
    for (const [name, value] of Object.entries(upload.fields)) form.append(name, value);
    form.append('file', new Blob([content], { type }), 'lista.pdf');
    return fetch(upload.url, { method: 'POST', body: form });
  }

  it('reserva, envia direto ao S3, consome, lista e libera o arquivo', async () => {
    const key = randomUUID();
    const created = await reserve(pdf, key);
    expect(created.statusCode).toBe(201);
    const body = created.json();
    expect(body.upload.fields.key).toBe(`files/${body.fileId}`);

    const replay = await reserve(pdf, key);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().fileId).toBe(body.fileId);

    const before = facade.consumeUpload({
      fileId: body.fileId, purpose: 'LESSON_MATERIAL', actorUserId: teacherId, actorRole: 'TEACHER', correlationId: 't',
    });
    await expect(before).rejects.toMatchObject({ code: 'FILE_UPLOAD_NOT_UPLOADED' });

    const sent = await sendForm(body.upload, '%PDF-1.4 ok', 'application/pdf');
    expect(sent.status).toBeLessThan(300);

    const consumed = await facade.consumeUpload({
      fileId: body.fileId, purpose: 'LESSON_MATERIAL', actorUserId: teacherId, actorRole: 'TEACHER', correlationId: 't',
    });
    expect(consumed).toMatchObject({ objectKey: `files/${body.fileId}`, originalFileName: 'lista.pdf', sizeBytes: 11 });

    await expect(facade.consumeUpload({
      fileId: body.fileId, purpose: 'LESSON_MATERIAL', actorUserId: teacherId, actorRole: 'TEACHER', correlationId: 't',
    })).rejects.toMatchObject({ code: 'FILE_UPLOAD_ALREADY_USED' });

    const attached = await facade.findAttachedFiles({ fileIds: [body.fileId, randomUUID()], correlationId: 't' });
    expect(attached.files).toHaveLength(1);

    const download = await storage.createDownloadUrl({ objectKey: consumed.objectKey, expiresInSeconds: 300, correlationId: 't' });
    expect(await (await fetch(download.url)).text()).toBe('%PDF-1.4 ok');

    expect(await facade.releaseFile({ fileId: body.fileId, correlationId: 't' })).toEqual({ released: true });
    const purge = await facade.purgeExpiredUploads({ correlationId: 't' });
    expect(purge).toEqual({ purged: 1, failed: 0 });
    expect(await storage.getObjectMetadata({ objectKey: consumed.objectKey, correlationId: 't' })).toBeNull();
  });

  it('valida perfil, tipo, tamanho e chave repetida com outros dados', async () => {
    expect((await reserve(pdf, randomUUID(), 'STUDENT')).statusCode).toBe(403);
    expect((await reserve({ ...pdf, fileName: 'lista.exe' })).json().code).toBe('FILE_UPLOAD_TYPE_NOT_ALLOWED');
    expect((await reserve({ ...pdf, sizeBytes: 26214401 })).json().code).toBe('FILE_UPLOAD_TOO_LARGE');
    expect((await reserve({ ...pdf, sizeBytes: 0 })).statusCode).toBe(400);
    const key = randomUUID();
    await reserve(pdf, key);
    expect((await reserve({ ...pdf, fileName: 'outra.pdf' }, key)).json().code).toBe('FILE_UPLOAD_IDEMPOTENCY_KEY_CONFLICT');
  });

  it('não vincula arquivo acima do limite da finalidade', async () => {
    const body = (await reserve({ ...pdf, purpose: 'ABSENCE_JUSTIFICATION', sizeBytes: 5 }, randomUUID(), 'STUDENT')).json();
    const big = 'x'.repeat(10 * 1024 * 1024 + 10);
    const sent = await sendForm(body.upload, big, 'application/pdf');
    const consume = facade.consumeUpload({
      fileId: body.fileId, purpose: 'ABSENCE_JUSTIFICATION', actorUserId: teacherId, actorRole: 'STUDENT', correlationId: 't',
    });
    // S3/MinIO recusam o POST pela política assinada; se o envio passar, o consumo barra o conteúdo.
    await expect(consume).rejects.toMatchObject({
      code: sent.status >= 400 ? 'FILE_UPLOAD_NOT_UPLOADED' : 'FILE_UPLOAD_INVALID_CONTENT',
    });
  });
});
