export type JobOperation = 'merge-pdf' | 'images-to-pdf' | 'compress-image';

export type ImageOutputFormat =
  | 'original'
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'avif'
  | 'tiff'
  | 'gif';

export type JobStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';

export const JOB_LIMITS = {
  MAX_FILES: 10,
  MAX_FILE_SIZE_BYTES: 25 * 1024 * 1024, // 25 MB per file
  MAX_FILE_SIZE_LABEL: '25 MB',
  PRESIGNED_PUT_EXPIRES_SECONDS: 600, // 10 minutes
  PRESIGNED_GET_EXPIRES_SECONDS: 900, // 15 minutes
} as const;

export const ALLOWED_MIME_TYPES: Record<JobOperation, readonly string[]> = {
  'merge-pdf': ['application/pdf'],
  'images-to-pdf': ['image/jpeg', 'image/png', 'image/webp'],
  'compress-image': ['image/jpeg', 'image/png', 'image/webp'],
} as const;

export const MIN_FILES_BY_OPERATION: Record<JobOperation, number> = {
  'merge-pdf': 2,
  'images-to-pdf': 1,
  'compress-image': 1,
} as const;

export interface JobOptions {
  /** Image compression quality from 10 to 100 (used by compress-image). */
  quality?: number;
  /** Output format for compress-image; defaults to keeping each file's original format. */
  outputFormat?: ImageOutputFormat;
}

export interface InitJobFileRequest {
  name: string;
  mimeType: string;
  size: number;
}

export interface InitJobRequest {
  operation: JobOperation;
  files: InitJobFileRequest[];
  options?: JobOptions;
}

export interface UploadTarget {
  index: number;
  key: string;
  originalName: string;
  sanitizedName: string;
  mimeType: string;
  uploadUrl: string;
}

export interface InitJobResponse {
  jobId: string;
  operation: JobOperation;
  uploads: UploadTarget[];
  manifestKey: string;
  manifestUploadUrl: string;
  expiresInSeconds: number;
}

export interface ManifestFile {
  key: string;
  originalName: string;
  mimeType: string;
}

export interface JobManifest {
  jobId: string;
  operation: JobOperation;
  files: ManifestFile[];
  options?: JobOptions;
}

export interface JobErrorPayload {
  jobId: string;
  code: string;
  message: string;
  timestamp: string;
}

export interface JobStatusResponse {
  jobId: string;
  status: JobStatus;
  downloadUrl?: string;
  fileName?: string;
  contentType?: string;
  fileSize?: number;
  expiresInSeconds?: number;
  error?: {
    code: string;
    message: string;
  };
}
