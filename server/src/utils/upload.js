import multer from 'multer';
import cloudinary from '../config/cloudinary.js';
import { AppError } from './errors.js';

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const storage = multer.memoryStorage();

export const imageFileFilter = (_req, file, cb) => {
  if (ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype)) {
    return cb(null, true);
  }
  const err = new Error('Unsupported file type. Only JPEG, PNG, and WEBP images are allowed.');
  err.statusCode = 400;
  err.code = 'VALIDATION_ERROR';
  return cb(err, false);
};

export const imageUpload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_FILE_SIZE },
  fileFilter: imageFileFilter,
});

function uploadSingleBuffer(buffer, { folder = 'escrowx', uploader = cloudinary.uploader } = {}) {
  return new Promise((resolve, reject) => {
    const stream = uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        transformation: [{ width: 1000, crop: 'limit' }],
      },
      (error, result) => {
        if (error) return reject(error);
        return resolve({
          url: result.secure_url || result.url,
          publicId: result.public_id,
        });
      }
    );
    stream.end(buffer);
  });
}

/**
 * Checks the file's leading bytes. The multipart Content-Type is chosen by the
 * client, so a renamed HTML/SVG/script file would pass the MIME filter alone.
 */
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export async function uploadImages(files = [], options = {}) {
  if (!files || files.length === 0) return [];
  for (const file of files) {
    if (!detectImageType(file.buffer)) {
      throw new AppError(400, 'VALIDATION_ERROR', `File "${file.originalname || 'upload'}" is not a valid JPEG, PNG or WEBP image.`);
    }
  }
  if (!options.uploader && !process.env.CLOUDINARY_CLOUD_NAME) {
    throw new AppError(503, 'IMAGE_UPLOAD_NOT_CONFIGURED', 'Image uploads are not configured on this server (Cloudinary).');
  }
  const baseFolder = process.env.CLOUDINARY_FOLDER || 'escrowx';
  const folder = options.folder ? `${baseFolder}/${options.folder}` : baseFolder;
  const uploaded = [];
  try {
    for (const file of files) {
      const result = await uploadSingleBuffer(file.buffer, { ...options, folder });
      uploaded.push(result);
    }
    return uploaded;
  } catch (err) {
    if (uploaded.length > 0) {
      await deleteImages(uploaded.map((u) => u.publicId), options);
    }
    throw err;
  }
}

export async function deleteImages(publicIds = [], { uploader = cloudinary.uploader } = {}) {
  if (!publicIds || publicIds.length === 0) return;
  await Promise.allSettled(
    publicIds.filter(Boolean).map((publicId) => uploader.destroy(publicId, { resource_type: 'image' }))
  );
}
