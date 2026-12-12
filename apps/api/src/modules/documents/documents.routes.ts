import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import { errors } from '../../common/errors.js';
import type { Principal } from '../access/principal.js';
import type { DocumentsService, UploadedTempFile } from './documents.service.js';
import type { DocumentStorageProvider } from '../storage/storage.types.js';

export interface DocumentsRouterOptions {
  tmpDir: string;
  maxBytes: number;
  maxFiles: number;
  storage: DocumentStorageProvider;
  /** The only origin allowed to embed an inline preview, for example https://parseflow.example.com. */
  frontendOrigin: string;
}

/** Types a browser can show inline. Everything else is always sent as a download. */
const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

/** Route params from the mounted path. Express types params per-route, so read them through one typed helper. */
function paramsOf(req: Request): { projectId: string; documentId: string } {
  const params = req.params as Record<string, string | undefined>;
  return { projectId: params.projectId ?? '', documentId: params.documentId ?? '' };
}

function principalOf(req: Request): Principal {
  if (!req.principal) throw new Error('principalMiddleware must run before routes');
  return req.principal;
}

/** Maps multer limit errors to stable API errors. Raw multer messages are never echoed. */
function mapMulterError(err: unknown, maxBytes: number, maxFiles: number): unknown {
  if (!(err instanceof MulterError)) return err;
  switch (err.code) {
    case 'LIMIT_FILE_SIZE':
      return errors.payloadTooLarge(`Each file must be ${String(Math.round(maxBytes / (1024 * 1024)))} MB or smaller.`);
    case 'LIMIT_FILE_COUNT':
    case 'LIMIT_PART_COUNT':
      return errors.payloadTooLarge(`You can upload at most ${String(maxFiles)} files at once.`);
    case 'LIMIT_UNEXPECTED_FILE':
      return errors.badRequest('Attach files using the "files" field only.');
    default:
      return errors.badRequest('The upload could not be read.');
  }
}

export function documentsRouter(service: DocumentsService, opts: DocumentsRouterOptions): Router {
  const router = Router({ mergeParams: true });

  // Files stream to a temporary directory. They are never buffered in memory,
  // and the random name means the client-supplied name never touches the disk path.
  const upload = multer({
    storage: multer.diskStorage({
      destination: opts.tmpDir,
      filename: (_req, _file, cb) => { cb(null, randomUUID()); },
    }),
    limits: { fileSize: opts.maxBytes, files: opts.maxFiles, fields: 5, parts: opts.maxFiles + 5 },
  }).array('files', opts.maxFiles);

  const runUpload = (req: Request, res: Response, next: NextFunction) => {
    upload(req, res, (err: unknown) => {
      if (err) {
        next(mapMulterError(err, opts.maxBytes, opts.maxFiles));
        return;
      }
      next();
    });
  };

  router.get('/', async (req, res) => {
    const { projectId } = paramsOf(req);
    res.json({ data: await service.list(principalOf(req), projectId) });
  });

  router.post('/', runUpload, async (req, res) => {
    const { projectId } = paramsOf(req);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const temp: UploadedTempFile[] = files.map((f) => ({
      originalName: f.originalname,
      path: f.path,
      declaredMime: f.mimetype,
    }));
    const results = await service.upload(principalOf(req), projectId, temp);
    const accepted = results.filter((r) => r.status === 'accepted').length;
    res.status(accepted > 0 ? 201 : 422).json({ data: results, summary: { accepted, total: results.length } });
  });

  // Declared before /:documentId so that "ai-runs" is not read as a document id.
  router.get('/ai-runs', async (req, res) => {
    const { projectId } = paramsOf(req);
    res.json({ data: await service.latestAiRuns(principalOf(req), projectId) });
  });

  router.get('/:documentId', async (req, res) => {
    const { projectId, documentId } = paramsOf(req);
    res.json({ data: await service.get(principalOf(req), projectId, documentId) });
  });

  router.get('/:documentId/pages', async (req, res) => {
    const { projectId, documentId } = paramsOf(req);
    res.json({ data: await service.pages(principalOf(req), projectId, documentId) });
  });

  router.get('/:documentId/file', async (req, res) => {
    const principal = principalOf(req);
    const { projectId, documentId } = paramsOf(req);
    if (req.query.mode === 'signed') {
      const doc = await service.get(principal, projectId, documentId);
      const url = await opts.storage.signedDownloadUrl(
        `projects/${projectId}/${doc.id}.${doc.extension}`,
        doc.originalFilename,
        300,
      );
      if (!url) throw errors.badRequest('Signed URLs are not available for the local storage provider.');
      res.json({ data: { url, expiresInSeconds: 300 } });
      return;
    }
    const file = await service.openOriginal(principal, projectId, documentId);
    const inline = req.query.disposition === 'inline' && INLINE_TYPES.has(file.mimeType);
    const safeName = file.filename.replace(/"/g, '');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`);
    if (inline) {
      // The file is untrusted. Its content may not run scripts, load anything, or be framed by any origin but ours.
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; style-src 'unsafe-inline'; plugin-types application/pdf; frame-ancestors ${opts.frontendOrigin}`,
      );
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    file.stream.on('error', () => res.destroy());
    file.stream.pipe(res);
  });

  router.post('/:documentId/reprocess', async (req, res) => {
    const { projectId, documentId } = paramsOf(req);
    res.status(202).json({ data: await service.reprocess(principalOf(req), projectId, documentId) });
  });

  router.delete('/:documentId', async (req, res) => {
    const { projectId, documentId } = paramsOf(req);
    await service.remove(principalOf(req), projectId, documentId);
    res.status(204).end();
  });

  return router;
}
