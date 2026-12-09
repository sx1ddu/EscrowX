import User from '../models/user.model.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';

export async function getMe(userId) {
  assertObjectId(userId, 'userId');
  const user = await User.findById(userId);
  if (!user) throw Errors.notFound('User');
  return user.toPublicJSON();
}

export async function updateMe({ userId, updates }) {
  assertObjectId(userId, 'userId');
  const allowed = {};
  if (updates.name !== undefined) allowed.name = updates.name;
  if (updates.bio !== undefined) allowed.bio = updates.bio;
  if (updates.address !== undefined) allowed.address = updates.address;
  if (updates.avatar !== undefined) allowed.avatar = updates.avatar;

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: allowed },
    { returnDocument: 'after', runValidators: true }
  );
  if (!user) throw Errors.notFound('User');
  return user.toPublicJSON();
}

export async function getPublicProfile(userId) {
  assertObjectId(userId, 'userId');
  const user = await User.findById(userId)
    .select('name avatar rating bio totalSales createdAt')
    .lean();
  if (!user) throw Errors.notFound('User');
  return user;
}
