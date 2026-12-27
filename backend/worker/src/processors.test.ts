import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { PDFDocument } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import type { ImageOutputFormat, JobManifest } from '../../../types/job';
import {
  buildOutputFileName,
  JobProcessingError,
  processCompressImages,
  processImagesToPdf,
  processMergePdf,
  processProtectPdf,
  processRecoverPdf,
  processUnlockPdf,
} from './processors';
import { withJobWorkspace } from './workspace';

async function createSamplePdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([200, 200]);
  }
  return doc.save();
}

async function createSampleImage(
  format: 'jpeg' | 'png' | 'webp',
  width = 32,
  height = 32,
): Promise<Buffer> {
  const img = sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 37, g: 99, b: 235, alpha: 1 },
    },
  });
  return img.toFormat(format).toBuffer();
}

function makeManifest(
  jobId: string,
  operation: JobManifest['operation'],
  files: Array<{ originalName: string; mimeType: string }>,
  options?: JobManifest['options'],
): JobManifest {
  return {
    jobId,
    operation,
    files: files.map((f, idx) => ({
      key: `uploads/${jobId}/${String(idx + 1).padStart(3, '0')}-${f.originalName}`,
      originalName: f.originalName,
      mimeType: f.mimeType,
    })),
    options,
  };
}

describe('buildOutputFileName', () => {
  it('combines short names with underscores and action suffix', () => {
    assert.equal(
      buildOutputFileName(['report.pdf', 'appendix.pdf'], 'pdf', 'merged'),
      'report_appendix_merged.pdf',
    );
    assert.equal(
      buildOutputFileName(['sunset.png'], 'webp', 'compressed'),
      'sunset_compressed.webp',
    );
    assert.equal(
      buildOutputFileName(['p1.jpg', 'p2.png'], 'pdf', 'converted-to-pdf'),
      'p1_p2_converted-to-pdf.pdf',
    );
  });

  it('shortens long file names proportionally within 80-char stem', () => {
    const names = [
      'very_long_first_financial_report_2026_final_v2.pdf',
      'very_long_second_appendix_document_2026_final_v3.pdf',
      'very_long_third_summary_document_2026_final_v4.pdf',
      'very_long_fourth_closing_document_2026_final_v5.pdf',
    ];
    const result = buildOutputFileName(names, 'pdf', 'merged');
    const stem = result.replace(/\.pdf$/, '');
    assert.ok(stem.length <= 80, `stem too long: ${stem.length} (${stem})`);
    assert.ok(result.endsWith('_merged.pdf'));
    assert.ok(stem.includes('_'));
  });

  it('sanitizes special characters and handles empty array', () => {
    assert.equal(
      buildOutputFileName(['my file (1).pdf'], 'pdf', 'recovered'),
      'my_file_1_recovered.pdf',
    );
    assert.equal(buildOutputFileName([], 'pdf', 'merged'), 'merged.pdf');
  });
});

describe('withJobWorkspace', () => {
  it('cleans up temporary directory on success', async () => {
    let createdDir = '';
    await withJobWorkspace('test-ws-success', async (ws) => {
      createdDir = ws.dir;
      await writeFile(ws.filePath('hello.txt'), 'world');
      assert.equal(existsSync(createdDir), true);
    });
    assert.equal(existsSync(createdDir), false);
  });

  it('cleans up temporary directory even when an error is thrown', async () => {
    let createdDir = '';
    await assert.rejects(
      withJobWorkspace('test-ws-fail', async (ws) => {
        createdDir = ws.dir;
        await writeFile(ws.filePath('temp.bin'), 'data');
        throw new Error('boom');
      }),
      /boom/,
    );
    assert.equal(existsSync(createdDir), false);
  });
});

describe('processMergePdf', () => {
  it('merges multiple PDFs in order', async () => {
    await withJobWorkspace('test-merge-ok', async (ws) => {
      const p1 = ws.filePath('a.pdf');
      const p2 = ws.filePath('b.pdf');
      await writeFile(p1, await createSamplePdf(2));
      await writeFile(p2, await createSamplePdf(3));

      const manifest = makeManifest('test-merge-ok', 'merge-pdf', [
        { originalName: 'first.pdf', mimeType: 'application/pdf' },
        { originalName: 'second.pdf', mimeType: 'application/pdf' },
      ]);

      const result = await processMergePdf([p1, p2], manifest, ws);
      assert.equal(result.outputFileName, 'result.pdf');
      assert.equal(result.downloadFileName, 'first_second_merged.pdf');
      assert.equal(result.contentType, 'application/pdf');

      const merged = await PDFDocument.load(await readFile(result.filePath));
      assert.equal(merged.getPageCount(), 5);
    });
  });

  it('throws INVALID_PDF for corrupt PDF bytes', async () => {
    await withJobWorkspace('test-merge-corrupt', async (ws) => {
      const p1 = ws.filePath('bad.pdf');
      await writeFile(p1, 'not a real pdf');
      const manifest = makeManifest('test-merge-corrupt', 'merge-pdf', [
        { originalName: 'bad.pdf', mimeType: 'application/pdf' },
      ]);

      await assert.rejects(
        processMergePdf([p1], manifest, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'INVALID_PDF',
      );
    });
  });

  it('throws PDF_ENCRYPTED for password-protected PDF', async () => {
    await withJobWorkspace('test-merge-enc', async (ws) => {
      const doc = await PDFDocument.load(await createSamplePdf(1));
      await doc.encrypt({ userPassword: 'secret', ownerPassword: 'secret' });
      const p1 = ws.filePath('locked.pdf');
      await writeFile(p1, await doc.save());

      const manifest = makeManifest('test-merge-enc', 'merge-pdf', [
        { originalName: 'locked.pdf', mimeType: 'application/pdf' },
      ]);

      await assert.rejects(
        processMergePdf([p1], manifest, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'PDF_ENCRYPTED',
      );
    });
  });
});

describe('processImagesToPdf', () => {
  it('converts JPG, PNG, and WebP into a single multi-page PDF', async () => {
    await withJobWorkspace('test-img2pdf', async (ws) => {
      const jpgPath = ws.filePath('1.jpg');
      const pngPath = ws.filePath('2.png');
      const webpPath = ws.filePath('3.webp');
      await writeFile(jpgPath, await createSampleImage('jpeg'));
      await writeFile(pngPath, await createSampleImage('png'));
      await writeFile(webpPath, await createSampleImage('webp'));

      const manifest = makeManifest('test-img2pdf', 'images-to-pdf', [
        { originalName: 'one.jpg', mimeType: 'image/jpeg' },
        { originalName: 'two.png', mimeType: 'image/png' },
        { originalName: 'three.webp', mimeType: 'image/webp' },
      ]);

      const result = await processImagesToPdf(
        [jpgPath, pngPath, webpPath],
        manifest,
        ws,
      );
      assert.equal(result.outputFileName, 'result.pdf');
      assert.equal(result.downloadFileName, 'one_two_three_converted-to-pdf.pdf');

      const doc = await PDFDocument.load(await readFile(result.filePath));
      assert.equal(doc.getPageCount(), 3);
    });
  });

  it('throws INVALID_IMAGE for corrupted image bytes', async () => {
    await withJobWorkspace('test-img2pdf-bad', async (ws) => {
      const badPath = ws.filePath('corrupt.png');
      await writeFile(badPath, 'not-an-image');
      const manifest = makeManifest('test-img2pdf-bad', 'images-to-pdf', [
        { originalName: 'corrupt.png', mimeType: 'image/png' },
      ]);

      await assert.rejects(
        processImagesToPdf([badPath], manifest, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'INVALID_IMAGE',
      );
    });
  });
});

describe('processCompressImages', () => {
  it('compresses a single image into all supported output formats', async () => {
    const formats: Array<{ fmt: ImageOutputFormat; ext: string; mime: string }> = [
      { fmt: 'original', ext: 'png', mime: 'image/png' },
      { fmt: 'jpeg', ext: 'jpg', mime: 'image/jpeg' },
      { fmt: 'png', ext: 'png', mime: 'image/png' },
      { fmt: 'webp', ext: 'webp', mime: 'image/webp' },
      { fmt: 'avif', ext: 'avif', mime: 'image/avif' },
      { fmt: 'tiff', ext: 'tiff', mime: 'image/tiff' },
      { fmt: 'gif', ext: 'gif', mime: 'image/gif' },
    ];

    for (const { fmt, ext, mime } of formats) {
      await withJobWorkspace(`test-compress-${fmt}`, async (ws) => {
        const inputPath = ws.filePath('in.png');
        await writeFile(inputPath, await createSampleImage('png', 24, 24));
        const manifest = makeManifest(
          `test-compress-${fmt}`,
          'compress-image',
          [{ originalName: 'photo.png', mimeType: 'image/png' }],
          { quality: 75, outputFormat: fmt },
        );

        const result = await processCompressImages([inputPath], manifest, ws);
        assert.equal(result.outputFileName, `result.${ext}`);
        assert.equal(result.downloadFileName, `photo_compressed.${ext}`);
        assert.equal(result.contentType, mime);
        const bytes = await readFile(result.filePath);
        assert.ok(bytes.length > 0, `expected non-empty output for ${fmt}`);
      });
    }
  });

  it('packages multiple compressed images into a zip with deduplicated names', async () => {
    await withJobWorkspace('test-compress-zip', async (ws) => {
      const p1 = ws.filePath('a.png');
      const p2 = ws.filePath('b.png');
      await writeFile(p1, await createSampleImage('png'));
      await writeFile(p2, await createSampleImage('png'));

      const manifest = makeManifest(
        'test-compress-zip',
        'compress-image',
        [
          { originalName: 'dup.png', mimeType: 'image/png' },
          { originalName: 'dup.png', mimeType: 'image/png' },
        ],
        { quality: 70, outputFormat: 'webp' },
      );

      const result = await processCompressImages([p1, p2], manifest, ws);
      assert.equal(result.outputFileName, 'result.zip');
      assert.equal(result.downloadFileName, 'dup_dup_compressed.zip');
      assert.equal(result.contentType, 'application/zip');

      const zipBytes = await readFile(result.filePath);
      assert.ok(zipBytes.length > 22);
      // ZIP local file header magic bytes: PK\x03\x04
      assert.equal(zipBytes[0], 0x50);
      assert.equal(zipBytes[1], 0x4b);
    });
  });
});

describe('processRecoverPdf', () => {
  it('recovers readable pages into a clean PDF', async () => {
    await withJobWorkspace('test-recover-ok', async (ws) => {
      const p1 = ws.filePath('src.pdf');
      await writeFile(p1, await createSamplePdf(3));
      const manifest = makeManifest('test-recover-ok', 'recover-pdf', [
        { originalName: 'damaged.pdf', mimeType: 'application/pdf' },
      ]);

      const result = await processRecoverPdf([p1], manifest, ws);
      assert.equal(result.downloadFileName, 'damaged_recovered.pdf');
      const recovered = await PDFDocument.load(await readFile(result.filePath));
      assert.equal(recovered.getPageCount(), 3);
    });
  });

  it('throws PDF_UNRECOVERABLE for completely corrupt data', async () => {
    await withJobWorkspace('test-recover-bad', async (ws) => {
      const p1 = ws.filePath('garbage.pdf');
      await writeFile(p1, 'completely broken bytes');
      const manifest = makeManifest('test-recover-bad', 'recover-pdf', [
        { originalName: 'garbage.pdf', mimeType: 'application/pdf' },
      ]);

      await assert.rejects(
        processRecoverPdf([p1], manifest, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'PDF_UNRECOVERABLE',
      );
    });
  });
});

describe('processProtectPdf & processUnlockPdf', () => {
  it('encrypts with AES-256 and unlocks back to a readable unencrypted PDF', async () => {
    await withJobWorkspace('test-protect-unlock', async (ws) => {
      const srcPath = ws.filePath('plain.pdf');
      await writeFile(srcPath, await createSamplePdf(2));

      const protectManifest = makeManifest(
        'test-protect-unlock',
        'protect-pdf',
        [{ originalName: 'secret.pdf', mimeType: 'application/pdf' }],
        { password: 'MyStrongPassword123!' },
      );

      const protectedRes = await processProtectPdf(
        [srcPath],
        protectManifest,
        ws,
      );
      assert.equal(protectedRes.downloadFileName, 'secret_protected.pdf');

      // Opening without password should fail
      await assert.rejects(
        PDFDocument.load(await readFile(protectedRes.filePath)),
      );

      // Unlocking with wrong password should fail with INVALID_PASSWORD
      const wrongManifest = makeManifest(
        'test-protect-unlock',
        'unlock-pdf',
        [{ originalName: 'secret_protected.pdf', mimeType: 'application/pdf' }],
        { password: 'wrong-password' },
      );
      await assert.rejects(
        processUnlockPdf([protectedRes.filePath], wrongManifest, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'INVALID_PASSWORD',
      );

      // Unlocking with correct password succeeds and produces unencrypted PDF
      const unlockManifest = makeManifest(
        'test-protect-unlock',
        'unlock-pdf',
        [{ originalName: 'secret_protected.pdf', mimeType: 'application/pdf' }],
        { password: 'MyStrongPassword123!' },
      );
      const unlockedRes = await processUnlockPdf(
        [protectedRes.filePath],
        unlockManifest,
        ws,
      );
      assert.equal(
        unlockedRes.downloadFileName,
        'secret_protected_unlocked.pdf',
      );

      const reloaded = await PDFDocument.load(await readFile(unlockedRes.filePath));
      assert.equal(reloaded.getPageCount(), 2);
    });
  });

  it('rejects protecting an already-encrypted PDF and missing password', async () => {
    await withJobWorkspace('test-protect-errors', async (ws) => {
      const srcPath = ws.filePath('plain.pdf');
      await writeFile(srcPath, await createSamplePdf(1));

      const missingPwd = makeManifest('test-protect-errors', 'protect-pdf', [
        { originalName: 'plain.pdf', mimeType: 'application/pdf' },
      ]);
      await assert.rejects(
        processProtectPdf([srcPath], missingPwd, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'PASSWORD_REQUIRED',
      );

      const doc = await PDFDocument.load(await createSamplePdf(1));
      await doc.encrypt({ userPassword: 'abc', ownerPassword: 'abc' });
      const lockedPath = ws.filePath('locked.pdf');
      await writeFile(lockedPath, await doc.save());

      const alreadyLocked = makeManifest(
        'test-protect-errors',
        'protect-pdf',
        [{ originalName: 'locked.pdf', mimeType: 'application/pdf' }],
        { password: 'xyz' },
      );
      await assert.rejects(
        processProtectPdf([lockedPath], alreadyLocked, ws),
        (err: unknown) =>
          err instanceof JobProcessingError && err.code === 'PDF_ENCRYPTED',
      );
    });
  });
});
