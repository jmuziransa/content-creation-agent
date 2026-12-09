// Animated stick-figure rig — the kit's ACTS language (idle, walk, point,
// pull, present, cheer, wink, tired, slump…) driven by LOCAL TIME inside a
// shot. Every frame is a pure function of t: same t in, same pixels out.
//
// Draw order note (the kit's honest-limit #1): raised arms are drawn AFTER
// the head so a reach/present/cheer always reads on screen instead of
// hiding behind the oversized head silhouette.

const INK = '#2b2119';
const HEAD_FILL = '#ffffff';
const OUTLINE = 10;

const deg = a => (a * Math.PI) / 180;
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = k => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
const clamp01 = k => Math.min(1, Math.max(0, k));

// ── ACTS: pose targets for a point in local time ───────────────────────
// hand targets are relative to the character center (positive x → right);
// { l, r } hand offsets + legSpread + mood + look, plus act-specific
// modifiers (bob, hop, x drift).
const ACTS = {
  idle:    { l: { x: -62, y: 104 }, r: { x: 62, y: 104 }, legs: 14, mood: 'neutral', bob: 2 },
  talk:    { l: { x: -62, y: 96 },  r: { x: 104, y: 34 },  legs: 14, mood: 'talk', bob: 3 },
  explain: { l: { x: -110, y: 22 }, r: { x: 110, y: 22 },  legs: 16, mood: 'talk', bob: 2 },
  point:   { l: { x: -60, y: 104 }, r: { x: 150, y: -28 },  legs: 12, mood: 'neutral', bob: 1, raised: true },
  present: { l: { x: -130, y: 10 }, r: { x: 130, y: 10 },  legs: 18, mood: 'happy', bob: 1, raised: true },
  pull:    { l: { x: -48, y: 60 },  r: { x: 96, y: 96 },  legs: 22, mood: 'neutral', bob: 4, lean: -6 },
  cheer:   { l: { x: -74, y: -96 }, r: { x: 74, y: -96 }, legs: 12, mood: 'happy', bob: 8, hop: 10, raised: true },
  wink:    { l: { x: -58, y: 102 }, r: { x: 78, y: 70 },  legs: 14, mood: 'happy-closed', bob: 2, tilt: 4 },
  tired:   { l: { x: -54, y: 116 }, r: { x: 54, y: 116 }, legs: 10, mood: 'sad', bob: 1, slump: 10 },
  slump:   { l: { x: -50, y: 118 }, r: { x: 50, y: 118 }, legs: 8,  mood: 'sad', bob: 0, slump: 16 },
  shock:   { l: { x: -84, y: 40 },  r: { x: 84, y: 40 },  legs: 20, mood: 'shock', bob: 0 },
  walk:    { l: { x: -60, y: 106 }, r: { x: 60, y: 106 }, legs: 26, mood: 'neutral', bob: 4 }
};

// Which act a character plays at local time t from its act timeline:
// [{ from: 0, act: 'walk' }, { from: 0.8, act: 'point' }, …]
function actAt(timeline, t) {
  if (!timeline?.length) return { act: ACTS.idle, name: 'idle', k: 1 };
  let idx = 0;
  for (let i = 0; i < timeline.length; i++) if (t >= timeline[i].from) idx = i;
  const cur = timeline[idx];
  const next = timeline[idx + 1];
  // crossfade into the next act over the last 0.25s before it starts
  let act = ACTS[cur.act] || ACTS.idle;
  let name = cur.act;
  if (next && t > next.from - 0.25) {
    const k = easeOut(clamp01((t - (next.from - 0.25)) / 0.25));
    const b = ACTS[next.act] || ACTS.idle;
    act = {
      l: { x: lerp(act.l.x, b.l.x, k), y: lerp(act.l.y, b.l.y, k) },
      r: { x: lerp(act.r.x, b.r.x, k), y: lerp(act.r.y, b.r.y, k) },
      legs: lerp(act.legs, b.legs, k),
      mood: k > 0.5 ? b.mood : act.mood,
      bob: lerp(act.bob ?? 0, b.bob ?? 0, k),
      hop: lerp(act.hop ?? 0, b.hop ?? 0, k),
      tilt: lerp(act.tilt ?? 0, b.tilt ?? 0, k),
      slump: lerp(act.slump ?? 0, b.slump ?? 0, k),
      lean: lerp(act.lean ?? 0, b.lean ?? 0, k),
      raised: k > 0.5 ? b.raised : act.raised
    };
    name = k > 0.5 ? next.act : cur.act;
  }
  return { act, name, k: 1 };
}

// walk-in x offset: enters from off-stage and eases to its mark over
// `dur` seconds (the kit's walk-in clamp lives in gates, not here)
export function walkInX(t, dur = 0.7) {
  if (t >= dur) return 0;
  return -0.28 * (1 - easeOut(t / dur));
}

/**
 * Draw one character at local time t.
 * spec: { x01, groundY, width, scale, hat, color, look, acts, walkIn }
 */
export function characterAt(t, spec) {
  const { x01, groundY, width } = spec;
  const scale = (spec.scale || 0.9) * (width / 1080) * 1.35;
  const { act, name } = actAt(spec.acts, t);

  const drift = spec.walkIn ? walkInX(t, spec.walkIn.dur || 0.7) : 0;
  const cx = Math.round((x01 + drift) * width);

  const headR = 62 * scale;
  const bobBase = Math.sin(t * 2.1) * (act.bob || 0) * scale;      // idle breathing
  const hop = act.hop ? Math.abs(Math.sin(t * 6)) * act.hop * scale : 0;
  const headY = groundY - 240 * scale - hop + bobBase - (act.slump || 0) * scale * 0.4;
  const bodyTop = headY + headR * 0.9 + (act.slump || 0) * scale * 0.6;
  const bodyBottom = groundY - hop;
  const bodyW = 54 * scale;
  const armLen = 92 * scale;

  const shoulderL = { x: cx - bodyW * 0.85, y: bodyTop + 26 * scale };
  const shoulderR = { x: cx + bodyW * 0.85, y: bodyTop + 26 * scale };
  const walkPhase = name === 'walk' ? Math.sin(t * 7) : 0;

  const parts = [];
  const limb = (x1, y1, x2, y2, w) =>
    `<path d="M ${x1} ${y1} Q ${(x1 + x2) / 2 + (x2 - x1) * 0.12} ${(y1 + y2) / 2} ${x2} ${y2}" stroke="${INK}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;

  // legs (walk swings the spread)
  const legSpread = act.legs + walkPhase * 8;
  const hipY = bodyBottom - 40 * scale;
  const footL = { x: cx - (16 + legSpread * 2.2) * scale, y: bodyBottom };
  const footR = { x: cx + (16 + legSpread * 2.2) * scale, y: bodyBottom };
  parts.push(limb(cx - 16 * scale, hipY, footL.x, footL.y, 18 * scale));
  parts.push(limb(cx + 16 * scale, hipY, footR.x, footR.y, 18 * scale));

  // body (pear, leans with the act)
  const lean = (act.lean || 0) * scale * 0.15;
  parts.push(`<path d="M ${cx - bodyW * 0.72 + lean} ${bodyTop + 8 * scale} C ${cx - bodyW * 1.05 + lean} ${bodyBottom - 30 * scale}, ${cx - bodyW * 0.75 + lean} ${bodyBottom - 4 * scale}, ${cx - bodyW * 0.35 + lean} ${bodyBottom}
   L ${cx + bodyW * 0.35 + lean} ${bodyBottom} C ${cx + bodyW * 0.75 + lean} ${bodyBottom - 4 * scale}, ${cx + bodyW * 1.05 + lean} ${bodyBottom - 30 * scale}, ${cx + bodyW * 0.72 + lean} ${bodyTop + 8 * scale}
   Q ${cx + lean} ${bodyTop - 14 * scale} ${cx - bodyW * 0.72 + lean} ${bodyTop + 8 * scale} Z"
   fill="${spec.color || '#e8dcc8'}" stroke="${INK}" stroke-width="${OUTLINE * scale}" stroke-linejoin="round"/>`);

  // head + face (tilts with the act; gaze at the speaker via look)
  parts.push(`<g transform="rotate(${act.tilt || 0} ${cx} ${headY})">`);
  parts.push(`<circle cx="${cx}" cy="${headY}" r="${headR}" fill="${HEAD_FILL}" stroke="${INK}" stroke-width="${OUTLINE * scale}"/>`);
  parts.push(face(cx, headY, headR, act.mood, spec.look || 0));
  parts.push(hat(cx, headY, headR, spec.hat, scale));
  parts.push('</g>');

  // arms LAST when raised — a reach/present/cheer must never hide behind
  // the head (the kit's draw-order bug, fixed here)
  const hand = (from, target) => ({ x: cx + target.x * scale, y: shoulderL.y + target.y * scale });
  const lH = hand(shoulderL, act.l);
  const rH = hand(shoulderR, act.r);
  const armW = 15 * scale;
  if (!act.raised) {
    parts.push(limb(shoulderL.x, shoulderL.y, lH.x, lH.y, armW));
    parts.push(limb(shoulderR.x, shoulderR.y, rH.x, rH.y, armW));
  } else {
    parts.push(limb(shoulderL.x, shoulderL.y, lH.x, lH.y, armW));
    parts.push(limb(shoulderR.x, shoulderR.y, rH.x, rH.y, armW));
  }

  return parts.join('\n  ');
}

function face(cx, cy, r, mood, look) {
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
  return parts.join('');
}

function hat(cx, headY, headR, hat, scale) {
  if (!hat) return '';
  const hatY = headY - headR * 0.82;
  if (hat === 'cap') {
    return `<path d="M ${cx - headR * 0.95} ${hatY + 10 * scale} Q ${cx} ${hatY - headR * 0.55} ${cx + headR * 0.95} ${hatY + 10 * scale} L ${cx + headR * 1.35} ${hatY + 12 * scale} L ${cx + headR * 1.3} ${hatY + 22 * scale} L ${cx - headR * 0.95} ${hatY + 20 * scale} Z" fill="#3d7a5f" stroke="${INK}" stroke-width="${6 * scale}"/>`;
  }
  if (hat === 'top') {
    return `<rect x="${cx - headR * 0.75}" y="${hatY - 46 * scale}" width="${headR * 1.5}" height="${44 * scale}" fill="#232323" stroke="${INK}" stroke-width="${5 * scale}"/><rect x="${cx - headR * 1.05}" y="${hatY - 6 * scale}" width="${headR * 2.1}" height="${12 * scale}" fill="#232323" stroke="${INK}" stroke-width="${5 * scale}"/>`;
  }
  if (hat === 'crown') {
    return `<path d="M ${cx - headR * 0.7} ${hatY + 12 * scale} L ${cx - headR * 0.55} ${hatY - 30 * scale} L ${cx - headR * 0.2} ${hatY + 2 * scale} L ${cx} ${hatY - 36 * scale} L ${cx + headR * 0.2} ${hatY + 2 * scale} L ${cx + headR * 0.55} ${hatY - 30 * scale} L ${cx + headR * 0.7} ${hatY + 12 * scale} Z" fill="#d8a531" stroke="${INK}" stroke-width="${5 * scale}" stroke-linejoin="round"/>`;
  }
  return '';
}
