// Mode manifests — the single source of truth for the 12 visual modes.
// Each mode IS its own engine (src/engine/<mode>.mjs): the harness lives
// inside the engine file, so selecting a mode selects its engine.
// Capabilities are enforced structurally: 'forbidden' capabilities never
// get providers constructed, never appear in the UI, and the API rejects
// binding them (422 MODE_PROVIDER_FORBIDDEN).

export const MODE_MANIFESTS = [
  {
    id: 'stock_slideshow',
    label: 'Stock Slideshow',
    description: 'Internet-searched stock stills under narration with Ken Burns motion — free fallback that always renders.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'stock-only', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'stock_slideshow', engine: 'ffmpeg', paid: false, default: true }
    ],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'ai_image_slideshow',
    label: 'AI-Image Slideshow',
    description: 'AI-generated stills with motion — every frame is yours.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'required', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'ai_image_slideshow', engine: 'ffmpeg', paid: true, default: true }
    ],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'provenance'],
    disclosure: { syntheticMedia: true },
    costProfile: 'low-medium'
  },
  {
    id: 'hybrid',
    label: 'Hybrid (Stock + B-roll + AI)',
    description: 'Stock evidence shots mixed with related video b-roll clips (and AI inserts when an image provider is bound).',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'optional', video: 'optional', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'hybrid', engine: 'ffmpeg', paid: false, default: true }
    ],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'provenance'],
    disclosure: { syntheticMedia: true },
    costProfile: 'low'
  },
  {
    id: 'ai_video',
    label: 'B-roll Video Clips',
    description: 'Small related video clips play while the narration runs — stock clip sources keep it free.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'optional', video: 'stock-only', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'ai_video', engine: 'ffmpeg', paid: false, default: true }
    ],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'provenance'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'kinetic',
    label: 'Kinetic Captions',
    description: 'Bold word-by-word typography — text is the visual. No images, no video.',
    formats: ['short'],
    aspectRatios: ['9:16', '1:1'],
    duration: { short: [10, 60] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'kinetic', engine: 'ffmpeg', paid: false, default: true }
    ],
    qa: ['audio_sync', 'duration_match', 'caption_safe_area', 'deterministic_scene'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'screen_demo',
    label: 'Screen Demo',
    description: 'Recorded browser automation walkthroughs with overlays.',
    formats: ['short', 'long'],
    aspectRatios: ['16:9', '9:16'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'optional', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'screen_demo', engine: 'playwright', paid: false, default: true }
    ],
    qa: ['audio_sync', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'stickman_code',
    label: 'Stickman / 2D Animated Explainer',
    description: 'Cast of stick-figure characters acting out the script. Images and video are structurally absent.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 66], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'stickman_code', engine: 'svg', paid: false, default: true }
    ],
    qa: ['audio_sync', 'caption_safe_area', 'deterministic_scene', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'stickman_hybrid',
    label: 'Stickman Hybrid',
    description: 'Stickman cast over generated or stock backdrops with 3D-set flourishes.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 66], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'optional', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'stickman_hybrid', engine: 'svg', paid: false, default: true }
    ],
    qa: ['audio_sync', 'caption_safe_area', 'deterministic_scene', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'satisfying_process',
    label: 'Satisfying Process',
    description: 'Mesmerizing process loops — the visual is the transformation.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9', '1:1'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'optional', tts: 'optional', image: 'stock-only', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'satisfying_process', engine: 'ffmpeg', paid: false, default: true }
    ],
    qa: ['duration_match', 'caption_safe_area'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'ambient_loop',
    label: 'Ambient Loop',
    description: 'Seamless calming loops — atmosphere as content.',
    formats: ['long'],
    aspectRatios: ['16:9'],
    duration: { long: [600, 3600] },
    capabilities: { text: 'optional', tts: 'optional', image: 'stock-only', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'ambient_loop', engine: 'ffmpeg', paid: false, default: true }
    ],
    qa: ['loop_seam', 'duration_match'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'programmatic',
    label: 'Programmatic',
    description: 'Code-rendered scenes — deterministic, reproducible motion design.',
    formats: ['short', 'long'],
    aspectRatios: ['9:16', '16:9'],
    duration: { short: [15, 60], long: [120, 900] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'programmatic', engine: 'remotion', paid: false, default: true }
    ],
    qa: ['audio_sync', 'deterministic_scene', 'duration_match', 'caption_safe_area'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  },
  {
    id: 'paper_explainer',
    label: 'Paper Explainer',
    description: 'Hand-drawn-style animated diagrams, manim-rendered.',
    formats: ['long'],
    aspectRatios: ['16:9'],
    duration: { long: [300, 1800] },
    capabilities: { text: 'required', tts: 'required', image: 'forbidden', video: 'forbidden', music: 'optional', render: 'required' },
    harnesses: [
      { id: 'paper_explainer', engine: 'manim', paid: false, default: true }
    ],
    qa: ['audio_sync', 'duration_match', 'deterministic_scene'],
    disclosure: { syntheticMedia: false },
    costProfile: 'free'
  }
];

const byId = new Map(MODE_MANIFESTS.map(m => [m.id, m]));

export function getMode(modeId) {
  return byId.get(modeId) || null;
}

export function isValidMode(modeId) {
  return byId.has(modeId);
}

export function getHarness(modeId, harnessId) {
  const mode = byId.get(modeId);
  if (!mode) return null;
  // each mode has exactly one engine; the mode id is the engine id
  return mode.harnesses.find(h => h.id === harnessId) || null;
}

export function getDefaultHarness(modeId) {
  const mode = byId.get(modeId);
  if (!mode) return null;
  return mode.harnesses.find(h => h.default) || mode.harnesses[0] || null;
}

// Capability check for provider binding enforcement (plan §2.4 / §5.3):
// forbidden → reject; stock-only → only stock-class image providers allowed.
export function capabilityAllowed(modeId, capability, providerMeta = {}) {
  const mode = byId.get(modeId);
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
  const mode = byId.get(modeId);
  if (!mode) return [];
  return Object.entries(mode.capabilities)
    .filter(([, level]) => level === 'required')
    .map(([cap]) => cap);
}

export function formatsFor(modeId) {
  const mode = byId.get(modeId);
  return mode ? mode.formats : [];
}

export function durationBounds(modeId, format) {
  const mode = byId.get(modeId);
  if (!mode || !mode.duration[format]) return null;
  const [min, max] = mode.duration[format];
  return { min, max };
}
