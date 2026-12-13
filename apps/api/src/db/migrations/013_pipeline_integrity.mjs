// Migration 013 — pipeline integrity indexes.
//
// The generation pipeline is retried and resumed, and two of its writes were
// only "usually once":
//   • a crash between the productions INSERT and the scene_plan checkpoint
//     re-ran stageScenePlan on resume and inserted a second production for
//     the same job (productions.job_id had no uniqueness), and the runner
//     then picked whichever row came back first;
//   • re-running stageScenePlan on an existing production re-inserted scene
//     rows for indexes it had already written (production_scenes had only a
//     plain index), duplicating every scene;
//   • stageQA re-ran after a failure and appended a second copy of every
//     artifact row (artifacts had no key on (production_id, kind)).
// Each gets a real constraint, and the stages now write ON CONFLICT.
export const name = '013_pipeline_integrity';

export async function up({ sql }) {
  // one production per generation job (job_id is nullable: manual rows)
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS uniq_productions_job ON productions (job_id) WHERE job_id IS NOT NULL`;
  // one row per scene position
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS uniq_production_scenes_pos ON production_scenes (production_id, idx)`;
  // one artifact per kind per production
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS uniq_artifacts_production_kind ON artifacts (production_id, kind)`;
}
