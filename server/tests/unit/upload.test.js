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
      [{ buffer: Buffer.from('img1') }],
      { folder: 'products/user1', uploader: mockUploader }
    );
    assert.equal(okResult.length, 1);
    assert.equal(okResult[0].publicId, 'escrowx/img_1');

    callCount = 0;
    await assert.rejects(
      () =>
        uploadImages(
          [{ buffer: Buffer.from('a') }, { buffer: Buffer.from('b') }],
          { folder: 'products/user1', uploader: mockUploader }
        ),
      /Cloudinary upload failed/
    );
    assert.deepEqual(destroyed, ['escrowx/img_1']);

    await deleteImages(['escrowx/img_9'], { uploader: mockUploader });
    assert.ok(destroyed.includes('escrowx/img_9'));
  });
});
