import type {
  InitJobRequest,
  InitJobResponse,
  JobManifest,
  JobOptions,
  JobStatusResponse,
} from '../../../types/job';

const POLL_INTERVAL_MS = 1500;
const MAX_POLL_DURATION_MS = 5 * 60 * 1000; // 5 minutes

function getApiBaseUrl(): string {
  const url = import.meta.env.VITE_API_URL?.trim();
  if (!url) {
    throw new Error(
      'API endpoint is not configured. Set VITE_API_URL in your environment.',
    );
  }
  return url.replace(/\/+$/, '');
}

export async function initJob(payload: InitJobRequest): Promise<InitJobResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/jobs/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => null);
    const message =
      errBody?.error?.message ?? `Failed to initialize job (${response.status}).`;
    throw new Error(message);
  }

  return (await response.json()) as InitJobResponse;
}

function uploadFileWithProgress(
  url: string,
  file: Blob,
  contentType: string,
  onProgress: (loadedBytes: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', contentType);

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException('Upload cancelled.', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(file.size);
        resolve();
      } else {
        reject(new Error(`Upload failed with HTTP ${xhr.status}.`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error while uploading file to storage.'));
    };

    xhr.send(file);
  });
}

export async function runUploadPipeline(params: {
  operation: InitJobRequest['operation'];
  files: File[];
  mimeTypes?: string[];
  options?: JobOptions;
  onUploadProgress: (percent: number) => void;
  onPhaseChange: (phase: 'initializing' | 'uploading' | 'starting' | 'processing') => void;
  signal?: AbortSignal;
}): Promise<string> {
  const {
    operation,
    files,
    mimeTypes,
    options,
    onUploadProgress,
    onPhaseChange,
    signal,
  } = params;

  onPhaseChange('initializing');
  const initResponse = await initJob({
    operation,
    files: files.map((file, idx) => ({
      name: file.name,
      mimeType: mimeTypes?.[idx] ?? file.type,
      size: file.size,
    })),
    options,
  });

  onPhaseChange('uploading');
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const loadedPerFile = new Array<number>(files.length).fill(0);

  const reportProgress = () => {
    const loadedTotal = loadedPerFile.reduce((sum, b) => sum + b, 0);
    const pct = totalBytes > 0 ? Math.min(100, Math.round((loadedTotal / totalBytes) * 100)) : 100;
    onUploadProgress(pct);
  };

  await Promise.all(
    initResponse.uploads.map((target, idx) =>
      uploadFileWithProgress(
        target.uploadUrl,
        files[idx],
        target.mimeType,
        (loaded) => {
          loadedPerFile[idx] = loaded;
          reportProgress();
        },
        signal,
      ),
    ),
  );

  // Upload manifest.json LAST to trigger Worker Lambda
  onPhaseChange('starting');
  const manifest: JobManifest = {
    jobId: initResponse.jobId,
    operation,
    files: initResponse.uploads.map((u) => ({
      key: u.key,
      originalName: u.originalName,
      mimeType: u.mimeType,
    })),
    options,
  };

  const manifestBlob = new Blob([JSON.stringify(manifest)], {
    type: 'application/json',
  });

  await uploadFileWithProgress(
    initResponse.manifestUploadUrl,
    manifestBlob,
    'application/json',
    () => undefined,
    signal,
  );

  onPhaseChange('processing');
  return initResponse.jobId;
}

export async function getJobStatus(jobId: string): Promise<JobStatusResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => null);
    const message =
      errBody?.error?.message ?? `Failed to check job status (${response.status}).`;
    throw new Error(message);
  }

  return (await response.json()) as JobStatusResponse;
}

export async function pollJobUntilComplete(
  jobId: string,
  signal?: AbortSignal,
): Promise<JobStatusResponse> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < MAX_POLL_DURATION_MS) {
    if (signal?.aborted) {
      throw new DOMException('Polling cancelled.', 'AbortError');
    }

    const status = await getJobStatus(jobId);
    if (status.status === 'COMPLETED' || status.status === 'FAILED') {
      return status;
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, POLL_INTERVAL_MS);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new DOMException('Polling cancelled.', 'AbortError'));
        },
        { once: true },
      );
    });
  }

  throw new Error(
    'Processing timed out after 5 minutes. Please try again with smaller files.',
  );
}

export function triggerDownload(url: string, fileName?: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (fileName) {
    anchor.download = fileName;
  }
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
