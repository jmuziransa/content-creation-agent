// Style engines — the measured style constants distilled from the two kits
// shipped in this package (kits/ricksclips-style, kits/stickman-whatif-studio).
// The stickman/kinetic harnesses import these so the rendered output follows
// the style bible: cut cadence, cast language, motion layers, audio targets.
//
// Sources:
//  - kits/ricksclips-style/RULEBOOK.md (locked character style, motion rules)
//  - kits/ricksclips-style/docs/01_STYLE_BIBLE.md (characters, captions, camera)
//  - kits/ricksclips-style/docs/07_RICKS_DEEP_STUDY.md (measured targets)
//  - kits/stickman-whatif-studio/stickman_guide.md (story skeleton, cadence)

export const STICKMAN_STYLE = {
  // Cut cadence (RULEBOOK §E): a cut every 1.5–2.5s
  cutBoundsSeconds: [1.5, 2.5],
  // Face stays pure white in every scene; characters unlit (STYLE BIBLE §D)
  faceUnlit: true,
  // Poses from the locked character set
  poses: ["idle", "talk", "explain", "point", "up", "run", "shrug", "sit"],
  moods: ["neutral", "talk", "happy", "shock", "sad", "angry", "happy-closed"],
  hats: [null, "cap", "top", "crown"],
  // Cast sizing (scale relative to frame width)
  castScale: { single: 1.0, duo: 0.95 },
  // Extras: 3+ characters on screen in ≥25% of frames (RULEBOOK §D)
  crowdEvery: 4, // every 4th scene gets a third character
  // Audio targets (RULEBOOK §C): master -14 LUFS, end 0.3s after last word
  loudness: { integratedLufs: -14, truePeak: -2 },
  // Word rate (RULEBOOK §B): 145–250 words, ~3.7 words/s
  wordsPerSecond: 3.7,
  // Story skeleton (stickman_guide + RULEBOOK §B):
  // hook → "You see," context → mockery beats → escalation →
  // "Wait, …?" beat → twist → analogy → callback ending. No CTA.
  skeleton: [
    "hook",
    "context",
    "escalation",
    "wait",
    "twist",
    "analogy",
    "callback"
  ]
};

export const KINETIC_STYLE = {
  // 1–2 word captions at a time, active-word highlight
  wordsPerCaption: 2,
  activeHighlight: true,
  // Type punch: slight scale on word entry
  popScale: 1.06
};

// Deterministic cast direction for a scene beat (used by harnesses)
export function directScene(scene, idx) {
  const s = STICKMAN_STYLE;
  const seed = (idx + String(scene.narration || "").length) % 8;
  const crowd = idx % s.crowdEvery === s.crowdEvery - 1;
  const cast = [
    { pose: s.poses[seed], mood: s.moods[seed], x01: 0.5, hat: s.hats[seed], scale: s.castScale.single }
  ];
  if (!crowd) {
    cast.push({ pose: s.poses[(seed + 3) % 8], mood: s.moods[(seed + 4) % 8], x01: 0.72, hat: s.hats[(seed + 2) % 8], scale: s.castScale.duo });
  }
  return {
    cast,
    kind: scene.kind,
    kicker: scene.kind === "hook" ? "HOOK" : scene.kind === "cta" ? "OUT" : `BEAT ${idx}`
  };
}
