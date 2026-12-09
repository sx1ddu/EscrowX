import multer from 'multer';
import cloudinary from '../config/cloudinary.js';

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

export async function uploadImages(files = [], options = {}) {
  if (!files || files.length === 0) return [];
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
