import { defaultTemplate } from '../../domain/prompts/service.mjs';

export const name = 'prompt_system_column';

// Audit BE-04: custom prompt templates stored only the user message. On
// activation, getActivePrompt() passed the template's *name* as the system
// prompt — so the moment anyone activated a custom prompt, the model
// received `system: "My script prompt v3"` instead of the carefully
// written default, silently degrading output quality on every mode.
// This migration adds a real system column and backfills every existing
// row with the correct default for its (mode, stage) — from code, not SQL.

export async function up({ sql }) {
  await sql`ALTER TABLE prompt_templates ADD COLUMN IF NOT EXISTS system TEXT NOT NULL DEFAULT ''`;
  const result = await sql`SELECT id, mode_id, stage FROM prompt_templates WHERE system = ''`;
  for (const r of result.rows) {
    const d = defaultTemplate(r.mode_id, r.stage);
    await sql`UPDATE prompt_templates SET system = ${d.system || 'You are a short-form video scriptwriter. Return strict JSON.'} WHERE id = ${r.id}`;
  }
}

export async function down({ sql }) {
  await sql`ALTER TABLE prompt_templates DROP COLUMN IF EXISTS system`;
}
