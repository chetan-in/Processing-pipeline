import { createWriteStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import archiver from 'archiver';
import { PDFDocument } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import type { ImageOutputFormat, JobManifest } from '../../../types/job';
import type { JobWorkspace } from './workspace';

export class JobProcessingError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'JobProcessingError';
  }
}

export interface ProcessResult {
  filePath: string;
  outputFileName: string;
  downloadFileName: string;
  contentType: string;
}

const MAX_OUTPUT_STEM_LENGTH = 80;

function sanitizeNameStem(rawName: string): string {
  const withoutExt = rawName.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .normalize('NFKD')
    .replace(/[^\w\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'file';
}

export function buildOutputFileName(
  originalNames: string[],
  ext: string,
  actionSuffix: string,
): string {
  const suffix = sanitizeNameStem(actionSuffix);
  const stems = originalNames.map(sanitizeNameStem);
  if (stems.length === 0) {
    return `${suffix}.${ext}`;
  }

  // Reserve room for "_<action>" so the final stem stays within MAX_OUTPUT_STEM_LENGTH
  const reserved = suffix ? suffix.length + 1 : 0;
  const maxBaseLength = Math.max(12, MAX_OUTPUT_STEM_LENGTH - reserved);

  let combined = stems.join('_');
  if (combined.length > maxBaseLength) {
    const separators = Math.max(0, stems.length - 1);
    const perFileBudget = Math.max(
      3,
      Math.floor((maxBaseLength - separators) / stems.length),
    );
    const shortened = stems.map((stem) => {
      const slice = stem.slice(0, perFileBudget).replace(/_+$/g, '');
      return slice || 'f';
    });
    combined = shortened
      .join('_')
      .slice(0, maxBaseLength)
      .replace(/_+$/g, '');
  }

  const base = combined || 'result';
  return suffix ? `${base}_${suffix}.${ext}` : `${base}.${ext}`;
}

function getExtensionForMime(mimeType: string): 'jpg' | 'png' | 'webp' {
  switch (mimeType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

type ResolvedImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'tiff' | 'gif';

function getMimeForFormat(format: ResolvedImageFormat): {
  ext: string;
  contentType: string;
} {
  switch (format) {
    case 'png':
      return { ext: 'png', contentType: 'image/png' };
    case 'webp':
      return { ext: 'webp', contentType: 'image/webp' };
    case 'avif':
      return { ext: 'avif', contentType: 'image/avif' };
    case 'tiff':
      return { ext: 'tiff', contentType: 'image/tiff' };
    case 'gif':
      return { ext: 'gif', contentType: 'image/gif' };
    case 'jpeg':
    default:
      return { ext: 'jpg', contentType: 'image/jpeg' };
  }
}

function resolveTargetFormat(
  mimeType: string,
  requested: ImageOutputFormat | undefined,
): ResolvedImageFormat {
  if (requested && requested !== 'original') {
    return requested;
  }
  const ext = getExtensionForMime(mimeType);
  return ext === 'jpg' ? 'jpeg' : ext;
}

export async function processMergePdf(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const mergedPdf = await PDFDocument.create();

  for (let i = 0; i < localPaths.length; i++) {
    const filePath = localPaths[i];
    const originalName = manifest.files[i]?.originalName ?? `file-${i + 1}.pdf`;
    const bytes = await readFile(filePath);

    let sourcePdf: PDFDocument;
    try {
      sourcePdf = await PDFDocument.load(bytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes('encrypted')) {
        throw new JobProcessingError(
          'PDF_ENCRYPTED',
          `"${originalName}" is password-protected. Please unlock it and try again.`,
        );
      }
      throw new JobProcessingError(
        'INVALID_PDF',
        `"${originalName}" could not be read as a valid PDF file.`,
      );
    }

    const pages = await mergedPdf.copyPages(
      sourcePdf,
      sourcePdf.getPageIndices(),
    );
    for (const page of pages) {
      mergedPdf.addPage(page);
    }
  }

  const outputPath = workspace.filePath('result.pdf');
  const mergedBytes = await mergedPdf.save();
  await writeFile(outputPath, mergedBytes);

  return {
    filePath: outputPath,
    outputFileName: 'result.pdf',
    downloadFileName: buildOutputFileName(
      manifest.files.map((f) => f.originalName),
      'pdf',
      'merged',
    ),
    contentType: 'application/pdf',
  };
}

export async function processImagesToPdf(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < localPaths.length; i++) {
    const filePath = localPaths[i];
    const fileMeta = manifest.files[i];
    const originalName = fileMeta?.originalName ?? `image-${i + 1}`;
    const mimeType = fileMeta?.mimeType ?? 'image/jpeg';

    let embeddedImage;
    try {
      if (mimeType === 'image/jpeg') {
        const normalizedJpeg = await sharp(filePath).rotate().jpeg({ quality: 92 }).toBuffer();
        embeddedImage = await pdfDoc.embedJpg(normalizedJpeg);
      } else {
        // Convert PNG/WebP (and honor EXIF orientation) to PNG for reliable pdf-lib embedding
        const normalizedPng = await sharp(filePath).rotate().png().toBuffer();
        embeddedImage = await pdfDoc.embedPng(normalizedPng);
      }
    } catch {
      throw new JobProcessingError(
        'INVALID_IMAGE',
        `"${originalName}" could not be decoded as a valid image.`,
      );
    }

    const page = pdfDoc.addPage([embeddedImage.width, embeddedImage.height]);
    page.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: embeddedImage.width,
      height: embeddedImage.height,
    });
  }

  const outputPath = workspace.filePath('result.pdf');
  const pdfBytes = await pdfDoc.save();
  await writeFile(outputPath, pdfBytes);

  return {
    filePath: outputPath,
    outputFileName: 'result.pdf',
    downloadFileName: buildOutputFileName(
      manifest.files.map((f) => f.originalName),
      'pdf',
      'converted-to-pdf',
    ),
    contentType: 'application/pdf',
  };
}

async function compressSingleImage(
  inputPath: string,
  outputPath: string,
  targetFormat: ResolvedImageFormat,
  quality: number,
  originalName: string,
): Promise<void> {
  try {
    const pipeline = sharp(inputPath).rotate();

    switch (targetFormat) {
      case 'jpeg':
        await pipeline.jpeg({ quality, mozjpeg: true }).toFile(outputPath);
        break;
      case 'png':
        await pipeline
          .png({
            quality,
            compressionLevel: 9,
            palette: quality < 95,
          })
          .toFile(outputPath);
        break;
      case 'webp':
        await pipeline.webp({ quality }).toFile(outputPath);
        break;
      case 'avif':
        await pipeline.avif({ quality, effort: 4 }).toFile(outputPath);
        break;
      case 'tiff':
        await pipeline
          .tiff({
            quality,
            compression: quality >= 98 ? 'deflate' : 'jpeg',
          })
          .toFile(outputPath);
        break;
      case 'gif': {
        const colours = Math.max(2, Math.min(256, Math.round((quality / 100) * 256)));
        await pipeline.gif({ colours }).toFile(outputPath);
        break;
      }
    }
  } catch {
    throw new JobProcessingError(
      'IMAGE_COMPRESSION_FAILED',
      `Failed to compress "${originalName}". Ensure it is a valid image file.`,
    );
  }
}

function makeUniqueName(desired: string, used: Set<string>): string {
  if (!used.has(desired)) {
    used.add(desired);
    return desired;
  }
  const ext = extname(desired);
  const stem = basename(desired, ext);
  let counter = 2;
  while (used.has(`${stem}-${counter}${ext}`)) {
    counter++;
  }
  const unique = `${stem}-${counter}${ext}`;
  used.add(unique);
  return unique;
}

async function createZipFromFiles(
  entries: Array<{ path: string; name: string }>,
  zipPath: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    output.on('close', () => resolve());
    output.on('error', reject);
    archive.on('error', reject);

    archive.pipe(output);
    for (const entry of entries) {
      archive.file(entry.path, { name: entry.name });
    }
    void archive.finalize();
  });
}

export async function processCompressImages(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const quality = Math.min(100, Math.max(10, Math.round(manifest.options?.quality ?? 80)));
  const requestedFormat = manifest.options?.outputFormat ?? 'original';

  if (localPaths.length === 1) {
    const fileMeta = manifest.files[0];
    const targetFormat = resolveTargetFormat(fileMeta.mimeType, requestedFormat);
    const { ext, contentType } = getMimeForFormat(targetFormat);
    const outputFileName = `result.${ext}`;
    const outputPath = workspace.filePath(outputFileName);

    await compressSingleImage(
      localPaths[0],
      outputPath,
      targetFormat,
      quality,
      fileMeta.originalName,
    );

    return {
      filePath: outputPath,
      outputFileName,
      downloadFileName: buildOutputFileName(
        [fileMeta.originalName],
        ext,
        'compressed',
      ),
      contentType,
    };
  }

  const usedNames = new Set<string>();
  const zipEntries: Array<{ path: string; name: string }> = [];

  for (let i = 0; i < localPaths.length; i++) {
    const fileMeta = manifest.files[i];
    const targetFormat = resolveTargetFormat(fileMeta.mimeType, requestedFormat);
    const { ext } = getMimeForFormat(targetFormat);
    const baseStem = basename(fileMeta.originalName, extname(fileMeta.originalName));
    const entryName = makeUniqueName(`${baseStem}.${ext}`, usedNames);
    const tempOutPath = workspace.filePath(`compressed-${i}.${ext}`);

    await compressSingleImage(
      localPaths[i],
      tempOutPath,
      targetFormat,
      quality,
      fileMeta.originalName,
    );

    zipEntries.push({ path: tempOutPath, name: entryName });
  }

  const zipPath = workspace.filePath('result.zip');
  await createZipFromFiles(zipEntries, zipPath);

  return {
    filePath: zipPath,
    outputFileName: 'result.zip',
    downloadFileName: buildOutputFileName(
      manifest.files.map((f) => f.originalName),
      'zip',
      'compressed',
    ),
    contentType: 'application/zip',
  };
}

export async function processRecoverPdf(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const filePath = localPaths[0];
  const originalName = manifest.files[0]?.originalName ?? 'document.pdf';
  const bytes = await readFile(filePath);

  let sourcePdf: PDFDocument;
  try {
    sourcePdf = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
      updateMetadata: false,
    });
  } catch {
    throw new JobProcessingError(
      'PDF_UNRECOVERABLE',
      `"${originalName}" is too severely damaged to parse and recover.`,
    );
  }

  const pageCount = sourcePdf.getPageCount();
  if (pageCount === 0) {
    throw new JobProcessingError(
      'PDF_UNRECOVERABLE',
      `"${originalName}" contains no readable pages to recover.`,
    );
  }

  const recoveredPdf = await PDFDocument.create();
  let recoveredCount = 0;

  for (let i = 0; i < pageCount; i++) {
    try {
      const [copiedPage] = await recoveredPdf.copyPages(sourcePdf, [i]);
      recoveredPdf.addPage(copiedPage);
      recoveredCount++;
    } catch (err) {
      console.warn(
        `Skipping unreadable page ${i + 1} in "${originalName}":`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  if (recoveredCount === 0) {
    throw new JobProcessingError(
      'PDF_UNRECOVERABLE',
      `No surviving pages could be extracted from "${originalName}".`,
    );
  }

  const outputPath = workspace.filePath('result.pdf');
  const recoveredBytes = await recoveredPdf.save();
  await writeFile(outputPath, recoveredBytes);

  return {
    filePath: outputPath,
    outputFileName: 'result.pdf',
    downloadFileName: buildOutputFileName([originalName], 'pdf', 'recovered'),
    contentType: 'application/pdf',
  };
}

export async function processProtectPdf(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const password = manifest.options?.password;
  if (!password) {
    throw new JobProcessingError(
      'PASSWORD_REQUIRED',
      'A password is required to protect this PDF.',
    );
  }

  const filePath = localPaths[0];
  const originalName = manifest.files[0]?.originalName ?? 'document.pdf';
  const bytes = await readFile(filePath);

  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(bytes);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.toLowerCase().includes('encrypted')) {
      throw new JobProcessingError(
        'PDF_ENCRYPTED',
        `"${originalName}" is already password-protected. Unlock it first.`,
      );
    }
    throw new JobProcessingError(
      'INVALID_PDF',
      `"${originalName}" could not be read as a valid PDF file.`,
    );
  }

  await pdfDoc.encrypt({
    userPassword: password,
    ownerPassword: password,
    permissions: {
      printing: 'highResolution',
      modifying: false,
      copying: false,
      annotating: false,
    },
  });

  const outputPath = workspace.filePath('result.pdf');
  const protectedBytes = await pdfDoc.save();
  await writeFile(outputPath, protectedBytes);

  return {
    filePath: outputPath,
    outputFileName: 'result.pdf',
    downloadFileName: buildOutputFileName([originalName], 'pdf', 'protected'),
    contentType: 'application/pdf',
  };
}

export async function processUnlockPdf(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const password = manifest.options?.password ?? '';
  const filePath = localPaths[0];
  const originalName = manifest.files[0]?.originalName ?? 'document.pdf';
  const bytes = await readFile(filePath);

  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(bytes, { password });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (
      message.toLowerCase().includes('password') ||
      message.toLowerCase().includes('encrypted') ||
      message.toLowerCase().includes('decrypt')
    ) {
      throw new JobProcessingError(
        'INVALID_PASSWORD',
        `Incorrect password for "${originalName}". Please check and try again.`,
      );
    }
    throw new JobProcessingError(
      'INVALID_PDF',
      `"${originalName}" could not be read as a valid PDF file.`,
    );
  }

  // Copy decrypted pages into a fresh document so the /Encrypt dictionary is fully removed
  const unlockedPdf = await PDFDocument.create();
  const pages = await unlockedPdf.copyPages(pdfDoc, pdfDoc.getPageIndices());
  for (const page of pages) {
    unlockedPdf.addPage(page);
  }

  const outputPath = workspace.filePath('result.pdf');
  const unlockedBytes = await unlockedPdf.save();
  await writeFile(outputPath, unlockedBytes);

  return {
    filePath: outputPath,
    outputFileName: 'result.pdf',
    downloadFileName: buildOutputFileName([originalName], 'pdf', 'unlocked'),
    contentType: 'application/pdf',
  };
}

// Deterministic Layer-A invisible Unicode / steganographic watermark stripper
const INVISIBLE_UNICODE_REGEX =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\p{Cf}|[\u{E0000}-\u{E007F}]/gu;

const EXOTIC_SPACE_REGEX =
  /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

export function stripInvisibleUnicode(text: string): {
  cleaned: string;
  removedCount: number;
} {
  let removedCount = 0;

  const withoutInvisible = text.replace(INVISIBLE_UNICODE_REGEX, () => {
    removedCount++;
    return '';
  });

  const cleaned = withoutInvisible.replace(EXOTIC_SPACE_REGEX, () => {
    removedCount++;
    return ' ';
  });

  return { cleaned, removedCount };
}

export async function processCleanMetadata(
  localPaths: string[],
  manifest: JobManifest,
  workspace: JobWorkspace,
): Promise<ProcessResult> {
  const filePath = localPaths[0];
  const fileMeta = manifest.files[0];
  const originalName = fileMeta?.originalName ?? 'file';
  const mimeType = fileMeta?.mimeType ?? 'application/octet-stream';

  if (mimeType === 'text/plain' || mimeType === 'text/markdown') {
    const raw = await readFile(filePath, 'utf8');
    const { cleaned } = stripInvisibleUnicode(raw);
    const ext =
      mimeType === 'text/markdown' || originalName.toLowerCase().endsWith('.md')
        ? 'md'
        : 'txt';
    const outputFileName = `result.${ext}`;
    const outputPath = workspace.filePath(outputFileName);
    await writeFile(outputPath, cleaned, 'utf8');

    return {
      filePath: outputPath,
      outputFileName,
      downloadFileName: buildOutputFileName([originalName], ext, 'cleaned'),
      contentType: `${mimeType}; charset=utf-8`,
    };
  }

  if (mimeType === 'application/pdf') {
    const bytes = await readFile(filePath);
    let sourcePdf: PDFDocument;
    try {
      sourcePdf = await PDFDocument.load(bytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes('encrypted')) {
        throw new JobProcessingError(
          'PDF_ENCRYPTED',
          `"${originalName}" is password-protected. Unlock it before cleaning metadata.`,
        );
      }
      throw new JobProcessingError(
        'INVALID_PDF',
        `"${originalName}" could not be read as a valid PDF file.`,
      );
    }

    // Rebuilding into a fresh document strips XMP metadata streams and legacy Info entries
    const cleanPdf = await PDFDocument.create({ updateMetadata: false });
    const pages = await cleanPdf.copyPages(sourcePdf, sourcePdf.getPageIndices());
    for (const page of pages) {
      cleanPdf.addPage(page);
    }
    cleanPdf.setTitle('');
    cleanPdf.setAuthor('');
    cleanPdf.setSubject('');
    cleanPdf.setKeywords([]);
    cleanPdf.setProducer('');
    cleanPdf.setCreator('');

    const outputPath = workspace.filePath('result.pdf');
    await writeFile(outputPath, await cleanPdf.save());

    return {
      filePath: outputPath,
      outputFileName: 'result.pdf',
      downloadFileName: buildOutputFileName([originalName], 'pdf', 'cleaned'),
      contentType: 'application/pdf',
    };
  }

  if (
    mimeType === 'image/jpeg' ||
    mimeType === 'image/png' ||
    mimeType === 'image/webp'
  ) {
    const targetFormat = resolveTargetFormat(mimeType, 'original');
    const { ext, contentType } = getMimeForFormat(targetFormat);
    const outputFileName = `result.${ext}`;
    const outputPath = workspace.filePath(outputFileName);

    try {
      // sharp strips EXIF, XMP, IPTC, GPS, and C2PA metadata by default when .keepMetadata() is omitted
      const pipeline = sharp(filePath).rotate();
      if (targetFormat === 'jpeg') {
        await pipeline.jpeg({ quality: 92, mozjpeg: true }).toFile(outputPath);
      } else if (targetFormat === 'png') {
        await pipeline.png({ compressionLevel: 9 }).toFile(outputPath);
      } else {
        await pipeline.webp({ quality: 92 }).toFile(outputPath);
      }
    } catch {
      throw new JobProcessingError(
        'INVALID_IMAGE',
        `"${originalName}" could not be decoded as a valid image.`,
      );
    }

    return {
      filePath: outputPath,
      outputFileName,
      downloadFileName: buildOutputFileName([originalName], ext, 'cleaned'),
      contentType,
    };
  }

  throw new JobProcessingError(
    'UNSUPPORTED_MIME_TYPE',
    `Unsupported file type "${mimeType}" for metadata cleaning.`,
  );
}
