import './loadEnv.js';
import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { linkOrCreateOAuthUser } from '../services/auth.service.js';

// Public base URL of this API; OAuth providers redirect back to it.
const API_BASE_URL = (
  process.env.SERVER_URL ||
  process.env.BACKEND_URL ||
  'http://localhost:5000'
).replace(/\/$/, '');

export function isOAuthProviderConfigured(provider) {
  if (provider === 'google') {
    return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  }
  if (provider === 'github') {
    return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
  }
  return false;
}

if (isOAuthProviderConfigured('google')) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${API_BASE_URL}/api/auth/google/callback`,
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const emails = (profile.emails || []).map((e) => ({
            value: e.value,
            verified: e.verified !== false,
          }));
          const user = await linkOrCreateOAuthUser({
            provider: 'google',
            providerId: profile.id,
            emails,
            name: profile.displayName,
            avatar: profile.photos?.[0]?.value,
          });
          return done(null, user);
        } catch (err) {
          return done(err, null);
        }
      }
    )
  );
}

if (isOAuthProviderConfigured('github')) {
  passport.use(
    new GitHubStrategy(
      {
        clientID: process.env.GITHUB_CLIENT_ID,
        clientSecret: process.env.GITHUB_CLIENT_SECRET,
        callbackURL: `${API_BASE_URL}/api/auth/github/callback`,
        scope: ['user:email'],
        allRawEmails: true,
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const rawEmails = Array.isArray(profile.emails) ? profile.emails : [];
          const normalized = rawEmails.map((e) => ({
            value: e.value,
            verified: e.verified === true,
          }));
          const user = await linkOrCreateOAuthUser({
            provider: 'github',
            providerId: profile.id,
            emails: normalized,
            name: profile.displayName || profile.username,
            avatar: profile.photos?.[0]?.value,
          });
          return done(null, user);
        } catch (err) {
          return done(err, null);
        }
      }
    )
  );
}

export default passport;
