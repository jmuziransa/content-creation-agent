import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { one, many, query } from '../../db/pool.mjs';
import { id as genId} from '../../db/ids.mjs';
import { hashPassword, verifyPassword, verifyDummyPassword } from '../../security/password.mjs';
import { tokenHash, safeEqual } from '../../security/sessions.mjs';
import { generateTotpSecret, verifyTotp, otpauthUrl } from '../../security/totp.mjs';
import { h, rateLimit, parseCookies, authenticate } from '../middleware.mjs';
import { sameOriginAllowed } from '../origins.mjs';
import { audit } from '../../domain/audit/service.mjs';
import { setSessionCookie, clearSessionCookie } from '../cookie.mjs';
import { createSession, revokeOtherSessions } from '../../domain/auth/sessions.mjs';

// OAuth state + reset tokens come back through URLs: accept only same-origin
// paths (mirrors the web's safeReturnTo rule, server-side).
function sanitizeReturnTo(raw) {
  const s = String(raw || '');
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return '/';
  return s;
}

export function authRouter() {
  const router = Router();

  // First-boot owner creation (plan §11.2)
  router.post('/setup', rateLimit({ key: r => `setup:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }), h(async (req, res) => {
    const count = await one({ text: `SELECT COUNT(*)::int AS n FROM users` });
    if (count.n > 0) return res.status(409).json({ error: 'owner already exists; use /api/auth/login' });
    const { email, name, password } = req.body || {};
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'valid email required' });
    if (!password || String(password).length < 12) return res.status(400).json({ error: 'password must be at least 12 characters' });
    if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'name required' });

    const userId = genId('usr');
    await query({
      text: `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'owner')`,
      values: [userId, String(email).toLowerCase(), String(name).trim(), hashPassword(password)]
    });
    await audit({ userId, action: 'user.setup', targetType: 'user', targetId: userId, ip: req.ip });
    const session = await createSession(userId, req);
    setSessionCookie(res, session.token, null, req);
    res.json({ user: { id: userId, email, name, role: 'owner' }, csrfToken: session.csrfToken });
  }));

  // ── invite redemption (public — the invitee has no session yet) ───────
  // QA round 2: admin creates the account with a link; the invitee opens
  // /login?invite=TOKEN, sees this email, sets a password, lands logged in.
  router.get('/invite/:token', h(async (req, res) => {
    const row = await one({
      text: `SELECT id, email, name, role FROM users WHERE invite_token=$1 AND (invite_expires_at IS NULL OR invite_expires_at > now())`,
      values: [String(req.params.token || '').slice(0, 100)]
    });
    if (!row) return res.status(404).json({ error: 'invite not found, expired, or already used' });
    res.json({ valid: true, email: row.email, name: row.name, role: row.role });
  }));

  router.post('/invite/redeem',
    rateLimit({ key: r => `invite:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { token, password } = req.body || {};
      if (!password || String(password).length < 12) return res.status(400).json({ error: 'password must be at least 12 characters' });
      const row = await one({
        text: `SELECT id, email FROM users WHERE invite_token=$1 AND (invite_expires_at IS NULL OR invite_expires_at > now())`,
        values: [String(token || '').slice(0, 100)]
      });
      if (!row) return res.status(404).json({ error: 'invite not found, expired, or already used' });
      await query({
        text: `UPDATE users SET password_hash=$2, invite_token=NULL, updated_at=now() WHERE id=$1`,
        values: [row.id, hashPassword(String(password))]
      });
      await audit({ userId: row.id, action: 'user.invite.redeem', targetType: 'user', targetId: row.id, ip: req.ip });
      const session = await createSession(row.id, req);
      setSessionCookie(res, session.token, null, req);
      res.json({ ok: true, email: row.email });
    })
  );

  // Two limiter layers: the per-IP bucket (30/15min) stops password
  // spraying — the old key embedded the client-chosen email, so an
  // attacker had unlimited fresh keys and could also fill the bucket map
  // to throttle nothing at all. The per-IP+email bucket (5/15min) keeps
  // the tight per-account brute-force guard.
  // In development, all requests appear to come from 127.0.0.1 (the Next.js
  // proxy), so we raise the limits significantly to avoid false positives.
  const isDev = process.env.NODE_ENV !== 'production';
  const loginIpLimit = isDev ? 300 : 30;
  const loginIpEmailLimit = isDev ? 50 : 5;
  router.post('/login',
    rateLimit({ key: r => `login-ip:${r.ip}`, limit: loginIpLimit, windowMs: 15 * 60_000 }),
    rateLimit({ key: r => `login:${r.ip}:${String(r.body?.email || '').toLowerCase()}`, limit: loginIpEmailLimit, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { email, password } = req.body || {};
      const user = await one({ text: `SELECT * FROM users WHERE email=$1`, values: [String(email || '').toLowerCase()] });
      // always burn one scrypt so a missing account is indistinguishable
      // from a wrong password (timing equalizer above)
      const ok = user && password
        ? verifyPassword(password, user.password_hash)
        : Boolean(verifyDummyPassword(String(password || '')));
      if (!user || !ok) {
        return res.status(401).json({ error: 'invalid email or password' });
      }
      // MFA (migration 015): a confirmed TOTP factor replaces the immediate
      // session with a single-use challenge row in password_resets — the
      // password alone no longer signs in. The row's token_hash is a
      // placeholder; the id is the challenge token, 5-minute window.
      const factor = await one({
        text: `SELECT id, secret FROM mfa_factors WHERE user_id=$1 AND method='totp' AND confirmed_at IS NOT NULL`,
        values: [user.id]
      });
      if (factor) {
        const challengeToken = genId('mfa');
        const expires = new Date(Date.now() + 5 * 60_000);
        await query({
          text: `INSERT INTO password_resets (id, user_id, token_hash, expires_at)
                 VALUES ($1, $2, $3, $4)`,
          values: [challengeToken, user.id, tokenHash('mfa-challenge:' + challengeToken), expires]
        });
        await audit({ userId: user.id, action: 'user.mfa.challenge', targetType: 'user', targetId: user.id, ip: req.ip });
        return res.json({ mfaRequired: true, challenge: challengeToken, method: 'totp' });
      }
    const session = await createSession(user.id, req);
    setSessionCookie(res, session.token, null, req);
    await audit({ userId: user.id, action: 'user.login', targetType: 'user', targetId: user.id, ip: req.ip });
    res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role }, csrfToken: session.csrfToken });
  }));

  // ── MFA challenge verify: completes a login that returned a challenge ──
  router.post('/mfa/verify',
    rateLimit({ key: r => `mfa:${r.ip}`, limit: 20, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { challenge, code } = req.body || {};
      const c = await one({
        text: `SELECT id AS challenge_id, user_id FROM password_resets
               WHERE id=$1 AND used_at IS NULL AND expires_at > now()`,
        values: [String(challenge || '').slice(0, 60)]
      });
      if (!c) return res.status(401).json({ error: 'challenge expired or invalid' });
      if (!c) return res.status(401).json({ error: 'challenge expired or invalid' });
      const factor = await one({
        text: `SELECT id, secret, last_used_step FROM mfa_factors WHERE user_id=$1 AND method='totp' AND confirmed_at IS NOT NULL`,
        values: [c.user_id]
      });
      if (!factor) return res.status(401).json({ error: 'no MFA factor enrolled' });
      const matchedStep = verifyTotp(factor.secret, String(code || ''));
      if (matchedStep === null) return res.status(401).json({ error: 'invalid code' });
      // replay guard: the same code (same step) never verifies twice
      if (factor.last_used_step !== null && Number(factor.last_used_step) >= matchedStep) {
        return res.status(401).json({ error: 'code already used — wait for the next one' });
      }
      await query({ text: `UPDATE mfa_factors SET last_used_step=$2 WHERE id=$1`, values: [factor.id, matchedStep] });
      await query({ text: `UPDATE password_resets SET used_at=now() WHERE id=$1`, values: [c.challenge_id] });
      const session = await createSession(c.user_id, req);
      setSessionCookie(res, session.token, null, req);
      const u = await one({ text: `SELECT id, email, name, role FROM users WHERE id=$1`, values: [c.user_id] });
      await audit({ userId: c.user_id, action: 'user.mfa.verify', targetType: 'user', targetId: c.user_id, ip: req.ip });
      res.json({ user: u, csrfToken: session.csrfToken });
    })
  );

  // ── MFA management (authenticated) ────────────────────────────────────
  // Enrollment: start returns the secret + otpauth URL for the QR; the
  // factor only becomes usable after /confirm with a live code.
  router.post('/mfa/enroll', h(async (req, res) => {
    const auth = await authenticate(req);
    if (!auth || auth.error) return res.status(401).json({ error: 'authentication required' });
    if (!auth.csrfExempt) {
      if (!safeEqual(req.headers['x-csrf-token'], auth.csrfToken)) {
        return res.status(403).json({ error: 'CSRF token missing or invalid' });
      }
    }
    const existing = await one({
      text: `SELECT id FROM mfa_factors WHERE user_id=$1 AND method='totp' AND confirmed_at IS NOT NULL`,
      values: [auth.user.id]
    });
    if (existing) return res.status(409).json({ error: 'MFA already enrolled — unenroll first' });
    const secret = generateTotpSecret();
    const factorId = genId('mfa');
    // replace any half-finished enrollment
    await query({ text: `DELETE FROM mfa_factors WHERE user_id=$1 AND method='totp' AND confirmed_at IS NULL`, values: [auth.user.id] });
    await query({
      text: `INSERT INTO mfa_factors (id, user_id, method, secret) VALUES ($1,$2,'totp',$3)`,
      values: [factorId, auth.user.id, secret]
    });
    res.json({
      factorId,
      secret,
      otpauth: otpauthUrl({ secret, email: auth.user.email })
    });
  }));

  router.post('/mfa/confirm', h(async (req, res) => {
    const auth = await authenticate(req);
    if (!auth || auth.error) return res.status(401).json({ error: 'authentication required' });
    if (!auth.csrfExempt) {
      if (!safeEqual(req.headers['x-csrf-token'], auth.csrfToken)) {
        return res.status(403).json({ error: 'CSRF token missing or invalid' });
      }
    }
    const { code } = req.body || {};
    const factor = await one({
      text: `SELECT id, secret FROM mfa_factors WHERE user_id=$1 AND method='totp' AND confirmed_at IS NULL`,
      values: [auth.user.id]
    });
    if (!factor) return res.status(404).json({ error: 'no enrollment in progress' });
    if (verifyTotp(factor.secret, String(code || '')) === null) {
      return res.status(401).json({ error: 'invalid code — check the authenticator app and try again' });
    }
    await query({
      text: `UPDATE mfa_factors SET confirmed_at=now() WHERE id=$1`,
      values: [factor.id]
    });
    await query({ text: `UPDATE users SET mfa_required=true, updated_at=now() WHERE id=$1`, values: [auth.user.id] });
    await audit({ userId: auth.user.id, action: 'user.mfa.enroll', targetType: 'user', targetId: auth.user.id, ip: req.ip });
    res.json({ ok: true });
  }));

  router.get('/mfa/factors', h(async (req, res) => {
    const auth = await authenticate(req);
    if (!auth || auth.error) return res.status(401).json({ error: 'authentication required' });
    const rows = await many({
      text: `SELECT id, method, label, confirmed_at, last_used_step, created_at FROM mfa_factors WHERE user_id=$1 ORDER BY created_at`,
      values: [auth.user.id]
    });
    res.json({ factors: rows });
  }));

  router.post('/mfa/unenroll', h(async (req, res) => {
    const auth = await authenticate(req);
    if (!auth || auth.error) return res.status(401).json({ error: 'authentication required' });
    if (!auth.csrfExempt) {
      if (!safeEqual(req.headers['x-csrf-token'], auth.csrfToken)) {
        return res.status(403).json({ error: 'CSRF token missing or invalid' });
      }
    }
    const { code } = req.body || {};
    const factor = await one({
      text: `SELECT id, secret FROM mfa_factors WHERE user_id=$1 AND method='totp' AND confirmed_at IS NOT NULL`,
      values: [auth.user.id]
    });
    if (!factor) return res.status(404).json({ error: 'no MFA enrolled' });
    // unenrolling is the one MFA action that defeats MFA — require a live code
    if (verifyTotp(factor.secret, String(code || '')) === null) {
      return res.status(401).json({ error: 'invalid code' });
    }
    await query({ text: `DELETE FROM mfa_factors WHERE id=$1`, values: [factor.id] });
    await query({ text: `UPDATE users SET mfa_required=false, updated_at=now() WHERE id=$1`, values: [auth.user.id] });
    await audit({ userId: auth.user.id, action: 'user.mfa.unenroll', targetType: 'user', targetId: auth.user.id, ip: req.ip });
    res.json({ ok: true });
  }));

  // ── Forgot / reset password ───────────────────────────────────────────
  // No email transport in this deployment: the response carries the reset
  // link only when ALLOW_RESET_LINK_ECHO=1 (dev), and the API log records
  // it either way. The flow exists end-to-end; an operator points a real
  // mailer at the audit log or enables the echo for internal use.
  router.post('/forgot-password',
    rateLimit({ key: r => `forgot:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { email } = req.body || {};
      const user = await one({ text: `SELECT id FROM users WHERE email=$1`, values: [String(email || '').toLowerCase()] });
      let link = null;
      if (user) {
        const raw = randomBytes(24).toString('base64url');
        const id = genId('rst');
        await query({
          text: `INSERT INTO password_resets (id, user_id, token_hash, expires_at)
                 VALUES ($1,$2,$3, now() + interval '30 minutes')`,
          values: [id, user.id, tokenHash(raw)]
        });
        link = `/reset-password?token=${raw}`;
        console.log(`[auth] password reset link for ${email}: ${link}`);
        await audit({ userId: user.id, action: 'user.password.forgot', targetType: 'user', targetId: user.id, ip: req.ip });
      }
      // Same answer either way: the API never reveals whether the email exists.
      res.json({ ok: true, ...(process.env.ALLOW_RESET_LINK_ECHO === '1' && user ? { link } : {}) });
    })
  );

  router.post('/reset-password',
    rateLimit({ key: r => `reset:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const { token, password } = req.body || {};
      if (!password || String(password).length < 12) {
        return res.status(400).json({ error: 'password must be at least 12 characters' });
      }
      const row = await one({
        text: `SELECT id, user_id FROM password_resets
               WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()`,
        values: [tokenHash(String(token || ''))]
      });
      if (!row) return res.status(400).json({ error: 'reset link is invalid or expired' });
      await query({
        text: `UPDATE users SET password_hash=$2, password_updated_at=now(), updated_at=now() WHERE id=$1`,
        values: [row.user_id, hashPassword(String(password))]
      });
      await query({ text: `UPDATE password_resets SET used_at=now() WHERE id=$1`, values: [row.id] });
      // every existing session dies with the old password
      await query({ text: `DELETE FROM sessions WHERE user_id=$1`, values: [row.user_id] });
      await audit({ userId: row.user_id, action: 'user.password.reset', targetType: 'user', targetId: row.user_id, ip: req.ip });
      res.json({ ok: true });
    })
  );

  // ── Self-registration (off by default; admins own account creation) ──
  // ENABLE_SELF_REGISTER=1 lets the register page create viewer accounts.
  // Default stays invite-only: the users page hands out invite links.
  router.post('/register',
    rateLimit({ key: r => `register:${r.ip}`, limit: 10, windowMs: 60 * 60_000 }),
    h(async (req, res) => {
      if (process.env.ENABLE_SELF_REGISTER !== '1') {
        return res.status(403).json({ error: 'registration is invite-only — ask an admin for an invite link' });
      }
      const { email, password, name } = req.body || {};
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'valid email required' });
      if (!password || String(password).length < 12) return res.status(400).json({ error: 'password must be at least 12 characters' });
      if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'name required' });
      const exists = await one({ text: `SELECT id FROM users WHERE email=$1`, values: [String(email).toLowerCase()] });
      if (exists) return res.status(409).json({ error: 'that email is already registered' });
      const userId = genId('usr');
      await query({
        text: `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'viewer')`,
        values: [userId, String(email).toLowerCase(), String(name).trim(), hashPassword(String(password))]
      });
      await audit({ userId, action: 'user.register', targetType: 'user', targetId: userId, ip: req.ip });
      const session = await createSession(userId, req);
      setSessionCookie(res, session.token, null, req);
      res.json({ user: { id: userId, email: String(email).toLowerCase(), name: String(name).trim(), role: 'viewer' }, csrfToken: session.csrfToken });
    })
  );

  // ── OAuth entry (Google) ───────────────────────────────────────────────
  // Starts the code flow if GOOGLE_CLIENT_ID is configured; otherwise the
  // register/login pages' Google button reports the honest state.
  router.get('/oauth/google',
    rateLimit({ key: r => `oauth:${r.ip}`, limit: 20, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      const returnTo = sanitizeReturnTo(req.query.returnTo || req.query.state);
      if (!clientId) {
        return res.status(503).json({ error: 'Google sign-in is not configured (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)' });
      }
      const state = randomBytes(16).toString('base64url');
      await query({
        text: `INSERT INTO password_resets (id, user_id, token_hash, expires_at)
               VALUES ($1, 'oauth', $2, now() + interval '10 minutes')`,
        values: ['oauthstate:' + state, tokenHash('oauth-state:' + state)]
      });
      const redirectUri = `${req.protocol}://${req.get('host')}/api/auth/oauth/google/callback`;
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('state', `${state}|${encodeURIComponent(returnTo || '/')}`);
      res.json({ url: url.href });
    })
  );

  router.get('/oauth/google/callback', h(async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) return res.status(503).json({ error: 'Google sign-in is not configured' });
    const { code, state } = req.query || {};
    const [rawState, returnToRaw] = String(state || '').split('|');
    const st = await one({
      text: `SELECT id FROM password_resets WHERE id=$1 AND token_hash=$2 AND used_at IS NULL AND expires_at > now()`,
      values: ['oauthstate:' + String(rawState || ''), tokenHash('oauth-state:' + String(rawState || ''))]
    });
    if (!st) return res.status(400).json({ error: 'invalid or expired OAuth state' });
    await query({ text: `UPDATE password_resets SET used_at=now() WHERE id=$1`, values: [st.id] });
    const redirectUri = `${req.protocol}://${req.get('host')}/api/auth/oauth/google/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' })
    }).then(r => r.json()).catch(() => null);
    if (!tokenRes || !tokenRes.access_token) return res.status(401).json({ error: 'Google token exchange failed' });
    const profile = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { authorization: `Bearer ${tokenRes.access_token}` }
    }).then(r => r.json()).catch(() => null);
    if (!profile || !profile.email) return res.status(401).json({ error: 'Google profile unavailable' });
    let user = await one({ text: `SELECT id, email, name, role FROM users WHERE email=$1`, values: [String(profile.email).toLowerCase()] });
    if (!user) {
      const userId = genId('usr');
      await query({
        text: `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,'viewer')`,
        values: [userId, String(profile.email).toLowerCase(), String(profile.name || profile.email).slice(0, 80), hashPassword(randomBytes(24).toString('base64url'))]
      });
      user = { id: userId, email: String(profile.email).toLowerCase(), name: String(profile.name || profile.email).slice(0, 80), role: 'viewer' };
      await audit({ userId, action: 'user.oauth.register', targetType: 'user', targetId: userId, ip: req.ip });
    }
    const session = await createSession(user.id, req);
    setSessionCookie(res, session.token, null, req);
    await audit({ userId: user.id, action: 'user.oauth.login', targetType: 'user', targetId: user.id, ip: req.ip });
    const dest = sanitizeReturnTo(decodeURIComponent(returnToRaw || '/'));
    res.redirect(dest.startsWith('/') ? dest : '/');
  }));

  router.post('/logout', h(async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.sid) {
      await query({ text: `DELETE FROM sessions WHERE id=$1`, values: [tokenHash(cookies.sid)] });
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  }));

  // Password change (audit SEC-21). There was no way to change a password
  // at all from the app, so "rotate credentials after a leak" was a
  // database edit. Changing it now revokes every other session: if the
  // reason for the change was a stolen cookie, the old cookie is already
  // dead when the response lands. The calling tab stays signed in.
  router.post('/password',
    rateLimit({ key: r => `pwd:${r.ip}`, limit: 10, windowMs: 15 * 60_000 }),
    h(async (req, res) => {
      const auth = await authenticate(req);
      if (!auth || auth.error) return res.status(401).json({ error: 'authentication required' });
      // this router mounts before requireAuth(), so the CSRF + origin guard
      // that middleware installs for cookie mutations has to run here too
      if (!auth.csrfExempt) {
        if (!safeEqual(req.headers['x-csrf-token'], auth.csrfToken)) {
          return res.status(403).json({ error: 'CSRF token missing or invalid' });
        }
        if (!sameOriginAllowed(req, req.headers.origin)) {
          return res.status(403).json({ error: 'cross-origin request blocked' });
        }
      }
      const { currentPassword, newPassword } = req.body || {};
      if (!newPassword || String(newPassword).length < 12) {
        return res.status(400).json({ error: 'new password must be at least 12 characters' });
      }
      const user = await one({ text: `SELECT id, password_hash FROM users WHERE id=$1`, values: [auth.user.id] });
      if (!user) return res.status(401).json({ error: 'authentication required' });
      if (!verifyPassword(String(currentPassword || ''), user.password_hash)) {
        return res.status(403).json({ error: 'current password is incorrect' });
      }
      await query({ text: `UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, values: [user.id, hashPassword(String(newPassword))] });
      const revoked = await revokeOtherSessions(user.id, auth.session?.id || null);
      await audit({ userId: user.id, action: 'user.password.change', targetType: 'user', targetId: user.id, detail: { revokedSessions: revoked }, ip: req.ip });
      res.json({ ok: true, revokedOtherSessions: revoked });
    })
  );

  router.get('/me', h(async (req, res) => {
    const count = await one({ text: `SELECT COUNT(*)::int AS n FROM users` });
    if (count.n === 0) return res.json({ setupRequired: true });
    const auth = await authenticate(req);
    // an invalid Bearer token is reported as a truthy { error } object —
    // without the .error check this route answered 200 with no user,
    // dropping API-token clients into a broken half-authenticated state
    if (!auth || auth.error) return res.status(401).json({ error: auth?.error || 'authentication required' });
    res.json({
      user: auth.user,
      csrfToken: auth.csrfToken || null,
      via: auth.via
    });
  }));

  return router;
}
