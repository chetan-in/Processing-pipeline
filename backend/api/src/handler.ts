import { randomUUID } from 'node:crypto';
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyResultV2,
} from 'aws-lambda';
import {
  type InitJobResponse,
  JOB_LIMITS,
  type JobErrorPayload,
  type JobStatusResponse,
  type UploadTarget,
} from '../../../types/job';
import {
  isValidUuid,
  sanitizeFilename,
  validateInitJobRequest,
} from './validation';

const s3 = new S3Client({
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

function getBucketName(): string {
  const bucket = process.env.BUCKET_NAME;
  if (!bucket) {
    throw new Error('BUCKET_NAME environment variable is not configured.');
  }
  return bucket;
}

function jsonResponse(
  statusCode: number,
  body: unknown,
): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

async function handleInitJob(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  if (!event.body) {
    return jsonResponse(400, {
      error: { code: 'EMPTY_BODY', message: 'Request body is required.' },
    });
  }

  let parsed: unknown;
  try {
    const rawBody = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    parsed = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, {
      error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON.' },
    });
  }

  const validation = validateInitJobRequest(parsed);
  if (!validation.ok) {
    return jsonResponse(400, {
      error: { code: validation.code, message: validation.message },
    });
  }

  const bucket = getBucketName();
  const jobId = randomUUID();
  const { operation, files } = validation.data;

  const uploads: UploadTarget[] = await Promise.all(
    files.map(async (file, idx) => {
      const index = idx + 1;
      const paddedIndex = String(index).padStart(3, '0');
      const sanitizedName = sanitizeFilename(file.name);
      const key = `uploads/${jobId}/${paddedIndex}-${sanitizedName}`;

      const uploadUrl = await getSignedUrl(
        s3,
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentType: file.mimeType,
        }),
        { expiresIn: JOB_LIMITS.PRESIGNED_PUT_EXPIRES_SECONDS },
      );

      return {
        index,
        key,
        originalName: file.name,
        sanitizedName,
        mimeType: file.mimeType,
        uploadUrl,
      };
    }),
  );

  const manifestFileName =
    operation === 'remove-watermark'
      ? 'watermark-manifest.json'
      : 'manifest.json';
  const manifestKey = `uploads/${jobId}/${manifestFileName}`;
  const manifestUploadUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: bucket,
      Key: manifestKey,
      ContentType: 'application/json',
    }),
    { expiresIn: JOB_LIMITS.PRESIGNED_PUT_EXPIRES_SECONDS },
  );

  const response: InitJobResponse = {
    jobId,
    operation,
    uploads,
    manifestKey,
    manifestUploadUrl,
    expiresInSeconds: JOB_LIMITS.PRESIGNED_PUT_EXPIRES_SECONDS,
  };

  return jsonResponse(201, response);
}

async function handleGetJobStatus(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  const jobId = event.pathParameters?.jobId;
  if (!jobId || !isValidUuid(jobId)) {
    return jsonResponse(400, {
      error: { code: 'INVALID_JOB_ID', message: 'jobId must be a valid UUID.' },
    });
  }

  const bucket = getBucketName();
  const prefix = `outputs/${jobId}/`;

  const listed = await s3.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix,
      MaxKeys: 10,
    }),
  );

  const keys = (listed.Contents ?? [])
    .map((obj) => obj.Key)
    .filter((k): k is string => Boolean(k));

  const errorKey = `${prefix}error.json`;
  if (keys.includes(errorKey)) {
    try {
      const errorObj = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: errorKey }),
      );
      const rawError = await errorObj.Body?.transformToString();
      const parsedError = rawError
        ? (JSON.parse(rawError) as Partial<JobErrorPayload>)
        : {};

      const response: JobStatusResponse = {
        jobId,
        status: 'FAILED',
        error: {
          code: parsedError.code ?? 'PROCESSING_FAILED',
          message:
            parsedError.message ?? 'Processing failed. Please try again.',
        },
      };
      return jsonResponse(200, response);
    } catch {
      const response: JobStatusResponse = {
        jobId,
        status: 'FAILED',
        error: {
          code: 'PROCESSING_FAILED',
          message: 'Processing failed. Please try again.',
        },
      };
      return jsonResponse(200, response);
    }
  }

  const resultKey = keys.find((key) =>
    key.slice(prefix.length).startsWith('result.'),
  );

  if (resultKey) {
    const fallbackFileName = resultKey.slice(prefix.length);
    const head = await s3.send(
      new HeadObjectCommand({ Bucket: bucket, Key: resultKey }),
    );

    const metaFileName = head.Metadata?.['download-filename']?.trim();
    const safeMetaName =
      metaFileName && /^[\w.\-]+$/.test(metaFileName)
        ? metaFileName
        : undefined;
    const fileName = safeMetaName ?? fallbackFileName;

    const contentType = head.ContentType ?? 'application/octet-stream';
    const downloadUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: bucket,
        Key: resultKey,
        ResponseContentDisposition: `attachment; filename="${fileName}"`,
      }),
      { expiresIn: JOB_LIMITS.PRESIGNED_GET_EXPIRES_SECONDS },
    );

    const response: JobStatusResponse = {
      jobId,
      status: 'COMPLETED',
      downloadUrl,
      fileName,
      contentType,
      fileSize: head.ContentLength,
      expiresInSeconds: JOB_LIMITS.PRESIGNED_GET_EXPIRES_SECONDS,
    };

    return jsonResponse(200, response);
  }

  const response: JobStatusResponse = {
    jobId,
    status: 'PROCESSING',
  };
  return jsonResponse(200, response);
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const path = event.rawPath;

  try {
    if (method === 'OPTIONS') {
      return { statusCode: 204 };
    }

    if (method === 'POST' && path === '/api/jobs/init') {
      return await handleInitJob(event);
    }

    if (method === 'GET' && path.startsWith('/api/jobs/')) {
      return await handleGetJobStatus(event);
    }

    return jsonResponse(404, {
      error: { code: 'NOT_FOUND', message: `Route ${method} ${path} not found.` },
    });
  } catch (err) {
    console.error('Unhandled API error:', err);
    return jsonResponse(500, {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred. Please try again.',
      },
    });
  }
}
