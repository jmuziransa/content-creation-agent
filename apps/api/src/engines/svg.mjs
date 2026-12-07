import sharp from 'sharp';

// SVG scene engine — deterministic, code-drawn scenes rasterized with sharp.
// Character language follows the stickman/RicksClips style sheets: big white
// round heads, thick dark outlines, pear bodies, chunky limbs, brows always
// visible, expressive simple faces. Drawn as SVG primitives so every frame
// is reproducible (no Date.now/Math.random at render time).

const INK = '#2b2119';       // dark warm-brown brush ink
const HEAD_FILL = '#ffffff';
const OUTLINE = 10;           // thick brush outline width

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Face: eyes, brows, mouth by mood ───────────────────────────────────
function face(cx, cy, r, mood = 'neutral', look = 0) {
  const eyeDx = r * 0.28 + look * r * 0.08;
  const eyeY = cy - r * 0.12;
  const eyeR = Math.max(4, r * 0.075);
  const browY = eyeY - r * 0.2;
  const parts = [];
  const brow = (x, tilt) =>
    `<path d="M ${x - r * 0.12} ${browY + tilt} Q ${x} ${browY - r * 0.1 + tilt / 2} ${x + r * 0.12} ${browY - tilt}" stroke="${INK}" stroke-width="${Math.max(3, r * 0.05)}" fill="none" stroke-linecap="round"/>`;
  const eye = x => mood === 'shock'
    ? `<circle cx="${x}" cy="${eyeY}" r="${eyeR * 1.5}" fill="${INK}"/>`
    : mood === 'happy-closed'
      ? `<path d="M ${x - eyeR * 1.2} ${eyeY} Q ${x} ${eyeY - eyeR} ${x + eyeR * 1.2} ${eyeY}" stroke="${INK}" stroke-width="${Math.max(3, r * 0.05)}" fill="none" stroke-linecap="round"/>`
      : `<circle cx="${x}" cy="${eyeY}" r="${eyeR}" fill="${INK}"/>`;

  parts.push(eye(cx - eyeDx), eye(cx + eyeDx));
  parts.push(brow(cx - eyeDx, mood === 'angry' ? r * 0.06 : 0), brow(cx + eyeDx, mood === 'angry' ? r * 0.06 : 0));

  const mouthY = cy + r * 0.42;
  if (mood === 'talk' || mood === 'shock') {
    parts.push(`<ellipse cx="${cx}" cy="${mouthY}" rx="${r * 0.16}" ry="${mood === 'shock' ? r * 0.16 : r * 0.1}" fill="${INK}"/>`);
  } else if (mood === 'happy' || mood === 'happy-closed') {
    parts.push(`<path d="M ${cx - r * 0.2} ${mouthY - r * 0.04} Q ${cx} ${mouthY + r * 0.18} ${cx + r * 0.2} ${mouthY - r * 0.04}" stroke="${INK}" stroke-width="${Math.max(3, r * 0.05)}" fill="none" stroke-linecap="round"/>`);
  } else if (mood === 'sad') {
    parts.push(`<path d="M ${cx - r * 0.18} ${mouthY + r * 0.06} Q ${cx} ${mouthY - r * 0.1} ${cx + r * 0.18} ${mouthY + r * 0.06}" stroke="${INK}" stroke-width="${Math.max(3, r * 0.05)}" fill="none" stroke-linecap="round"/>`);
  } else {
    parts.push(`<path d="M ${cx - r * 0.14} ${mouthY} L ${cx + r * 0.14} ${mouthY}" stroke="${INK}" stroke-width="${Math.max(3, r * 0.05)}" fill="none" stroke-linecap="round"/>`);
  }
  return parts.join('\n  ');
}

// ── Stickman character with pose ────────────────────────────────────────
// pose: arms/legs as {angle} in degrees; expressions by mood
function character({ x, groundY, scale = 1, mood = 'neutral', look = 0, pose = 'idle', hat = null, color = '#e8dcc8' }) {
  const headR = 62 * scale;
  const headY = groundY - 240 * scale;
  const cx = x;
  const bodyTop = headY + headR * 0.9;
  const bodyBottom = groundY;
  const bodyW = 54 * scale;
  const parts = [];

  // limbs behind body
  const limb = (x1, y1, x2, y2, width = 16 * scale) =>
    `<path d="M ${x1} ${y1} Q ${(x1 + x2) / 2 + (x2 - x1) * 0.15} ${(y1 + y2) / 2} ${x2} ${y2}" stroke="${INK}" stroke-width="${width}" fill="none" stroke-linecap="round"/>`;

  const armAngle = {
    idle: [200, 340], point: [270, 340], explain: [250, 290], up: [220, 260],
    shrug: [195, 345], run: [235, 305], talk: [255, 285], sit: [210, 330]
  }[pose] || [200, 340];
  const legSpread = { idle: 14, run: 26, sit: 8, point: 12 }[pose] || 14;

  const shoulderL = { x: cx - bodyW * 0.85, y: bodyTop + 26 * scale };
  const shoulderR = { x: cx + bodyW * 0.85, y: bodyTop + 26 * scale };
  const armLen = 92 * scale;
  const deg = a => a * Math.PI / 180;
  const handAt = (from, angle) => ({ x: from.x + Math.cos(deg(angle)) * armLen, y: from.y + Math.sin(deg(angle)) * armLen });

  const lHand = handAt(shoulderL, 180 - armAngle[0] / 6);
  const rHand = handAt(shoulderR, armAngle[1] / 1 + 350);

  // Simplified: left arm raised/angle from vertical
  const armPose = {
    idle: { l: { x: cx - 60 * scale, y: bodyTop + 100 * scale }, r: { x: cx + 60 * scale, y: bodyTop + 100 * scale } },
    point: { l: { x: cx - 60 * scale, y: bodyTop + 100 * scale }, r: { x: cx + 150 * scale, y: bodyTop + 30 * scale } },
    explain: { l: { x: cx - 110 * scale, y: bodyTop + 20 * scale }, r: { x: cx + 110 * scale, y: bodyTop + 20 * scale } },
    up: { l: { x: cx - 70 * scale, y: bodyTop - 90 * scale }, r: { x: cx + 70 * scale, y: bodyTop - 90 * scale } },
    shrug: { l: { x: cx - 90 * scale, y: bodyTop + 55 * scale }, r: { x: cx + 90 * scale, y: bodyTop + 55 * scale } },
    run: { l: { x: cx - 95 * scale, y: bodyTop + 30 * scale }, r: { x: cx + 95 * scale, y: bodyTop + 95 * scale } },
    talk: { l: { x: cx - 62 * scale, y: bodyTop + 96 * scale }, r: { x: cx + 104 * scale, y: bodyTop + 34 * scale } },
    sit: { l: { x: cx - 70 * scale, y: bodyTop + 90 * scale }, r: { x: cx + 70 * scale, y: bodyTop + 90 * scale } }
  }[pose] || { l: { x: cx - 60 * scale, y: bodyTop + 100 * scale }, r: { x: cx + 60 * scale, y: bodyTop + 100 * scale } };

  const hipL = { x: cx - 16 * scale, y: bodyBottom - 40 * scale };
  const hipR = { x: cx + 16 * scale, y: bodyBottom - 40 * scale };
  const footL = { x: cx - (16 + legSpread * 2.2) * scale, y: groundY };
  const footR = { x: cx + (16 + legSpread * 2.2) * scale, y: groundY };

  parts.push(limb(hipL.x, hipL.y, footL.x, footL.y, 18 * scale));
  parts.push(limb(hipR.x, hipR.y, footR.x, footR.y, 18 * scale));
  parts.push(limb(shoulderL.x, shoulderL.y, armPose.l.x, armPose.l.y, 15 * scale));
  parts.push(limb(shoulderR.x, shoulderR.y, armPose.r.x, armPose.r.y, 15 * scale));

  // pear body
  parts.push(`<path d="M ${cx - bodyW * 0.72} ${bodyTop + 8 * scale} C ${cx - bodyW * 1.05} ${bodyBottom - 30 * scale}, ${cx - bodyW * 0.75} ${bodyBottom - 4 * scale}, ${cx - bodyW * 0.35} ${bodyBottom}
   L ${cx + bodyW * 0.35} ${bodyBottom} C ${cx + bodyW * 0.75} ${bodyBottom - 4 * scale}, ${cx + bodyW * 1.05} ${bodyBottom - 30 * scale}, ${cx + bodyW * 0.72} ${bodyTop + 8 * scale}
   Q ${cx} ${bodyTop - 14 * scale} ${cx - bodyW * 0.72} ${bodyTop + 8 * scale} Z"
   fill="${color}" stroke="${INK}" stroke-width="${OUTLINE * scale}" stroke-linejoin="round"/>`);

  // head (white, unlit)
  parts.push(`<circle cx="${cx}" cy="${headY}" r="${headR}" fill="${HEAD_FILL}" stroke="${INK}" stroke-width="${OUTLINE * scale}"/>`);
  parts.push(face(cx, headY, headR, mood, look));

  if (hat) {
    const hatY = headY - headR * 0.82;
    if (hat === 'cap') {
      parts.push(`<path d="M ${cx - headR * 0.95} ${hatY + 10 * scale} Q ${cx} ${hatY - headR * 0.55} ${cx + headR * 0.95} ${hatY + 10 * scale} L ${cx + headR * 1.35} ${hatY + 12 * scale} L ${cx + headR * 1.3} ${hatY + 22 * scale} L ${cx - headR * 0.95} ${hatY + 20 * scale} Z" fill="${' #3d7a5f'.trim()}" stroke="${INK}" stroke-width="${6 * scale}"/>`);
    } else if (hat === 'top') {
      parts.push(`<rect x="${cx - headR * 0.75}" y="${hatY - 46 * scale}" width="${headR * 1.5}" height="${44 * scale}" fill="#232323" stroke="${INK}" stroke-width="${5 * scale}"/><rect x="${cx - headR * 1.05}" y="${hatY - 6 * scale}" width="${headR * 2.1}" height="${12 * scale}" fill="#232323" stroke="${INK}" stroke-width="${5 * scale}"/>`);
    } else if (hat === 'crown') {
      parts.push(`<path d="M ${cx - headR * 0.7} ${hatY + 12 * scale} L ${cx - headR * 0.55} ${hatY - 30 * scale} L ${cx - headR * 0.2} ${hatY + 2 * scale} L ${cx} ${hatY - 36 * scale} L ${cx + headR * 0.2} ${hatY + 2 * scale} L ${cx + headR * 0.55} ${hatY - 30 * scale} L ${cx + headR * 0.7} ${hatY + 12 * scale} Z" fill="#d8a531" stroke="${INK}" stroke-width="${5 * scale}" stroke-linejoin="round"/>`);
    }
  }
  return parts.join('\n  ');
}

// ── Scene composition ───────────────────────────────────────────────────
// scene spec: { bg: [c1, c2], cast: [{pose, mood, x01, scale, hat, color, look}], caption, kicker, ground: {color} }
export function buildSceneSvg({ width, height, spec }) {
  const { bg = ['#f4e9d6', '#e2cfae'], cast = [], caption = '', kicker = '', ground = '#cbb692' } = spec || {};
  const groundY = height * 0.86;
  const elements = [];

  // warm paper gradient backdrop
  elements.push(`<defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/>
    </linearGradient>
  </defs>`);
  elements.push(`<rect width="${width}" height="${height}" fill="url(#bg)"/>`);

  // soft vignette circle for depth
  elements.push(`<ellipse cx="${width / 2}" cy="${groundY - height * 0.18}" rx="${width * 0.55}" ry="${height * 0.34}" fill="#ffffff" opacity="0.28"/>`);

  // ground
  elements.push(`<rect x="0" y="${groundY}" width="${width}" height="${height - groundY}" fill="${ground}"/>`);
  elements.push(`<line x1="0" y1="${groundY}" x2="${width}" y2="${groundY}" stroke="${INK}" stroke-width="6"/>`);

  for (const c of cast) {
    elements.push(character({
      x: Math.round(c.x01 * width),
      groundY: groundY - (c.lift || 0) * height,
      scale: (c.scale || 0.9) * (width / 1080) * 1.35,
      mood: c.mood || 'neutral',
      look: c.look || 0,
      pose: c.pose || 'idle',
      hat: c.hat || null,
      color: c.color || '#e8dcc8'
    }));
  }

  // caption plate (bottom-safe for burned captions)
  if (caption) {
    const capY = height * 0.94;
    elements.push(`<rect x="${width * 0.06}" y="${capY - 58}" width="${width * 0.88}" height="72" rx="18" fill="#110e08" opacity="0.88"/>`);
    elements.push(`<text x="${width / 2}" y="${capY - 10}" text-anchor="middle" font-family="Geist, Inter, Arial, sans-serif" font-weight="700" font-size="44" fill="#ffffff">${esc(caption)}</text>`);
  }
  if (kicker) {
    elements.push(`<text x="${width * 0.06}" y="${height * 0.12}" font-family="Geist, Inter, Arial, sans-serif" font-weight="700" font-size="52" fill="${INK}">${esc(kicker)}</text>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  ${elements.join('\n  ')}
</svg>`;
}

// ── Kinetic typography frame (kinetic mode) ─────────────────────────────
export function buildKineticSvg({ width, height, word, phrase, palette = ['#110e08', '#ccff00'], progress = 0 }) {
  const [bg, accent] = palette;
  const w = esc(word.toUpperCase());
  const fs = Math.min(height * 0.18, (width * 1.6) / Math.max(4, w.length) * 1.6);
  const y = height * 0.5;
  // subtle scale punch based on progress
  const scale = 1 + Math.max(0, 0.06 * Math.sin(progress * Math.PI));
  const elements = [];
  elements.push(`<rect width="${width}" height="${height}" fill="${bg}"/>`);
  // decorative underline bar
  elements.push(`<rect x="${width * 0.5 - width * 0.18}" y="${y + fs * 0.7}" width="${width * 0.36}" height="14" rx="7" fill="${accent}"/>`);
  elements.push(`<text x="${width / 2}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="Geist, Inter, Arial, sans-serif" font-weight="700" font-size="${Math.round(fs * scale)}" fill="#ffffff" letter-spacing="-0.5">${w}</text>`);
  if (phrase) {
    elements.push(`<text x="${width / 2}" y="${height * 0.78}" text-anchor="middle" font-family="Geist, Inter, Arial, sans-serif" font-weight="400" font-size="${Math.round(fs * 0.22)}" fill="#d9d9d9">${esc(phrase)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements.join('')}</svg>`;
}

// ── Process/ambient backgrounds ────────────────────────────────────────
export function buildProcessSvg({ width, height, stage, palette }) {
  const [c1, c2, accent] = palette;
  const elements = [];
  elements.push(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>`);
  elements.push(`<rect width="${width}" height="${height}" fill="url(#g)"/>`);
  const cx = width / 2, cy = height / 2;
  for (let i = 0; i < 3; i++) {
    const r = (Math.min(width, height) * 0.24) * (1 + i * 0.18);
    const sweep = 90 + stage * 40 + i * 60;
    elements.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${accent}" stroke-width="${12 - i * 3}" stroke-dasharray="${r * 2} ${r * 0.6}" stroke-linecap="round" transform="rotate(${sweep} ${cx} ${cy})" opacity="${0.85 - i * 0.2}"/>`);
  }
  elements.push(`<circle cx="${cx}" cy="${cy}" r="${Math.min(width, height) * 0.08}" fill="${accent}" opacity="0.9"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements.join('')}</svg>`;
}

export function buildAmbientSvg({ width, height, palette, seed = 0 }) {
  const [c1, c2, c3] = palette;
  const elements = [];
  elements.push(`<defs><radialGradient id="r" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>`);
  elements.push(`<rect width="${width}" height="${height}" fill="url(#r)"/>`);
  for (let i = 0; i < 4; i++) {
    const y = height * (0.55 + i * 0.11);
    const amp = height * (0.035 + i * 0.008);
    const dy = seed * 30 + i * 40;
    elements.push(`<path d="M 0 ${y} C ${width * 0.25} ${y - amp}, ${width * 0.45} ${y + amp}, ${width * 0.62} ${y - amp / 2} S ${width * 0.9} ${y + amp / 2}, ${width} ${y - amp / 4} L ${width} ${height} L 0 ${height} Z" fill="${c3}" opacity="${0.16 + i * 0.05}" transform="translate(0 ${Math.sin(dy) * 6})"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${elements.join('')}</svg>`;
}

// ── Rasterize any SVG string → PNG buffer/file ─────────────────────────
export async function rasterizeSvg(svgString, outPath, { width, height } = {}) {
  const buf = Buffer.from(svgString, 'utf8');
  let img = sharp(buf, { density: 96 });
  if (width && height) img = img.resize(width, height);
  await img.png().toFile(outPath);
  return outPath;
}
