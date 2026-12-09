// Gates — the kit's pre-render inspection (LOGIC FLOOR CAMIN CAMFACE CROP
// OCCL FGBLOCK), reduced to what a 2D SVG staging can violate:
//
//   CROP   a character leaves the visible frame under the shot's camera
//          zoom → auto-clamp x back inside with margin
//   LOGIC  two characters overlap (their bodies collide) → push apart
//   FLOOR  a character's feet end above the ground line (lifted scale
//          mistake) → pin to the ground
//
// Every violation found is fixed in place and recorded — the render never
// proceeds with a broken stage, and the QA stage reports the gate count.

const MARGIN = 0.06;      // keep bodies this far inside the frame (0..1)
const MIN_GAP = 0.14;     // minimum x-separation between two bodies (0..1)

export function runGates(shots) {
  const findings = [];
  for (const shot of shots) {
    const zoom = shot.cam.zoom || 1;
    // CROP: visible span shrinks with zoom; clamp every member inside it
    for (const c of shot.cast) {
      const half = MARGIN / zoom;
      if (c.x01 < half) { findings.push({ shot: shot.name, gate: 'CROP', who: c.name, fix: `x ${c.x01.toFixed(2)}→${half}` }); c.x01 = half; }
      const upper = 1 - half;
      if (c.x01 > upper) { findings.push({ shot: shot.name, gate: 'CROP', who: c.name, fix: `x ${c.x01.toFixed(2)}→${upper}` }); c.x01 = upper; }
      // FLOOR: lifted feet must sit ON the ground, not float above it
      if ((c.lift || 0) < 0) { findings.push({ shot: shot.name, gate: 'FLOOR', who: c.name, fix: `lift ${c.lift}→0` }); c.lift = 0; }
    }
    // LOGIC: pairwise separation between cast members
    for (let i = 0; i < shot.cast.length; i++) {
      for (let j = i + 1; j < shot.cast.length; j++) {
        const a = shot.cast[i], b = shot.cast[j];
        if (Math.abs(a.x01 - b.x01) < MIN_GAP) {
          const mid = (a.x01 + b.x01) / 2;
          a.x01 = Math.max(MARGIN, mid - MIN_GAP / 2);
          b.x01 = Math.min(1 - MARGIN, mid + MIN_GAP / 2);
          findings.push({ shot: shot.name, gate: 'LOGIC', who: `${a.name}/${b.name}`, fix: `pushed apart to ±${(MIN_GAP / 2).toFixed(2)}` });
        }
      }
    }
  }
  return findings;
}
