import { generateAccessToken } from '../../src/utils/jwt.js';

export function tokenFor(user) {
  return generateAccessToken({
    id: user._id.toString(),
    role: user.role,
    tv: user.tokenVersion ?? 0,
  });
}

export function authed(req, user) {
  return req.set('Authorization', `Bearer ${tokenFor(user)}`);
}
