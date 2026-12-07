import crypto from 'node:crypto';

// Collision-resistant, sortable-ish ids: prefix + time + entropy
export function id(prefix = '') {
  const t = Date.now().toString(36);
  const r = crypto.randomBytes(8).toString('hex');
  return prefix ? `${prefix}_${t}${r}` : `${t}${r}`;
}

export const uuid = () => crypto.randomUUID();

export function sha256(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

export function nowIso() {
  return new Date().toISOString();
}
