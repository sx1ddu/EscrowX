import * as UserService from '../services/user.service.js';
import { uploadImages, deleteImages } from '../utils/upload.js';
import { successResponse } from '../utils/apiResponse.js';

export const getMe = async (req, res) => {
  const user = await UserService.getMe(req.user._id);
  return successResponse(res, 200, 'User fetched.', { user });
};

export const updateMe = async (req, res) => {
  const updates = { ...req.valid.body };
  let uploadedPublicId = null;
  if (req.file) {
    const [uploaded] = await uploadImages([req.file], { folder: `avatars/${req.user._id}` });
    updates.avatar = uploaded.url;
    uploadedPublicId = uploaded.publicId;
  }
  try {
    const user = await UserService.updateMe({ userId: req.user._id, updates });
    return successResponse(res, 200, 'Profile updated.', { user });
  } catch (err) {
    if (uploadedPublicId) {
      await deleteImages([uploadedPublicId]).catch(() => {});
    }
    throw err;
  }
};

export const getUserById = async (req, res) => {
  const user = await UserService.getPublicProfile(req.valid.params.id);
  return successResponse(res, 200, 'User fetched.', { user });
};
