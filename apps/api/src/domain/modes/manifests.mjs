// Mode manifests — the single source of truth for the 8 visual modes
// (user-locked list). Each mode IS its own engine living at
// /harnesses/<mode>/engine.mjs with its own README.md + AGENTS.md +
// sounds/ + effects/. Selecting a mode selects its engine.
// Old mode ids resolve through ALIASES in engines/registry.mjs.
// Capabilities are enforced structurally: 'forbidden' capabilities never
// get providers constructed, never appear in the UI, and the API rejects
// binding them (422 MODE_PROVIDER_FORBIDDEN).

export const MODE_MANIFESTS = [
  {
    id: 'stock_slideshow',
    label: 'Stock Slideshow',
    description: 'Internet-searched stock stills under narration with Ken Burns motion — free fallback that always renders. ≥5 free sources.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'stock-only', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'stock_slideshow', engine: 'ffmpeg', paid: false, default: true }],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'ai_image_slideshow',
    label: 'AI-Image Slideshow',
    description: 'AI-generated stills with motion — every frame is yours. (Beta — kept, not emphasized.)',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'required', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'ai_image_slideshow', engine: 'ffmpeg', paid: true, default: true }],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'provenance'],
    disclosure: { syntheticMedia: true },
    costProfile: 'low-medium'
  },
  {
    id: 'stickman',
    label: 'Stickman (2D / 3D)',
    description: 'A cast of stick-figure characters acting out the script — 2D or 3D sets, chosen per video. Images and video are structurally absent.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 66], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'stickman', engine: 'svg', paid: false, default: true }],
    qa: ['audio_sync', 'caption_safe_area', 'deterministic_scene', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'animations',
    label: 'Animations (Map Style)',
    description: 'Chibi characters on an animated world map, one never-stopping camera, word-synced captions — the Geo All Day style.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'animations', engine: 'ffmpeg', paid: false, default: true }],
    qa: ['audio_sync', 'caption_safe_area', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'screen_demo',
    label: 'Screen Demo',
    description: 'Recorded real browser walkthroughs (playwright) with cursor overlays and keystroke effects.',
    formats: ['short', 'long'],
    aspectRatios: ['16:9', '9:16'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'optional', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'screen_demo', engine: 'playwright', paid: false, default: true }],
    qa: ['audio_sync', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'kinetic',
    label: 'Kinetic Captions',
    description: 'Bold word-by-word typography — text is the visual, over a subtle 3D-gradient background. No images, no video.',
    formats: ['short'],
    aspectRatios: ['9:16', '1:1'],
    duration: { short: [10, 60] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'kinetic', engine: 'ffmpeg', paid: false, default: true }],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'deterministic_scene'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'b_roll',
    label: 'B-roll Clips',
    description: 'Related small video clips play while the narration runs — ≥5 free stock clip sources keep it free.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'optional', video: 'stock-only', music: 'optional', render: 'required' },
    harnesses: [{ id: 'b_roll', engine: 'ffmpeg', paid: false, default: true }],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'provenance'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'programmatic',
    label: 'Programmatic',
    description: 'Code-rendered motion design — deterministic, reproducible: same seed and script, same frames.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [{ id: 'programmatic', engine: 'remotion', paid: false, default: true }],
    qa: ['audio_sync', 'deterministic_scene', 'duration_match', 'caption_safe_area'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    // The Clip Studio mode (user call, 11 Dec 2026): the opposite of the
    // seven generative modes — an existing video goes in, cuts come out.
    // Capabilities are deliberately 'optional' everywhere: text/tts are
    // only ever used for optional title polish, and image/video/music are
    // structurally absent (the source video IS the visual). A channel in
    // this mode is a clipper, not a generator — the product cut.
    id: 'clips',
    label: 'Clip Studio',
    description: 'Paste a source video (YouTube link or upload) — the channel transcribes, scores and cuts clip moments. Every cut becomes a reviewable production.',
    formats: ['short'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [5, 180] },
    capabilities: { text: 'optional', tts: 'optional', image: 'forbidden', video: 'optional', music: 'forbidden', render: 'required' },
    harnesses: [{ id: 'clips', engine: 'ffmpeg', paid: false, default: true }],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  }
];

const byId = new Map(MODE_MANIFESTS.map(m => [m.id, m]));

// Old mode ids → the surviving mode that replaced them (channels created
// before the 8-mode consolidation keep validating and rendering).
export const MODE_ALIASES = {
  hybrid: 'stock_slideshow',
  ai_video: 'b_roll',
  stickman_code: 'stickman',
  stickman_hybrid: 'stickman',
  satisfying_process: 'b_roll',
  ambient_loop: 'stock_slideshow',
  paper_explainer: 'programmatic'
};

export function canonicalMode(modeId) {
  return byId.has(modeId) ? modeId : (MODE_ALIASES[modeId] || modeId);
}

export function getMode(modeId) {
  return byId.get(modeId) || byId.get(MODE_ALIASES[modeId] || '') || null;
}

export function isValidMode(modeId) {
  return byId.has(modeId) || Boolean(MODE_ALIASES[modeId]);
}

export function getHarness(modeId, harnessId) {
  const mode = getMode(modeId);
  if (!mode) return null;
  // each mode has exactly one engine; the mode id is the engine id.
  // Old harness ids (pre-restructure) resolve through the same aliases as
  // modes, so `getHarness('stickman_code', 'stickman_code')` finds the
  // 'stickman' harness — getMode canonicalised the mode but the harness id
  // needs the same treatment or the two lookups disagree.
  const canonicalH = MODE_ALIASES[harnessId] || harnessId;
  return mode.harnesses.find(h => h.id === harnessId || h.id === canonicalH) || null;
}

export function getDefaultHarness(modeId) {
  const mode = getMode(modeId);
  if (!mode) return null;
  return mode.harnesses.find(h => h.default) || mode.harnesses[0] || null;
}

// Capability check for provider binding enforcement (plan §2.4 / §5.3):
// forbidden → reject; stock-only → only stock-class image providers allowed.
export function capabilityAllowed(modeId, capability, providerMeta = {}) {
  const mode = getMode(modeId);
  if (!mode) return { allowed: false, reason: 'unknown mode' };
  const cap = mode.capabilities[capability];
  if (cap === undefined) return { allowed: true };
  if (cap === 'forbidden') return { allowed: false, reason: `capability "${capability}" is forbidden in mode ${modeId}` };
  if (cap === 'stock-only' && capability === 'image' && !providerMeta.stockOnly) {
    return { allowed: false, reason: `mode ${modeId} allows stock-only image providers` };
  }
  return { allowed: true };
}

export function requiredCapabilities(modeId) {
  const mode = getMode(modeId);
  if (!mode) return [];
  return Object.entries(mode.capabilities)
    .filter(([, level]) => level === 'required')
    .map(([cap]) => cap);
}

export function formatsFor(modeId) {
  const mode = getMode(modeId);
  return mode ? mode.formats : [];
}

export function durationBounds(modeId, format) {
  const mode = getMode(modeId);
  if (!mode || !mode.duration[format]) return null;
  const [min, max] = mode.duration[format];
  return { min, max };
}
