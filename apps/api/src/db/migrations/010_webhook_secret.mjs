import { encrypt, decrypt } from '../../security/crypto.mjs';

export const name = 'webhook_secret_encrypted';

// Audit BE-05: webhook signing secrets were the one secret stored in
// plaintext while provider keys and platform tokens go through the AES-GCM
// envelope. A database dump (the exact artifact the backup endpoint
// produces) contained every secret able to forge a delivery a customer's
// endpoint would accept as genuine. Encrypt in place, drop the column.

export async function up({ sql }) {
  await sql`ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS secret_encrypted TEXT`;
  const result = await sql`SELECT id, secret FROM webhooks WHERE secret IS NOT NULL`;
  for (const r of result.rows) {
    await sql`UPDATE webhooks SET secret_encrypted = ${encrypt(r.secret)} WHERE id = ${r.id}`;
  }
  await sql`ALTER TABLE webhooks DROP COLUMN IF EXISTS secret`;
}

export async function down({ sql }) {
  // The old down() re-added the plaintext column but left every secret
  // encrypted in secret_encrypted and dropped nothing — a rollback would
  // have destroyed every webhook signing secret. Decrypt back into place.
  await sql`ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS secret TEXT`;
  const result = await sql`SELECT id, secret_encrypted FROM webhooks WHERE secret_encrypted IS NOT NULL`;
  for (const r of result.rows) {
    const plain = decrypt(r.secret_encrypted);
    if (plain != null) await sql`UPDATE webhooks SET secret = ${plain} WHERE id = ${r.id}`;
  }
  await sql`ALTER TABLE webhooks DROP COLUMN IF EXISTS secret_encrypted`;
}
