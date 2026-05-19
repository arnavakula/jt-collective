import { randomUUID } from 'node:crypto';
import type { Bucket } from '@google-cloud/storage';

let cached: { bucket: Bucket; bucketName: string } | null = null;

async function getBucket(): Promise<{ bucket: Bucket; bucketName: string } | null> {
  const bucketName = process.env.GCS_BUCKET_NAME;
  if (!bucketName) return null;
  if (cached && cached.bucketName === bucketName) return cached;
  const { Storage } = await import('@google-cloud/storage');
  const storage = new Storage();
  cached = { bucket: storage.bucket(bucketName), bucketName };
  return cached;
}

export function isStorageConfigured(): boolean {
  return !!process.env.GCS_BUCKET_NAME;
}

export type UploadResult = { path: string };

export async function uploadFile(
  file: Buffer,
  fileName: string,
  folder: string,
  contentType: string
): Promise<UploadResult> {
  const sanitizedName = fileName.replace(/[^\w.-]+/g, '_');
  const path = `${folder.replace(/^\/|\/$/g, '')}/${randomUUID()}-${sanitizedName}`;

  const handle = await getBucket();
  if (!handle) {
    console.warn(`[storage] GCS not configured — would upload to ${path}`);
    return { path };
  }

  const blob = handle.bucket.file(path);
  await blob.save(file, {
    contentType,
    resumable: false,
    metadata: { contentType },
  });
  return { path };
}

export async function getSignedUrl(filePath: string): Promise<string> {
  const handle = await getBucket();
  if (!handle) {
    return `gs://unconfigured/${filePath}`;
  }
  const [url] = await handle.bucket.file(filePath).getSignedUrl({
    action: 'read',
    expires: Date.now() + 60 * 60 * 1000,
  });
  return url;
}
