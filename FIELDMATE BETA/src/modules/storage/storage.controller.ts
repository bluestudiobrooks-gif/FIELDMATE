// ============================================================
// FIELDMATE BETA 1 — NAS Storage Controller
// File upload (busboy streaming) + video range streaming
// Phase 10: aligned with {ownerId}/{projectId}/{category}/ layout
// ============================================================

import path from 'path';
import fs from 'fs';
import { Router, Request, Response } from 'express';
import Busboy from 'busboy';
import { PrismaClient } from '@prisma/client';
import { authMiddleware } from '../../middleware/auth';
import { rbacMiddleware } from '../../middleware/rbac';
import { asyncHandler, AppError } from '../../middleware/error-handler';
import {
  StorageCategory,
  getCategoryPath,
  writeStreamToNas,
  writeChunkToNas,
  assembleChunks,
  createRangeStream,
  checkStorageQuota,
  calculateStorageUsed,
  ChunkInfo,
} from './nas.storage.service';
import { emitToTenantRoom } from '../websocket/websocket.server';

const router = Router();
const prisma = new PrismaClient();

// ── Sentinel for owner-scoped (non-project) uploads (e.g. profile pics)
const GLOBAL_PROJECT = '_global';

const VALID_CATEGORIES: StorageCategory[] = ['videos', 'tickets', 'pdfs', 'profiles'];

function parseCategory(input: unknown): StorageCategory {
  if (typeof input !== 'string' || !VALID_CATEGORIES.includes(input as StorageCategory)) {
    throw AppError.badRequest(
      `Invalid category. Must be one of: ${VALID_CATEGORIES.join(', ')}`,
    );
  }
  return input as StorageCategory;
}

// ============================================================
// POST /api/v1/storage/upload
// Stream-based file upload via busboy (zero RAM buffering)
// Query: ?category=videos|tickets|pdfs|profiles&projectId=<id>
// projectId optional only for `profiles` (defaults to _global).
// ============================================================

router.post(
  '/upload',
  authMiddleware,
  rbacMiddleware(['OWNER', 'ADMIN', 'SITE_ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as any).user;
    const ownerId = user.ownerId;
    if (!ownerId) throw AppError.forbidden('No tenant context');

    const category = parseCategory(req.query.category);
    const projectIdQuery = req.query.projectId as string | undefined;

    if (category !== 'profiles' && !projectIdQuery) {
      throw AppError.badRequest('projectId is required for this category');
    }
    const projectId = projectIdQuery || GLOBAL_PROJECT;

    const busboy = Busboy({
      headers: req.headers,
      limits: {
        fileSize: 25 * 1024 * 1024 * 1024, // 25 GB
        files: 5,
      },
    });

    const uploadedFiles: any[] = [];
    const filePromises: Promise<void>[] = [];

    busboy.on('file', (_fieldname, fileStream, info) => {
      const { filename, mimeType } = info;

      const promise = (async () => {
        const quota = await checkStorageQuota(ownerId, 0);
        if (!quota.allowed) {
          fileStream.resume();
          throw AppError.limitReached(
            `Storage quota exceeded. Used: ${(quota.usedBytes / 1e9).toFixed(2)} GB / ${(quota.quotaBytes / 1e9).toFixed(0)} GB`,
          );
        }

        const metadata = await writeStreamToNas(fileStream, {
          ownerId,
          projectId,
          category,
          originalName: filename,
          mimeType,
        });

        const doc = await prisma.document.create({
          data: {
            ownerId,
            projectId: projectId === GLOBAL_PROJECT ? null : projectId,
            uploadedById: user.id,
            category,
            fileName: metadata.originalName,
            fileUrl: metadata.relativePath,
            fileSizeBytes: BigInt(metadata.sizeBytes),
            mimeType: metadata.mimeType,
          },
        });

        await prisma.owner.update({
          where: { id: ownerId },
          data: { storageUsedBytes: BigInt(calculateStorageUsed(ownerId)) },
        });

        uploadedFiles.push({
          id: doc.id,
          fileName: metadata.originalName,
          sizeBytes: metadata.sizeBytes,
          mimeType: metadata.mimeType,
          checksum: metadata.checksum,
          path: metadata.relativePath,
        });

        if (category === 'videos' && projectId !== GLOBAL_PROJECT) {
          emitToTenantRoom(ownerId, 'live_tv_updated', {
            projectId,
            fileName: metadata.originalName,
            uploadedBy: user.id,
          });
        }
      })();

      filePromises.push(promise);
    });

    await new Promise<void>((resolve, reject) => {
      busboy.on('finish', resolve);
      busboy.on('error', reject);
      req.pipe(busboy);
    });

    await Promise.all(filePromises);

    return res.status(201).json({
      success: true,
      message: `${uploadedFiles.length} file(s) uploaded`,
      data: uploadedFiles,
    });
  }),
);

// ============================================================
// POST /api/v1/storage/upload-chunk
// Chunked upload for large videos
// Headers: x-upload-id, x-chunk-index, x-total-chunks,
//          x-original-name, x-project-id, x-category
// ============================================================

router.post(
  '/upload-chunk',
  authMiddleware,
  rbacMiddleware(['OWNER', 'ADMIN', 'SITE_ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as any).user;
    const ownerId = user.ownerId;
    if (!ownerId) throw AppError.forbidden('No tenant context');

    const uploadId = req.headers['x-upload-id'] as string;
    const chunkIndex = parseInt(req.headers['x-chunk-index'] as string, 10);
    const totalChunks = parseInt(req.headers['x-total-chunks'] as string, 10);
    const originalName = req.headers['x-original-name'] as string;
    const projectId = (req.headers['x-project-id'] as string) || '';
    const category = parseCategory(
      (req.headers['x-category'] as string) || 'videos',
    );

    if (!uploadId || isNaN(chunkIndex) || isNaN(totalChunks) || !originalName) {
      throw AppError.badRequest(
        'Required headers: x-upload-id, x-chunk-index, x-total-chunks, x-original-name',
      );
    }
    if (category !== 'profiles' && !projectId) {
      throw AppError.badRequest('x-project-id header is required for this category');
    }

    const finalProjectId = projectId || GLOBAL_PROJECT;
    const chunkInfo: ChunkInfo = { uploadId, chunkIndex, totalChunks, originalName };

    const result = await writeChunkToNas(req, ownerId, chunkInfo);

    if (chunkIndex === totalChunks - 1) {
      const metadata = await assembleChunks({
        ownerId,
        projectId: finalProjectId,
        category,
        chunkInfo,
      });

      const doc = await prisma.document.create({
        data: {
          ownerId,
          projectId: finalProjectId === GLOBAL_PROJECT ? null : finalProjectId,
          uploadedById: user.id,
          category,
          fileName: metadata.originalName,
          fileUrl: metadata.relativePath,
          fileSizeBytes: BigInt(metadata.sizeBytes),
          mimeType: metadata.mimeType,
        },
      });

      if (category === 'videos' && finalProjectId !== GLOBAL_PROJECT) {
        await prisma.liveSiteVideo.create({
          data: {
            ownerId,
            projectId: finalProjectId,
            title: metadata.originalName,
            videoUrl: metadata.relativePath,
            fileSizeBytes: BigInt(metadata.sizeBytes),
            isActive: true,
          },
        });

        emitToTenantRoom(ownerId, 'live_tv_updated', {
          projectId: finalProjectId,
          fileName: metadata.originalName,
          uploadedBy: user.id,
        });
      }

      await prisma.owner.update({
        where: { id: ownerId },
        data: { storageUsedBytes: BigInt(calculateStorageUsed(ownerId)) },
      });

      return res.status(201).json({
        success: true,
        message: 'Upload complete — all chunks assembled',
        data: {
          id: doc.id,
          fileName: metadata.originalName,
          sizeBytes: metadata.sizeBytes,
          checksum: metadata.checksum,
        },
      });
    }

    return res.json({
      success: true,
      message: `Chunk ${chunkIndex + 1}/${totalChunks} received`,
      data: { chunkIndex, sizeBytes: result.sizeBytes },
    });
  }),
);

// ============================================================
// GET /api/v1/storage/stream/:ownerId/:projectId/:filename
// HTTP Range Request streaming for Live Site TV (videos)
// ============================================================

router.get(
  '/stream/:ownerId/:projectId/:filename',
  asyncHandler(async (req: Request, res: Response) => {
    const { ownerId, projectId, filename } = req.params;

    // Sanitize filename — block traversal at the controller boundary too.
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safeName || safeName !== filename) {
      throw AppError.badRequest('Invalid filename');
    }

    const dir = await getCategoryPath(ownerId, projectId, 'videos');
    const fullPath = path.join(dir, safeName);

    if (!fs.existsSync(fullPath)) {
      throw AppError.notFound('Video file');
    }

    const rangeResult = createRangeStream(fullPath, req.headers.range);
    res.writeHead(rangeResult.statusCode, rangeResult.headers);
    rangeResult.stream.pipe(res);
  }),
);

// ============================================================
// GET /api/v1/storage/quota
// ============================================================

router.get(
  '/quota',
  authMiddleware,
  rbacMiddleware(['OWNER', 'ADMIN']),
  asyncHandler(async (req: Request, res: Response) => {
    const user = (req as any).user;
    const quota = await checkStorageQuota(user.ownerId, 0);

    return res.json({
      success: true,
      data: {
        usedBytes: quota.usedBytes,
        usedGb: parseFloat((quota.usedBytes / 1e9).toFixed(2)),
        quotaBytes: quota.quotaBytes,
        quotaGb: parseFloat((quota.quotaBytes / 1e9).toFixed(0)),
        percentUsed: parseFloat(
          ((quota.usedBytes / quota.quotaBytes) * 100).toFixed(1),
        ),
        remainingBytes: quota.quotaBytes - quota.usedBytes,
      },
    });
  }),
);

export default router;
