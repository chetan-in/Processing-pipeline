import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JOB_LIMITS } from '../../../types/job';
import {
  isValidUuid,
  sanitizeFilename,
  validateInitJobRequest,
} from './validation';

describe('API validation helpers', () => {
  describe('isValidUuid', () => {
    it('accepts valid UUID v4 strings', () => {
      assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
      assert.equal(isValidUuid('C424E15F-867A-4B0F-A8FC-4E3BAAABF420'), true);
    });

    it('rejects non-v4 or malformed strings', () => {
      assert.equal(isValidUuid('not-a-uuid'), false);
      assert.equal(isValidUuid('550e8400-e29b-11d4-a716-446655440000'), false);
      assert.equal(isValidUuid(''), false);
    });
  });

  describe('sanitizeFilename', () => {
    it('strips paths, spaces, and unsafe characters', () => {
      assert.equal(sanitizeFilename('../../evil dir/my doc (1).pdf'), 'my-doc-_1_.pdf');
      assert.equal(sanitizeFilename('...hidden.png'), 'hidden.png');
      assert.equal(sanitizeFilename('   '), 'file');
    });

    it('caps very long filenames to 100 chars', () => {
      const longName = `${'a'.repeat(150)}.pdf`;
      assert.equal(sanitizeFilename(longName).length, 100);
    });
  });
});

describe('validateInitJobRequest', () => {
  it('rejects non-object bodies and unknown operations', () => {
    const nonObj = validateInitJobRequest(null);
    assert.equal(nonObj.ok, false);
    if (!nonObj.ok) assert.equal(nonObj.code, 'INVALID_BODY');

    const badOp = validateInitJobRequest({ operation: 'invalid', files: [] });
    assert.equal(badOp.ok, false);
    if (!badOp.ok) assert.equal(badOp.code, 'INVALID_OPERATION');
  });

  it('validates merge-pdf (min 2, max 10, PDF only, max 25 MB)', () => {
    const tooFew = validateInitJobRequest({
      operation: 'merge-pdf',
      files: [{ name: 'a.pdf', mimeType: 'application/pdf', size: 1000 }],
    });
    assert.equal(tooFew.ok, false);
    if (!tooFew.ok) assert.equal(tooFew.code, 'TOO_FEW_FILES');

    const tooMany = validateInitJobRequest({
      operation: 'merge-pdf',
      files: Array.from({ length: 11 }, (_, i) => ({
        name: `f${i}.pdf`,
        mimeType: 'application/pdf',
        size: 1000,
      })),
    });
    assert.equal(tooMany.ok, false);
    if (!tooMany.ok) assert.equal(tooMany.code, 'TOO_MANY_FILES');

    const badMime = validateInitJobRequest({
      operation: 'merge-pdf',
      files: [
        { name: 'a.pdf', mimeType: 'application/pdf', size: 1000 },
        { name: 'b.png', mimeType: 'image/png', size: 1000 },
      ],
    });
    assert.equal(badMime.ok, false);
    if (!badMime.ok) assert.equal(badMime.code, 'UNSUPPORTED_MIME_TYPE');

    const oversized = validateInitJobRequest({
      operation: 'merge-pdf',
      files: [
        {
          name: 'big.pdf',
          mimeType: 'application/pdf',
          size: JOB_LIMITS.MAX_FILE_SIZE_BYTES + 1,
        },
        { name: 'b.pdf', mimeType: 'application/pdf', size: 1000 },
      ],
    });
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.code, 'FILE_TOO_LARGE');

    const ok = validateInitJobRequest({
      operation: 'merge-pdf',
      files: [
        { name: 'a.pdf', mimeType: 'application/pdf', size: 1000 },
        { name: 'b.pdf', mimeType: 'application/pdf', size: 2000 },
      ],
    });
    assert.equal(ok.ok, true);
  });

  it('validates images-to-pdf accepts jpg, png, webp and rejects pdf', () => {
    const ok = validateInitJobRequest({
      operation: 'images-to-pdf',
      files: [
        { name: '1.jpg', mimeType: 'image/jpeg', size: 100 },
        { name: '2.png', mimeType: 'image/png', size: 100 },
        { name: '3.webp', mimeType: 'image/webp', size: 100 },
      ],
    });
    assert.equal(ok.ok, true);

    const bad = validateInitJobRequest({
      operation: 'images-to-pdf',
      files: [{ name: 'doc.pdf', mimeType: 'application/pdf', size: 100 }],
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.code, 'UNSUPPORTED_MIME_TYPE');
  });

  it('validates compress-image quality range and all 7 output formats', () => {
    for (const fmt of [
      'original',
      'jpeg',
      'png',
      'webp',
      'avif',
      'tiff',
      'gif',
    ] as const) {
      const res = validateInitJobRequest({
        operation: 'compress-image',
        files: [{ name: 'photo.png', mimeType: 'image/png', size: 500 }],
        options: { quality: 75, outputFormat: fmt },
      });
      assert.equal(res.ok, true, `expected format "${fmt}" to be valid`);
    }

    const badQuality = validateInitJobRequest({
      operation: 'compress-image',
      files: [{ name: 'photo.png', mimeType: 'image/png', size: 500 }],
      options: { quality: 5 },
    });
    assert.equal(badQuality.ok, false);
    if (!badQuality.ok) assert.equal(badQuality.code, 'INVALID_QUALITY');

    const badFormat = validateInitJobRequest({
      operation: 'compress-image',
      files: [{ name: 'photo.png', mimeType: 'image/png', size: 500 }],
      options: { outputFormat: 'bmp' },
    });
    assert.equal(badFormat.ok, false);
    if (!badFormat.ok) assert.equal(badFormat.code, 'INVALID_OUTPUT_FORMAT');
  });

  it('validates recover-pdf max 1 file', () => {
    const ok = validateInitJobRequest({
      operation: 'recover-pdf',
      files: [{ name: 'broken.pdf', mimeType: 'application/pdf', size: 1000 }],
    });
    assert.equal(ok.ok, true);

    const tooMany = validateInitJobRequest({
      operation: 'recover-pdf',
      files: [
        { name: 'a.pdf', mimeType: 'application/pdf', size: 1000 },
        { name: 'b.pdf', mimeType: 'application/pdf', size: 1000 },
      ],
    });
    assert.equal(tooMany.ok, false);
    if (!tooMany.ok) assert.equal(tooMany.code, 'TOO_MANY_FILES');
  });

  it('validates protect-pdf requires password and unlock-pdf allows blank password', () => {
    const missingPwd = validateInitJobRequest({
      operation: 'protect-pdf',
      files: [{ name: 'doc.pdf', mimeType: 'application/pdf', size: 1000 }],
    });
    assert.equal(missingPwd.ok, false);
    if (!missingPwd.ok) assert.equal(missingPwd.code, 'PASSWORD_REQUIRED');

    const tooLongPwd = validateInitJobRequest({
      operation: 'protect-pdf',
      files: [{ name: 'doc.pdf', mimeType: 'application/pdf', size: 1000 }],
      options: { password: 'p'.repeat(129) },
    });
    assert.equal(tooLongPwd.ok, false);
    if (!tooLongPwd.ok) assert.equal(tooLongPwd.code, 'INVALID_PASSWORD');

    const protectOk = validateInitJobRequest({
      operation: 'protect-pdf',
      files: [{ name: 'doc.pdf', mimeType: 'application/pdf', size: 1000 }],
      options: { password: 'strong-password' },
    });
    assert.equal(protectOk.ok, true);

    const unlockBlankOk = validateInitJobRequest({
      operation: 'unlock-pdf',
      files: [{ name: 'doc.pdf', mimeType: 'application/pdf', size: 1000 }],
      options: { password: '' },
    });
    assert.equal(unlockBlankOk.ok, true);
  });

  it('validates clean-metadata accepts pdf, images, txt, and md (max 1 file)', () => {
    for (const entry of [
      { name: 'doc.pdf', mimeType: 'application/pdf', size: 1000 },
      { name: 'a.jpg', mimeType: 'image/jpeg', size: 1000 },
      { name: 'b.png', mimeType: 'image/png', size: 1000 },
      { name: 'c.webp', mimeType: 'image/webp', size: 1000 },
      { name: 'note.txt', mimeType: 'text/plain', size: 1000 },
      { name: 'readme.md', mimeType: 'text/markdown', size: 1000 },
    ]) {
      const res = validateInitJobRequest({
        operation: 'clean-metadata',
        files: [entry],
      });
      assert.equal(res.ok, true, `expected ${entry.name} to be valid`);
    }

    const tooMany = validateInitJobRequest({
      operation: 'clean-metadata',
      files: [
        { name: 'a.txt', mimeType: 'text/plain', size: 100 },
        { name: 'b.txt', mimeType: 'text/plain', size: 100 },
      ],
    });
    assert.equal(tooMany.ok, false);
    if (!tooMany.ok) assert.equal(tooMany.code, 'TOO_MANY_FILES');
  });

  it('validates remove-watermark requires image + PNG mask and valid inpaint options', () => {
    const ok = validateInitJobRequest({
      operation: 'remove-watermark',
      files: [
        { name: 'photo.jpg', mimeType: 'image/jpeg', size: 2048 },
        { name: 'mask.png', mimeType: 'image/png', size: 512 },
      ],
      options: { inpaintMethod: 'telea', inpaintRadius: 5 },
    });
    assert.equal(ok.ok, true);

    const onlyOne = validateInitJobRequest({
      operation: 'remove-watermark',
      files: [{ name: 'photo.jpg', mimeType: 'image/jpeg', size: 2048 }],
    });
    assert.equal(onlyOne.ok, false);
    if (!onlyOne.ok) assert.equal(onlyOne.code, 'TOO_FEW_FILES');

    const badMask = validateInitJobRequest({
      operation: 'remove-watermark',
      files: [
        { name: 'photo.jpg', mimeType: 'image/jpeg', size: 2048 },
        { name: 'mask.jpg', mimeType: 'image/jpeg', size: 512 },
      ],
    });
    assert.equal(badMask.ok, false);
    if (!badMask.ok) assert.equal(badMask.code, 'INVALID_MASK_TYPE');

    const badMethod = validateInitJobRequest({
      operation: 'remove-watermark',
      files: [
        { name: 'photo.jpg', mimeType: 'image/jpeg', size: 2048 },
        { name: 'mask.png', mimeType: 'image/png', size: 512 },
      ],
      options: { inpaintMethod: 'magic' },
    });
    assert.equal(badMethod.ok, false);
    if (!badMethod.ok) assert.equal(badMethod.code, 'INVALID_INPAINT_METHOD');

    const badRadius = validateInitJobRequest({
      operation: 'remove-watermark',
      files: [
        { name: 'photo.jpg', mimeType: 'image/jpeg', size: 2048 },
        { name: 'mask.png', mimeType: 'image/png', size: 512 },
      ],
      options: { inpaintRadius: 99 },
    });
    assert.equal(badRadius.ok, false);
    if (!badRadius.ok) assert.equal(badRadius.code, 'INVALID_INPAINT_RADIUS');
  });
});
