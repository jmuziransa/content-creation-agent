import { config } from '../config.mjs';

// Session cookie helpers: httpOnly `sid`, SameSite=Lax, Secure in prod.
export function setSessionCookie(res, token) {
  res.cookie('sid', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.sessionTtlHours * 3600_000,
    path: '/'
  });
}
