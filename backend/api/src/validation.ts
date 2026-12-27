import {
  ALLOWED_MIME_TYPES,
  type ImageOutputFormat,
  type InitJobRequest,
  type InpaintMethod,
  JOB_LIMITS,
  type JobOperation,
  MAX_FILES_BY_OPERATION,
  MIN_FILES_BY_OPERATION,
} from '../../../types/job';

const VALID_OPERATIONS = new Set<JobOperation>([
  'merge-pdf',
  'images-to-pdf',
  'compress-image',
  'recover-pdf',
  'protect-pdf',
  'unlock-pdf',
  'clean-metadata',
  'remove-watermark',
]);

const VALID_INPAINT_METHODS = new Set<InpaintMethod>(['telea', 'ns']);

const VALID_OUTPUT_FORMATS = new Set<ImageOutputFormat>([
  'original',
  'jpeg',
  'png',
  'webp',
  'avif',
  'tiff',
  'gif',
]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function sanitizeFilename(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'file';
  const cleaned = base
    .normalize('NFKD')
    .replace(/[^\w.\- ]+/g, '_')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/_+/g, '_')
    .replace(/^\.+/, '');

  if (!cleaned) {
    return 'file';
  }

  return cleaned.length > 100 ? cleaned.slice(-100) : cleaned;
}

export interface ValidationResult {
  ok: true;
  data: InitJobRequest;
}

export interface ValidationError {
  ok: false;
  code: string;
  message: string;
}

export function validateInitJobRequest(
  payload: unknown,
): ValidationResult | ValidationError {
  if (!payload || typeof payload !== 'object') {
    return {
      ok: false,
      code: 'INVALID_BODY',
      message: 'Request body must be a JSON object.',
    };
  }

  const body = payload as Record<string, unknown>;
  const operation = body.operation as JobOperation;

  if (!VALID_OPERATIONS.has(operation)) {
    return {
      ok: false,
      code: 'INVALID_OPERATION',
      message:
        'Operation must be one of: merge-pdf, images-to-pdf, compress-image, recover-pdf, protect-pdf, unlock-pdf, clean-metadata, remove-watermark.',
    };
  }

  if (!Array.isArray(body.files)) {
    return {
      ok: false,
      code: 'INVALID_FILES',
      message: 'files must be an array.',
    };
  }

  const minFiles = MIN_FILES_BY_OPERATION[operation];
  if (body.files.length < minFiles) {
    return {
      ok: false,
      code: 'TOO_FEW_FILES',
      message: `Operation "${operation}" requires at least ${minFiles} file(s).`,
    };
  }

  const maxFiles = MAX_FILES_BY_OPERATION[operation];
  if (body.files.length > maxFiles) {
    return {
      ok: false,
      code: 'TOO_MANY_FILES',
      message: `Maximum of ${maxFiles} file(s) allowed for ${operation}.`,
    };
  }

  const allowedTypes = new Set<string>(ALLOWED_MIME_TYPES[operation]);
  const validatedFiles: InitJobRequest['files'] = [];

  for (let i = 0; i < body.files.length; i++) {
    const file = body.files[i];
    if (!file || typeof file !== 'object') {
      return {
        ok: false,
        code: 'INVALID_FILE_ENTRY',
        message: `File entry at index ${i} is invalid.`,
      };
    }

    const { name, mimeType, size } = file as Record<string, unknown>;

    if (typeof name !== 'string' || !name.trim()) {
      return {
        ok: false,
        code: 'INVALID_FILE_NAME',
        message: `File at index ${i} is missing a valid name.`,
      };
    }

    if (typeof mimeType !== 'string' || !allowedTypes.has(mimeType)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_MIME_TYPE',
        message: `File "${name}" has unsupported type "${String(mimeType)}" for ${operation}.`,
      };
    }

    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      return {
        ok: false,
        code: 'INVALID_FILE_SIZE',
        message: `File "${name}" must have a positive byte size.`,
      };
    }

    if (size > JOB_LIMITS.MAX_FILE_SIZE_BYTES) {
      return {
        ok: false,
        code: 'FILE_TOO_LARGE',
        message: `File "${name}" exceeds the ${JOB_LIMITS.MAX_FILE_SIZE_LABEL} limit.`,
      };
    }

    validatedFiles.push({
      name: name.trim(),
      mimeType,
      size,
    });
  }

  let validatedOptions: InitJobRequest['options'];
  if (body.options !== undefined) {
    if (!body.options || typeof body.options !== 'object') {
      return {
        ok: false,
        code: 'INVALID_OPTIONS',
        message: 'options must be an object.',
      };
    }

    const rawOpts = body.options as Record<string, unknown>;
    validatedOptions = {};

    if (rawOpts.quality !== undefined) {
      if (
        typeof rawOpts.quality !== 'number' ||
        !Number.isFinite(rawOpts.quality) ||
        rawOpts.quality < 10 ||
        rawOpts.quality > 100
      ) {
        return {
          ok: false,
          code: 'INVALID_QUALITY',
          message: 'options.quality must be a number between 10 and 100.',
        };
      }
      validatedOptions.quality = Math.round(rawOpts.quality);
    }

    if (rawOpts.outputFormat !== undefined) {
      const fmt = rawOpts.outputFormat as ImageOutputFormat;
      if (!VALID_OUTPUT_FORMATS.has(fmt)) {
        return {
          ok: false,
          code: 'INVALID_OUTPUT_FORMAT',
          message:
            'options.outputFormat must be one of: original, jpeg, png, webp, avif, tiff, gif.',
        };
      }
      validatedOptions.outputFormat = fmt;
    }

    if (rawOpts.password !== undefined) {
      if (typeof rawOpts.password !== 'string' || rawOpts.password.length > 128) {
        return {
          ok: false,
          code: 'INVALID_PASSWORD',
          message: 'options.password must be a string up to 128 characters.',
        };
      }
      validatedOptions.password = rawOpts.password;
    }

    if (rawOpts.inpaintMethod !== undefined) {
      const method = rawOpts.inpaintMethod as InpaintMethod;
      if (!VALID_INPAINT_METHODS.has(method)) {
        return {
          ok: false,
          code: 'INVALID_INPAINT_METHOD',
          message: 'options.inpaintMethod must be one of: telea, ns.',
        };
      }
      validatedOptions.inpaintMethod = method;
    }

    if (rawOpts.inpaintRadius !== undefined) {
      if (
        typeof rawOpts.inpaintRadius !== 'number' ||
        !Number.isFinite(rawOpts.inpaintRadius) ||
        rawOpts.inpaintRadius < 1 ||
        rawOpts.inpaintRadius > 15
      ) {
        return {
          ok: false,
          code: 'INVALID_INPAINT_RADIUS',
          message: 'options.inpaintRadius must be a number between 1 and 15.',
        };
      }
      validatedOptions.inpaintRadius = Math.round(rawOpts.inpaintRadius);
    }
  }

  if (operation === 'remove-watermark' && validatedFiles[1]?.mimeType !== 'image/png') {
    return {
      ok: false,
      code: 'INVALID_MASK_TYPE',
      message: 'The watermark mask (second file) must be a PNG image.',
    };
  }

  if (operation === 'protect-pdf' && !validatedOptions?.password) {
    return {
      ok: false,
      code: 'PASSWORD_REQUIRED',
      message: 'A password is required to protect a PDF.',
    };
  }

  return {
    ok: true,
    data: {
      operation,
      files: validatedFiles,
      options: validatedOptions,
    },
  };
}
