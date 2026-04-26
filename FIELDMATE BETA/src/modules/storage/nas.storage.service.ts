// ============================================================
// FIELDMATE BETA 1 — NAS Local Storage Service
// Zero-RAM file handling: streams directly to mounted NAS.
// Structure (Phase 10):
//   {NAS_MOUNT_PATH}/{ownerId}/{projectId}/{category}/
// where category ∈ videos | tickets | pdfs | profiles
// ============================================================

import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ============================================================
// CONFIGURATION
// ============================================================

const NAS_MOUNT_PATH =
  process.env.NAS_MOUNT_PATH || '/mnt/nas/FieldMate BETA';

// Reserved top-level directory for backups (created by backup.cron.sh).
// Excluded from per-tenant traversal so quota math doesn't double-count.
const RESERVED_DIRS = new Set(['backups', 'temp']);

export type StorageCategory = 'videos' | 'tickets' | 'pdfs' | 'profiles';

const VALID_CATEGORIES: ReadonlySet<StorageCategory> = new Set([
  'videos',
  'tickets',
  'pdfs',
  'profiles',
]);

// ============================================================
// PATH RESOLUTION (tenant + project + category isolated)
// ============================================================

function assertSafeSegment(segment: string, label: string): void {
  // Block traversal & nested separators in any user-provided segment.
  if (
    !segment ||
    segment.includes('..') ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0')
  ) {
    throw new Error(`Unsafe ${label} segment: ${segment}`);
  }
}

/**
 * Resolve and ensure the path:
 *   {NAS_MOUNT_PATH}/{ownerId}/{projectId}/{category}/
 * Uses fs.promises.mkdir({ recursive: true }) so every intermediate
 * directory is created on demand before any stream is opened.
 */
export async function getCategoryPath(
  ownerId: string,
  projectId: string,
  category: StorageCategory,
): Promise<string> {
  assertSafeSegment(ownerId, 'ownerId');
  assertSafeSegment(projectId, 'projectId');
  if (!VALID_CATEGORIES.has(category)) {
    throw new Error(`Invalid storage category: ${category}`);
  }

  const dir = path.join(NAS_MOUNT_PATH, ownerId, projectId, category);

  // Defensive: ensure resolved path is still inside the NAS root.
  const resolved = path.resolve(dir);
  if (!resolved.startsWith(path.resolve(NAS_MOUNT_PATH))) {
    throw new Error('Resolved path escapes NAS root');
  }

  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Ensure the per-upload temp directory:
 *   {NAS_MOUNT_PATH}/{ownerId}/temp/{uploadId}/
 */
export async function getTempPath(
  ownerId: string,
  uploadId: string,
): Promise<string> {
  assertSafeSegment(ownerId, 'ownerId');
  assertSafeSegment(uploadId, 'uploadId');
  const dir = path.join(NAS_MOUNT_PATH, ownerId, 'temp', uploadId);
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

// ============================================================
// FILE METADATA
// ============================================================

export interface FileMetadata {
  originalName: string;
  storedName: string;
  storedPath: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  ownerId: string;
  projectId: string;
  category: StorageCategory;
}

function generateStoredName(originalName: string): string {
  const ext = path.extname(originalName);
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  return `${timestamp}-${random}${ext}`;
}

// ============================================================
// STREAM WRITE — Single file (photos, small documents)
// Writes from a readable stream directly to NAS. Zero buffering.
// ============================================================

export async function writeStreamToNas(
  readableStream: NodeJS.ReadableStream,
  params: {
    ownerId: string;
    projectId: string;
    category: StorageCategory;
    originalName: string;
    mimeType: string;
  },
): Promise<FileMetadata> {
  const { ownerId, projectId, category, originalName, mimeType } = params;
  const destDir = await getCategoryPath(ownerId, projectId, category);

  return new Promise((resolve, reject) => {
    const storedName = generateStoredName(originalName);
    const storedPath = path.join(destDir, storedName);
    const relativePath = path.relative(NAS_MOUNT_PATH, storedPath);

    const writeStream = fs.createWriteStream(storedPath);
    const hash = crypto.createHash('sha256');
    let sizeBytes = 0;

    readableStream.on('data', (chunk: Buffer) => {
      sizeBytes += chunk.length;
      hash.update(chunk);
    });

    readableStream.pipe(writeStream);

    writeStream.on('finish', () => {
      resolve({
        originalName,
        storedName,
        storedPath,
        relativePath,
        mimeType,
        sizeBytes,
        checksum: hash.digest('hex'),
        ownerId,
        projectId,
        category,
      });
    });

    writeStream.on('error', (err) => {
      fs.unlink(storedPath, () => {});
      reject(err);
    });

    readableStream.on('error', (err) => {
      writeStream.destroy();
      fs.unlink(storedPath, () => {});
      reject(err);
    });
  });
}

// ============================================================
// CHUNKED UPLOAD — For large video files (up to 25GB)
// Client sends chunks; we assemble them on NAS without RAM.
// ============================================================

export interface ChunkInfo {
  uploadId: string;
  chunkIndex: number;
  totalChunks: number;
  originalName: string;
}

export async function writeChunkToNas(
  readableStream: NodeJS.ReadableStream,
  ownerId: string,
  chunkInfo: ChunkInfo,
): Promise<{ chunkPath: string; sizeBytes: number }> {
  const tempDir = await getTempPath(ownerId, chunkInfo.uploadId);

  return new Promise((resolve, reject) => {
    const chunkName = `chunk_${String(chunkInfo.chunkIndex).padStart(6, '0')}`;
    const chunkPath = path.join(tempDir, chunkName);
    const writeStream = fs.createWriteStream(chunkPath);
    let sizeBytes = 0;

    readableStream.on('data', (chunk: Buffer) => {
      sizeBytes += chunk.length;
    });

    readableStream.pipe(writeStream);

    writeStream.on('finish', () => resolve({ chunkPath, sizeBytes }));
    writeStream.on('error', reject);
    readableStream.on('error', (err) => {
      writeStream.destroy();
      reject(err);
    });
  });
}

/**
 * Assemble all chunks into a final file under
 * {NAS_MOUNT_PATH}/{ownerId}/{projectId}/{category}/.
 * Streams chunk-by-chunk; never buffers the full file in RAM.
 */
export async function assembleChunks(params: {
  ownerId: string;
  projectId: string;
  category: StorageCategory;
  chunkInfo: ChunkInfo;
}): Promise<FileMetadata> {
  const { ownerId, projectId, category, chunkInfo } = params;

  const destDir = await getCategoryPath(ownerId, projectId, category);
  const tempDir = await getTempPath(ownerId, chunkInfo.uploadId);

  const storedName = generateStoredName(chunkInfo.originalName);
  const storedPath = path.join(destDir, storedName);
  const relativePath = path.relative(NAS_MOUNT_PATH, storedPath);

  const writeStream = fs.createWriteStream(storedPath);
  const hash = crypto.createHash('sha256');
  let totalSize = 0;

  for (let i = 0; i < chunkInfo.totalChunks; i++) {
    const chunkName = `chunk_${String(i).padStart(6, '0')}`;
    const chunkPath = path.join(tempDir, chunkName);

    await new Promise<void>((resolve, reject) => {
      const readStream = fs.createReadStream(chunkPath);
      readStream.on('data', (chunk: string | Buffer) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalSize += buf.length;
        hash.update(buf);
      });
      readStream.on('end', resolve);
      readStream.on('error', reject);
      readStream.pipe(writeStream, { end: false });
    });
  }

  writeStream.end();
  await new Promise<void>((resolve) => writeStream.on('finish', resolve));

  // Clean up temp chunks
  await fsp.rm(tempDir, { recursive: true, force: true });

  const ext = path.extname(chunkInfo.originalName);
  const mimeType = getMimeType(ext);

  return {
    originalName: chunkInfo.originalName,
    storedName,
    storedPath,
    relativePath,
    mimeType,
    sizeBytes: totalSize,
    checksum: hash.digest('hex'),
    ownerId,
    projectId,
    category,
  };
}

// ============================================================
// VIDEO STREAMING — HTTP Range Requests for Live Site TV
// Supports seek/scrub without downloading entire file
// ============================================================

export interface RangeStreamResult {
  stream: fs.ReadStream;
  headers: Record<string, string | number>;
  statusCode: 200 | 206;
}

export function createRangeStream(
  filePath: string,
  rangeHeader?: string,
): RangeStreamResult {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const ext = path.extname(filePath);
  const contentType = getMimeType(ext);

  if (rangeHeader) {
    const parts = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunkSize = end - start + 1;

    return {
      stream: fs.createReadStream(filePath, { start, end }),
      statusCode: 206,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      },
    };
  }

  return {
    stream: fs.createReadStream(filePath),
    statusCode: 200,
    headers: {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    },
  };
}

// ============================================================
// STORAGE QUOTA TRACKING
// ============================================================

export function calculateStorageUsed(ownerId: string): number {
  const tenantDir = path.join(NAS_MOUNT_PATH, ownerId);
  if (!fs.existsSync(tenantDir)) return 0;

  let totalBytes = 0;

  function walkDir(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      // Skip the reserved backups dir if it ever appears under a tenant.
      if (entry.isDirectory() && RESERVED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkDir(fullPath);
      } else {
        totalBytes += fs.statSync(fullPath).size;
      }
    }
  }

  walkDir(tenantDir);
  return totalBytes;
}

export async function checkStorageQuota(
  ownerId: string,
  additionalBytes: number,
): Promise<{ allowed: boolean; usedBytes: number; quotaBytes: number }> {
  const owner = await prisma.owner.findUniqueOrThrow({
    where: { id: ownerId },
    select: { storageQuotaGb: true },
  });

  const quotaBytes = owner.storageQuotaGb * 1024 * 1024 * 1024;
  const usedBytes = calculateStorageUsed(ownerId);

  return {
    allowed: usedBytes + additionalBytes <= quotaBytes,
    usedBytes,
    quotaBytes,
  };
}

// ============================================================
// FILE DELETION
// ============================================================

export function deleteFileFromNas(filePath: string): void {
  const absolutePath = filePath.startsWith('/')
    ? filePath
    : path.join(NAS_MOUNT_PATH, filePath);

  // Security: prevent path traversal
  const nasRoot = path.resolve(NAS_MOUNT_PATH);
  if (!path.resolve(absolutePath).startsWith(nasRoot)) {
    throw new Error('Path traversal attempt blocked');
  }

  if (fs.existsSync(absolutePath)) {
    fs.unlinkSync(absolutePath);
  }
}

// ============================================================
// HELPERS
// ============================================================

function getMimeType(ext: string): string {
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}

export const __NAS_ROOT__ = NAS_MOUNT_PATH;
