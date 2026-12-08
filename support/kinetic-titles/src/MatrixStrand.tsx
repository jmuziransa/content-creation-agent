import React from "react";
import {
  AbsoluteFill,
  interpolate,
  useCurrentFrame,
  random,
} from "remotion";

/**
 * MatrixStrand
 *
 * One rain strand per letter. Single pass: `word` deposits directly.
 *
 * Multi-pass mode via `passes` prop: each pass starts immediately after the
 * previous finishes (+ optional `gap`). Passes share the rightmost column —
 * so pass 2's first char overlaps pass 1's last char, replacing it.
 *
 * Example: passes=[{chars:"M@"},{chars:"att",gap:5}] → M deposits, then @
 * deposits, then immediately a new wave arrives: 'a' replaces '@' while 't','t'
 * extend right — spelling "Matt".
 *
 * Position shorthand: centerX 0.1=col1 … 0.5=center … 0.9=col9
 */

const MATRIX_CHARS =
  "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const CELL = 60;
const ROWS = 18;           // 18 × 60 = 1080px
const FRAME_W = 1920;
const STREAM_SPEED = 0.25;
const STREAM_LEN = 7;
const STAGGER = 20;        // frames between strands in the same pass
const DEPOSIT_DELAY = 4;
const RESOLVE_DURATION = 16;

const headArrival = (row: number) =>
  Math.ceil((row + STREAM_LEN) / STREAM_SPEED);

interface PassDef {
  chars: string;
  /** Frames after previous pass's last deposit before this pass starts. Default: 5 */
  gap?: number;
  /** If true, this pass replaces the previous pass's columns from the start (full column reset). Default: false (overlap at last col) */
  replace?: boolean;
  /** Absolute column index override — this pass starts at this column regardless of previous pass. */
  startCol?: number;
}

interface SlideGroup {
  /** Column indices that should translate when triggered */
  cols: number[];
  /** Slide starts when the latest strand at this column deposits */
  triggerCol: number;
  /** How many columns to translate (negative = left) */
  delta: number;
  /** Duration of the slide in frames. Default: 12 */
  duration?: number;
}

interface Props {
  word?: string;
  maskWord?: string;
  passes?: PassDef[];
  centerX?: number;
  targetRowFrac?: number;
  colSpacing?: number;
  resolveDelay?: number;
  resolveStagger?: number;
  /** Randomize which strand in each pass starts first instead of strict left-to-right */
  randomizeOrder?: boolean;
  /** Frames between strands in the same pass. Default: 20 */
  stagger?: number;
  /** Groups of columns that slide when a trigger column's strand deposits */
  slideGroups?: SlideGroup[];
}

interface StrandSpec {
  maskChar: string;
  finalChar: string;
  colIdx: number;
  delay: number;
  globalIdx: number;
}

function shuffleIndices(n: number, seed: string): number[] {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(random(`${seed}-${i}`) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildSpecs(
  props: Props,
  H: number // headArrival(targetRow) + DEPOSIT_DELAY
): StrandSpec[] {
  const { passes, word = "Dave", maskWord, randomizeOrder, stagger = STAGGER } = props;
  const specs: StrandSpec[] = [];

  if (passes && passes.length > 0) {
    let passStart = 0;
    let colOffset = 0;
    let passStartCol = 0; // tracks where the current pass's first col is

    for (let p = 0; p < passes.length; p++) {
      const pass = passes[p];
      if (pass.startCol !== undefined) colOffset = pass.startCol;
      passStartCol = colOffset;

      // Build col-aware list: spaces advance the column but create no strand
      const pairs: { char: string; col: number }[] = [];
      let ci = colOffset;
      for (const ch of pass.chars.split("")) {
        if (ch !== " ") pairs.push({ char: ch, col: ci });
        ci++;
      }

      const staggerOrder = randomizeOrder
        ? shuffleIndices(pairs.length, `pass-${p}`)
        : pairs.map((_, i) => i);

      for (let i = 0; i < pairs.length; i++) {
        specs.push({
          maskChar: pairs[i].char,
          finalChar: pairs[i].char,
          colIdx: pairs[i].col,
          delay: passStart + staggerOrder[i] * stagger,
          globalIdx: specs.length,
        });
      }

      // When does the last strand of this pass deposit?
      const lastDelay = passStart + (pairs.length > 0 ? Math.max(...staggerOrder) * stagger : 0);
      const lastDep = lastDelay + H;

      // Next pass starts right after + gap
      const gap = passes[p + 1]?.gap ?? 5;
      passStart = lastDep + gap;

      // replace: next pass resets to this pass's start col (full column replacement)
      // default: next pass's first char overlaps this pass's last non-space col
      const lastCol = pairs[pairs.length - 1]?.col ?? colOffset;
      if (passes[p + 1]?.replace) {
        colOffset = passStartCol;
      } else {
        colOffset = lastCol;
      }
    }
  } else {
    const finalLetters = word.split("").filter(c => c !== " ");
    const maskLetters = (maskWord ?? word).split("").filter(c => c !== " ");
    const wordOrder = randomizeOrder
      ? shuffleIndices(finalLetters.length, "word")
      : finalLetters.map((_, i) => i);
    finalLetters.forEach((ch, i) => {
      specs.push({
        finalChar: ch,
        maskChar: maskLetters[i] ?? ch,
        colIdx: i,
        delay: wordOrder[i] * stagger,
        globalIdx: i,
      });
    });
  }

  return specs;
}

export const MatrixStrand: React.FC<Props> = ({
  word = "Dave",
  maskWord,
  passes,
  centerX = 0.8,
  targetRowFrac = 0.5,
  colSpacing = 1.2,
  resolveDelay = 30,
  resolveStagger = 12,
  randomizeOrder = false,
  stagger,
  slideGroups,
}) => {
  const frame = useCurrentFrame();
  const targetRow = Math.round(targetRowFrac * (ROWS - 1));
  const colStep = Math.round(CELL * colSpacing);
  const H = headArrival(targetRow) + DEPOSIT_DELAY;

  const specs = buildSpecs({ word, maskWord, passes, randomizeOrder, stagger }, H);

  // Column layout
  const maxColIdx = Math.max(...specs.map(s => s.colIdx));
  const totalWidth = maxColIdx * colStep;
  const startX = Math.round(FRAME_W * centerX - totalWidth / 2);

  const colLeft = (ci: number) => startX + ci * colStep - Math.round(CELL / 2);
  const colCenter = (ci: number) => startX + ci * colStep;

  // Runtime strand state
  const strands = specs.map(spec => {
    const ef = frame - spec.delay;
    const isActive = ef >= 0;
    const headPos = isActive ? ef * STREAM_SPEED - STREAM_LEN : -(STREAM_LEN + 2);
    const depFrame = spec.delay + H;
    return {
      ...spec,
      headPos,
      isActive,
      depFrame,
      isDeposited: frame >= depFrame,
    };
  });

  // For resolve (maskWord mode): starts after ALL strands deposit
  const lastDepFrame = Math.max(...strands.map(s => s.depFrame));
  const rsFrame = (idx: number) => lastDepFrame + resolveDelay + idx * resolveStagger;
  const reFrame = (idx: number) => rsFrame(idx) + RESOLVE_DURATION;

  // Slide offsets: map colIdx → { start, px, duration }
  const colSlide = new Map<number, { start: number; px: number; dur: number }>();
  if (slideGroups) {
    for (const sg of slideGroups) {
      const trigger = strands.filter(s => s.colIdx === sg.triggerCol);
      if (trigger.length === 0) continue;
      const start = Math.max(...trigger.map(s => s.depFrame));
      const px = sg.delta * colStep;
      const dur = sg.duration ?? 12;
      for (const col of sg.cols) colSlide.set(col, { start, px, dur });
    }
  }

  const slideX = (colIdx: number) => {
    const s = colSlide.get(colIdx);
    if (!s) return 0;
    return interpolate(frame, [s.start, s.start + s.dur], [0, s.px], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  };

  const cells: React.ReactNode[] = [];

  for (const strand of strands) {
    const cl = colLeft(strand.colIdx);

    // Is a later strand at the same column already deposited?
    const superseded = strands.some(
      s2 => s2.colIdx === strand.colIdx && s2.delay > strand.delay && s2.isDeposited
    );

    for (let row = 0; row < ROWS; row++) {
      const dHead = strand.headPos - row;
      const inStream = dHead >= 0 && dHead < STREAM_LEN;
      const isHead = dHead >= 0 && dHead < 1.5;
      const isTargetRow = row === targetRow;

      const bright = inStream
        ? interpolate(dHead, [0, STREAM_LEN], [1, 0.05], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })
        : 0;

      // ── Deposited / resolving letter ─────────────────────────────────
      if (isTargetRow && strand.isDeposited && !superseded) {
        const hasMask = strand.maskChar !== strand.finalChar;
        const rs = rsFrame(strand.globalIdx);
        const re = reFrame(strand.globalIdx);
        const isResolving = hasMask && frame >= rs && frame < re;
        const isResolved = !hasMask || frame >= re;

        let displayChar: string;
        let color: string;
        let shadow: string;
        let fontSize = CELL * 1.1;

        if (isResolving) {
          const cycleF = Math.floor(frame / 2);
          const fl = random(`res-${strand.globalIdx}-${cycleF}`);
          const progress = (frame - rs) / RESOLVE_DURATION;
          displayChar =
            fl > 1 - progress * 0.6
              ? strand.finalChar
              : MATRIX_CHARS[
                  Math.floor(
                    random(`rm-${strand.globalIdx}-${cycleF}`) * MATRIX_CHARS.length
                  )
                ];
          color =
            fl > 1 - progress * 0.6
              ? `rgba(255,255,255,${0.4 + progress * 0.6})`
              : `rgba(0,255,65,${0.6 + progress * 0.4})`;
          shadow = `0 0 ${8 + progress * 20}px #00ff41, 0 0 ${16 + progress * 20}px #008f11`;
          fontSize = CELL * (1.0 + progress * 0.15);
        } else {
          const flashAge = frame - (hasMask && isResolved ? re : strand.depFrame);
          const flashFade = interpolate(flashAge, [0, 14], [1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          displayChar = isResolved ? strand.finalChar : strand.maskChar;
          color = "#fff";
          const eg = flashFade * 55;
          shadow = `0 0 ${8 + eg}px #00ff41, 0 0 ${18 + eg}px #00ff41, 0 0 38px #008f11`;
          fontSize = CELL * (1.1 + flashFade * 0.08);
        }

        const tx = slideX(strand.colIdx);
        cells.push(
          <div
            key={`${strand.globalIdx}-${row}`}
            style={{
              position: "absolute",
              left: cl,
              top: row * CELL,
              width: CELL,
              height: CELL,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              color,
              fontSize,
              fontWeight: 700,
              fontFamily: "'Courier New', 'MS Gothic', monospace",
              textShadow: shadow,
              zIndex: 4,
              transform: tx !== 0 ? `translateX(${tx}px)` : undefined,
            }}
          >
            {displayChar}
          </div>
        );
        continue;
      }

      // ── Active stream ─────────────────────────────────────────────────
      if (inStream) {
        const isPayload =
          isTargetRow && !strand.isDeposited && dHead >= 0 && dHead < 1.5;

        let ch: string;
        let color: string;
        let shadow = "none";
        let size = CELL * 0.85;
        // Elevate z-index when crossing the target row to cover old deposited chars
        const zIdx = isTargetRow ? 5 : 1;

        if (isPayload) {
          ch = strand.maskChar;
          color = "#fff";
          shadow = "0 0 12px #00ff41, 0 0 28px #00ff41, 0 0 52px #008f11";
          size = CELL * 1.12;
        } else {
          ch = MATRIX_CHARS[
            Math.floor(
              random(`r-${strand.globalIdx}-${row}-${Math.floor(frame / 3)}`) *
                MATRIX_CHARS.length
            )
          ];
          const g = Math.floor(80 + bright * 175);
          color = isHead
            ? `rgba(180, 255, 180, ${bright})`
            : `rgba(0, ${g}, ${Math.floor(g * 0.25)}, ${bright * 0.9})`;
          if (isHead) shadow = "0 0 10px #aaffaa, 0 0 22px #88ff88";
        }

        cells.push(
          <div
            key={`${strand.globalIdx}-${row}`}
            style={{
              position: "absolute",
              left: cl,
              top: row * CELL,
              width: CELL,
              height: CELL,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              color,
              fontSize: size,
              fontWeight: isHead ? 600 : 400,
              fontFamily: "'Courier New', 'MS Gothic', monospace",
              textShadow: shadow,
              zIndex: zIdx,
            }}
          >
            {ch}
          </div>
        );
      }
    }
  }

  // Unique cols for guide lines
  const uniqueCols = [...new Set(specs.map(s => s.colIdx))];

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      {uniqueCols.map(ci => (
        <div
          key={`guide-${ci}`}
          style={{
            position: "absolute",
            left: colCenter(ci) - 1,
            top: 0,
            width: 2,
            height: 1080,
            background:
              "linear-gradient(to bottom, transparent, rgba(0,255,65,0.04) 20%, rgba(0,255,65,0.08) 50%, rgba(0,255,65,0.04) 80%, transparent)",
            zIndex: 0,
          }}
        />
      ))}
      {cells}
    </AbsoluteFill>
  );
};
