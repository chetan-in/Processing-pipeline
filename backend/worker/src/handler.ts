import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { S3Event } from 'aws-lambda';
import type {
  JobErrorPayload,
  JobManifest,
} from '../../../types/job';
import {
  JobProcessingError,
  processCleanMetadata,
  processCompressImages,
  processImagesToPdf,
  processMergePdf,
  processProtectPdf,
  processRecoverPdf,
  processUnlockPdf,
  type ProcessResult,
} from './processors';
import { withJobWorkspace } from './workspace';

const s3 = new S3Client({});

function extractJobIdFromKey(key: string): string | null {
  const match = /^uploads\/([^/]+)\/manifest\.json$/.exec(key);
  return match ? match[1] : null;
}

async function downloadToFile(
  bucket: string,
  key: string,
  destinationPath: string,
): Promise<void> {
  const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!obj.Body) {
    throw new JobProcessingError(
      'MISSING_INPUT_FILE',
      `Input file "${key}" is empty or missing.`,
    );
  }
  await pipeline(
    obj.Body as NodeJS.ReadableStream,
    createWriteStream(destinationPath),
  );
}

async function writeErrorToS3(
  bucket: string,
  jobId: string,
  code: string,
  message: string,
): Promise<void> {
  const payload: JobErrorPayload = {
    jobId,
    code,
    message,
    timestamp: new Date().toISOString(),
  };

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: `outputs/${jobId}/error.json`,
      ContentType: 'application/json',
      Body: JSON.stringify(payload),
    }),
  );
}

function validateManifest(manifest: JobManifest, jobId: string): void {
  if (!manifest || manifest.jobId !== jobId) {
    throw new JobProcessingError(
      'INVALID_MANIFEST',
      'Manifest jobId does not match upload path.',
    );
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new JobProcessingError(
      'INVALID_MANIFEST',
      'Manifest must include at least one file.',
    );
  }
  for (const file of manifest.files) {
    if (!file.key.startsWith(`uploads/${jobId}/`)) {
      throw new JobProcessingError(
        'INVALID_MANIFEST_KEY',
        'Manifest contains a file key outside the job upload prefix.',
      );
    }
  }
}

async function handleRecord(bucket: string, rawKey: string): Promise<void> {
  const key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
  const jobId = extractJobIdFromKey(key);
  if (!jobId) {
    console.warn(`Ignoring unexpected S3 key: ${key}`);
    return;
  }

  try {
    await withJobWorkspace(jobId, async (workspace) => {
      const manifestObj = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if ((manifestObj.ContentLength ?? 0) > 64 * 1024) {
        throw new JobProcessingError(
          'INVALID_MANIFEST',
          'manifest.json exceeds the maximum allowed size.',
        );
      }
      const manifestRaw = await manifestObj.Body?.transformToString();
      if (!manifestRaw) {
        throw new JobProcessingError(
          'INVALID_MANIFEST',
          'manifest.json is empty.',
        );
      }

      let manifest: JobManifest;
      try {
        manifest = JSON.parse(manifestRaw) as JobManifest;
      } catch {
        throw new JobProcessingError(
          'INVALID_MANIFEST',
          'manifest.json is not valid JSON.',
        );
      }

      validateManifest(manifest, jobId);

      // Download all input files sequentially into /tmp/{jobId}/
      const localPaths: string[] = [];
      for (let i = 0; i < manifest.files.length; i++) {
        const file = manifest.files[i];
        const localPath = workspace.filePath(`input-${i}`);
        await downloadToFile(bucket, file.key, localPath);
        localPaths.push(localPath);
      }

      let result: ProcessResult;
      switch (manifest.operation) {
        case 'merge-pdf':
          result = await processMergePdf(localPaths, manifest, workspace);
          break;
        case 'images-to-pdf':
          result = await processImagesToPdf(localPaths, manifest, workspace);
          break;
        case 'compress-image':
          result = await processCompressImages(localPaths, manifest, workspace);
          break;
        case 'recover-pdf':
          result = await processRecoverPdf(localPaths, manifest, workspace);
          break;
        case 'protect-pdf':
          result = await processProtectPdf(localPaths, manifest, workspace);
          break;
        case 'unlock-pdf':
          result = await processUnlockPdf(localPaths, manifest, workspace);
          break;
        case 'clean-metadata':
          result = await processCleanMetadata(localPaths, manifest, workspace);
          break;
        default:
          throw new JobProcessingError(
            'UNSUPPORTED_OPERATION',
            `Unsupported operation: ${String(manifest.operation)}`,
          );
      }

      const outputKey = `outputs/${jobId}/${result.outputFileName}`;
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: outputKey,
          ContentType: result.contentType,
          Metadata: {
            'download-filename': result.downloadFileName,
          },
          Body: createReadStream(result.filePath),
        }),
      );

      console.info(
        `Job ${jobId} completed -> ${outputKey} (download as: ${result.downloadFileName})`,
      );
    });
  } catch (err) {
    const code =
      err instanceof JobProcessingError ? err.code : 'PROCESSING_FAILED';
    const message =
      err instanceof JobProcessingError
        ? err.message
        : 'An unexpected error occurred while processing your files.';

    console.error(`Job ${jobId} failed [${code}]:`, err);
    await writeErrorToS3(bucket, jobId, code, message);
  }
}

export async function handler(event: S3Event): Promise<void> {
  const configuredBucket = process.env.BUCKET_NAME;

  for (const record of event.Records) {
    const bucket = configuredBucket || record.s3.bucket.name;
    await handleRecord(bucket, record.s3.object.key);
  }
}
