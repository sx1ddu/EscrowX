import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_FILE_SIZE,
  imageFileFilter,
  uploadImages,
  deleteImages,
} from '../../src/utils/upload.js';

describe('TC-CAT-01 Upload Utility', () => {
  it('allows only jpeg, png, and webp mime types and rejects pdf', () => {
    assert.deepEqual(ALLOWED_IMAGE_MIME_TYPES, ['image/jpeg', 'image/png', 'image/webp']);
    assert.equal(MAX_IMAGE_FILE_SIZE, 5 * 1024 * 1024);

    for (const mime of ALLOWED_IMAGE_MIME_TYPES) {
      let resultErr = null;
      let allowed = false;
      imageFileFilter({}, { mimetype: mime }, (err, ok) => {
        resultErr = err;
        allowed = ok;
      });
      assert.equal(resultErr, null);
      assert.equal(allowed, true);
    }

    let pdfErr = null;
    let pdfAllowed = true;
    imageFileFilter({}, { mimetype: 'application/pdf' }, (err, ok) => {
      pdfErr = err;
      pdfAllowed = ok;
    });
    assert.ok(pdfErr instanceof Error);
    assert.equal(pdfErr.statusCode, 400);
    assert.equal(pdfAllowed, false);
  });

  // Minimal buffers with real image signatures (magic bytes are verified).
  const png = (tag) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(tag.padEnd(8, '_'))]);

  it('rejects files whose bytes are not an image even if the client claims image/png (QA-38)', async () => {
    const { detectImageType } = await import('../../src/utils/upload.js');
    assert.equal(detectImageType(png('x')), 'image/png');
    assert.equal(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
    assert.equal(detectImageType(Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1')), 'image/webp');
    assert.equal(detectImageType(Buffer.from('<svg onload=alert(1)>')), null);
    let uploaderCalled = false;
    await assert.rejects(
      () =>
        uploadImages([{ buffer: Buffer.from('<html><script>x</script></html>'), originalname: 'cat.png', mimetype: 'image/png' }], {
          uploader: { upload_stream() { uploaderCalled = true; } },
        }),
      /not a valid JPEG, PNG or WEBP image/
    );
    assert.equal(uploaderCalled, false);
  });

  it('uploads buffers via upload_stream and cleans up already-uploaded images if a subsequent upload fails', async () => {
    const destroyed = [];
    let callCount = 0;
    const mockUploader = {
      upload_stream(options, cb) {
        callCount += 1;
        const stream = new PassThrough();
        const currentCall = callCount;
        stream.on('finish', () => {
          if (currentCall === 2) {
            return cb(new Error('Cloudinary upload failed'));
          }
          return cb(null, {
            secure_url: `https://res.cloudinary.com/demo/image/upload/v1/img_${currentCall}.jpg`,
            public_id: `escrowx/img_${currentCall}`,
          });
        });
        return stream;
      },
      async destroy(publicId) {
        destroyed.push(publicId);
        return { result: 'ok' };
      },
    };

    const okResult = await uploadImages(
      [{ buffer: png('img1') }],
      { folder: 'products/user1', uploader: mockUploader }
    );
    assert.equal(okResult.length, 1);
    assert.equal(okResult[0].publicId, 'escrowx/img_1');

    callCount = 0;
    await assert.rejects(
      () =>
        uploadImages(
          [{ buffer: png('a') }, { buffer: png('b') }],
          { folder: 'products/user1', uploader: mockUploader }
        ),
      /Cloudinary upload failed/
    );
    assert.deepEqual(destroyed, ['escrowx/img_1']);

    await deleteImages(['escrowx/img_9'], { uploader: mockUploader });
    assert.ok(destroyed.includes('escrowx/img_9'));
  });
});
