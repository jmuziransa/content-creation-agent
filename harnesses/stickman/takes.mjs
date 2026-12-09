// Camera takes — adopted from the kit's takes_api (K(at, subjects, size,
// az, el, fov)). Ours is 2D so a "take" reduces to: which subject the
// camera leans toward, how tight the framing is, and a slow push over the
// shot. Solved per-frame from the shot spec, never keyframed by hand.

// Framing presets: how much of the set the shot shows around its subject.
const FRAMING = {
  wide:   { zoom: 1.00, dy: 0.02, push: 1.04 },  // establishing, the whole cast
  medium: { zoom: 1.12, dy: 0.00, push: 1.08 },  // two-shot, conversation
  close:  { zoom: 1.32, dy: -0.04, push: 1.10 }, // one head fills the third
  insert: { zoom: 1.22, dy: 0.05, push: 1.06 }   // gesture / prop moment
};

// Which take a scene gets, from its role in the story skeleton — the same
// grammar the kit's takes.ts encoded per shot.
export function takeFor(scene, idx) {
  const kind = String(scene.kind || 'scene');
  const os = String(scene.on_screen || '').toLowerCase();
  if (kind === 'hook') return { framing: 'wide', subject: 0 };
  if (kind === 'cta') return { framing: 'medium', subject: 0 };
  if (/twist/.test(os)) return { framing: 'close', subject: 0 };
  if (/wait|why/.test(os)) return { framing: 'medium', subject: 1 };
  if (/analogy/.test(os)) return { framing: 'insert', subject: 1 };
  return idx % 2 === 0 ? { framing: 'medium', subject: 0 } : { framing: 'medium', subject: 1 };
}

/**
 * Solve the camera at local time t (seconds) inside a shot.
 * Returns { zoom, panX, panY } — a viewBox transform for the SVG scene.
 * The push eases in over the shot's first 70% (the kit's slow push: 1.10).
 */
export function cameraAt(take, t, shotLen) {
  const f = FRAMING[take.framing] || FRAMING.medium;
  const ease = t / Math.max(0.001, shotLen * 0.7);
  const eased = Math.min(1, ease < 0.5 ? 2 * ease * ease : 1 - Math.pow(-2 * ease + 2, 2) / 2);
  const zoom = f.zoom * (1 + (f.push - 1) * eased);
  return {
    zoom,
    panX: take.panX || 0, // set by gates when a subject drifts off-frame
    panY: f.dy
  };
}

/**
 * Apply the camera to an SVG root: replace the viewBox so zoom recenters
 * on (cx, cy) — the 2D equivalent of the kit's camera solve. (Replace,
 * never append — the frame template already carries a viewBox.)
 */
export function applyCamera(svg, width, height, cam) {
  const w = width / cam.zoom;
  const h = height / cam.zoom;
  const x = (width - w) / 2 + cam.panX;
  const y = (height - h) / 2 + cam.panY * height;
  const viewBox = `viewBox="${Math.round(x)} ${Math.round(y)} ${Math.round(w)} ${Math.round(h)}"`;
  if (/viewBox="[^"]*"/.test(svg)) return svg.replace(/viewBox="[^"]*"/, viewBox);
  return svg.replace('width="' + width + '" height="' + height + '"',
    `width="${width}" height="${height}" ${viewBox}`);
}
