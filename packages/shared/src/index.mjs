// Shared constants: re-exported from the API's single sources of truth so
// the CLI and MCP server never drift from the server-side manifests.
// (The API is the canonical implementation; this package keeps tooling in sync.)
export const APP_NAME = 'Content Creation Agent';
export const APP_VERSION = '3.0.0';
export const TOKEN_PREFIX = 'cca_';
export const CAPABILITIES = ['text', 'tts', 'image', 'video', 'music', 'render'];
export const ROLES = ['owner', 'admin', 'editor', 'viewer'];
export const SCOPES = ['read', 'write', 'publish'];
export const PLATFORMS = ['youtube', 'tiktok', 'x', 'instagram'];
// Audit BE-13: this was a stale copy of the pre-consolidation list. It now
// mirrors the 9 surviving modes AND every legacy alias (channels created
// before the consolidation keep validating). A unit test asserts it stays in
// sync with apps/api/src/domain/modes/manifests.mjs.
export const MODE_IDS = [
  'stock_slideshow', 'ai_image_slideshow', 'stickman', 'animations',
  'screen_demo', 'kinetic', 'b_roll', 'programmatic', 'clips',
  // legacy ids, still accepted by getMode()/isValidMode()
  'hybrid', 'ai_video', 'stickman_code', 'stickman_hybrid',
  'satisfying_process', 'ambient_loop', 'paper_explainer'
];
export const CHANNEL_STATUSES = ['draft', 'active', 'paused', 'archived'];
export const COST_MODES = ['standard', '$0'];
