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
export const MODE_IDS = [
  'stock_slideshow', 'ai_image_slideshow', 'hybrid', 'ai_video', 'kinetic',
  'screen_demo', 'stickman_code', 'stickman_hybrid', 'satisfying_process',
  'ambient_loop', 'programmatic', 'paper_explainer'
];
export const CHANNEL_STATUSES = ['draft', 'active', 'paused', 'archived'];
export const COST_MODES = ['standard', '$0'];
