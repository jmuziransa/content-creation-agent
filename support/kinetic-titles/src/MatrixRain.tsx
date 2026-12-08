import React from "react";
import {
  AbsoluteFill,
  interpolate,
  useCurrentFrame,
  random,
} from "remotion";

/**
 * MatrixRain v4 — Rain streams carry ALL letters, including subtitle.
 *
 * Each target letter rides at position 5 in its column's rain stream.
 * The first 4 characters cycle as a lead-in. When the payload slot
 * passes through the target row, the letter is deposited.
 *
 * "ro" stays pixel-locked at center.
 * "2026" and "Mt Bachelor, OR" also stream on via rain deposits.
 * 8 seconds (240 frames at 30fps).
 */

const PHASES = [
  { left: "", right: "" },
  { left: "Tethe", right: "w" },
  { left: "PickleB", right: "s" },
  { left: "SnoB", right: "s" },
];

const MATRIX_CHARS =
  "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲンABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const COLS = 48;
const ROWS = 27;
const CELL_W = 1920 / COLS;
const CELL_H = 1080 / ROWS;

const RO_ROW = Math.floor(ROWS / 2);
const RO_COL_R = Math.floor(COLS / 2) - 1;
const RO_COL_O = Math.floor(COLS / 2);

// 8-second timing (240 frames @ 30fps):
//   Tetherow ~2.5s, PickleBros ~1.5s, SnoBros holds ~3s
const TRIGGERS = [5, 75, 120];

const PAYLOAD_POS = 4;

// Subtitle config — delivered by rain streams
const SUB_ROW_1 = RO_ROW + 4; // "2026" row
const SUB_ROW_2 = RO_ROW + 6; // "Mt Bachelor, OR" row
const SUB_TRIGGER_1 = 130; // streams start carrying "2026"
const SUB_TRIGGER_2 = 148; // streams start carrying "Mt Bachelor, OR"
const SUB_TEXT_1 = "2026";
const SUB_TEXT_2 = "Mt Bachelor, OR";
const SUB1_START = Math.floor(COLS / 2 - SUB_TEXT_1.length / 2);
const SUB2_START = Math.floor(COLS / 2 - SUB_TEXT_2.length / 2);

function getTargetChar(phaseIndex: number, col: number): string | null {
  if (phaseIndex <= 0 || phaseIndex >= PHASES.length) return null;
  const phase = PHASES[phaseIndex];
  const leftStart = RO_COL_R - phase.left.length;
  if (col >= leftStart && col < RO_COL_R) return phase.left[col - leftStart];
  const rightStart = RO_COL_O + 1;
  if (col >= rightStart && col < rightStart + phase.right.length)
    return phase.right[col - rightStart];
  return null;
}

function getSubtitleChar(
  col: number,
  text: string,
  startCol: number
): string | null {
  const idx = col - startCol;
  if (idx < 0 || idx >= text.length) return null;
  const ch = text[idx];
  return ch === " " ? null : ch;
}

function getDepositFrame(
  speed: number,
  streamLen: number,
  offset: number,
  afterFrame: number,
  targetRow: number = RO_ROW
): number {
  const period = ROWS + streamLen + 12;
  const targetRaw = targetRow + PAYLOAD_POS + streamLen;
  const kFloat = (afterFrame * speed - targetRaw + offset) / period;
  const k = Math.max(0, Math.ceil(kFloat));
  return Math.ceil((targetRaw + k * period - offset) / speed);
}

export const MatrixRain: React.FC = () => {
  const frame = useCurrentFrame();

  const cols: React.ReactNode[] = [];
  for (let c = 0; c < COLS; c++) {
    cols.push(<RainCol key={c} col={c} frame={frame} />);
  }

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(ellipse at center, transparent 30%, rgba(0,0,0,0.7) 100%)",
          zIndex: 10,
          pointerEvents: "none",
        }}
      />
      {cols}
    </AbsoluteFill>
  );
};

const RainCol: React.FC<{ col: number; frame: number }> = ({ col, frame }) => {
  const isRoR = col === RO_COL_R;
  const isRoO = col === RO_COL_O;
  const isRo = isRoR || isRoO;

  // Natural stream speeds for 8-second timing
  const speed = 0.8 + random(`sp-${col}`) * 0.6;
  const sLen = Math.max(8, 6 + Math.floor(random(`sl-${col}`) * 8));
  const sOff = random(`so-${col}`) * 60;
  const period = ROWS + sLen + 12;

  const headPos = ((frame * speed + sOff) % period) - sLen;

  // === Main word letter state ===
  let currentLetter: string | null = null;
  let depositedAt = -999;
  let carryingLetter: string | null = null;
  let clearingAt = -999; // frame when a letter starts fading out (clearing to null)

  if (!isRo) {
    for (let t = 0; t < TRIGGERS.length; t++) {
      if (frame < TRIGGERS[t]) break;

      const newChar = getTargetChar(t + 1, col);
      const oldChar = t === 0 ? null : getTargetChar(t, col);
      if (newChar === oldChar) continue;

      const depFrame = getDepositFrame(speed, sLen, sOff, TRIGGERS[t], RO_ROW);

      if (frame >= depFrame) {
        currentLetter = newChar;
        depositedAt = depFrame;
        carryingLetter = null;
        clearingAt = -999;
      } else {
        if (newChar === null) {
          // Letter is being cleared — fade out immediately, don't carry null
          clearingAt = TRIGGERS[t];
        } else {
          carryingLetter = newChar;
        }
        break;
      }
    }
  }

  // === Subtitle state ===
  let sub1Char: string | null = null;
  let sub1DepAt = -999;
  let sub1Carrying: string | null = null;

  let sub2Char: string | null = null;
  let sub2DepAt = -999;
  let sub2Carrying: string | null = null;

  const s1Target = getSubtitleChar(col, SUB_TEXT_1, SUB1_START);
  if (s1Target && frame >= SUB_TRIGGER_1) {
    const depFrame = getDepositFrame(speed, sLen, sOff, SUB_TRIGGER_1, SUB_ROW_1);
    if (frame >= depFrame) {
      sub1Char = s1Target;
      sub1DepAt = depFrame;
    } else {
      sub1Carrying = s1Target;
    }
  }

  const s2Target = getSubtitleChar(col, SUB_TEXT_2, SUB2_START);
  if (s2Target) {
    // If this column also has a sub1 target, wait until sub1 is deposited
    let effectiveTrigger = SUB_TRIGGER_2;
    if (s1Target) {
      const sub1DepFrame = getDepositFrame(
        speed, sLen, sOff, SUB_TRIGGER_1, SUB_ROW_1
      );
      effectiveTrigger = Math.max(SUB_TRIGGER_2, sub1DepFrame + 2);
    }
    if (frame >= effectiveTrigger) {
      const depFrame = getDepositFrame(
        speed, sLen, sOff, effectiveTrigger, SUB_ROW_2
      );
      if (frame >= depFrame) {
        sub2Char = s2Target;
        sub2DepAt = depFrame;
      } else {
        sub2Carrying = s2Target;
      }
    }
  }

  // Active carry: what the stream is currently carrying (priority order)
  const activeCarry = carryingLetter || sub1Carrying || sub2Carrying;

  const cells: React.ReactNode[] = [];

  for (let row = 0; row < ROWS; row++) {
    const dHead = headPos - row;
    const inStream = dHead >= 0 && dHead < sLen;
    const isHead = dHead >= 0 && dHead < 1.5;
    const isTR = row === RO_ROW;
    const slotIdx = Math.round(dHead);
    const bright =
      inStream
        ? interpolate(dHead, [0, sLen], [1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })
        : 0;

    // ── "ro" ──
    if (isRo && isTR) {
      const roOp = interpolate(frame, [0, 15], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const glow = interpolate(frame, [0, TRIGGERS[0] + 30], [0.3, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const pulse = isHead ? 1.3 : 1;
      cells.push(
        <div
          key={row}
          style={{
            position: "absolute",
            left: col * CELL_W,
            top: row * CELL_H,
            width: CELL_W,
            height: CELL_H,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            color: "#fff",
            fontSize: CELL_W * 1.15 * pulse,
            fontWeight: 700,
            fontFamily: "'Courier New', 'MS Gothic', monospace",
            textShadow: `0 0 ${8 * glow * pulse}px #00ff41, 0 0 ${20 * glow * pulse}px #00ff41, 0 0 ${40 * glow}px #008f11`,
            zIndex: 5,
            opacity: roOp,
          }}
        >
          {isRoR ? "r" : "o"}
        </div>
      );
      continue;
    }

    // ── Deposited main word letter ──
    if (isTR && currentLetter !== null) {
      // Fade out letters being cleared (e.g., "P","i","c" when PickleBros→SnoBros)
      let clearOpacity = 1;
      if (clearingAt > 0) {
        clearOpacity = interpolate(frame, [clearingAt, clearingAt + 12], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        if (clearOpacity <= 0) continue;
      }

      const age = frame - depositedAt;
      const flashFade = interpolate(age, [0, 10], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const extraG = Math.floor(flashFade * 50);
      let displayChar = currentLetter;
      let color = "#fff";
      let shadow = `0 0 ${8 + extraG}px #00ff41, 0 0 ${18 + extraG}px #00ff41, 0 0 ${35 + extraG}px #008f11`;
      let size = CELL_W * (1.15 + flashFade * 0.12);

      // Stream glitch over locked letter
      if (inStream && age > 10 && !activeCarry) {
        const fl = random(`lf-${col}-${Math.floor(frame / 2)}`);
        if (fl > 0.75) {
          displayChar =
            MATRIX_CHARS[
              Math.floor(random(`lm-${col}-${frame}`) * MATRIX_CHARS.length)
            ];
          color = "rgba(0,255,65,0.9)";
          shadow = "0 0 8px #00ff41";
          size = CELL_W * 1.0;
        }
      }

      // Destabilize when new main letter is incoming
      if (carryingLetter !== null) {
        const payloadRow = headPos - PAYLOAD_POS;
        const distAbove = RO_ROW - payloadRow;
        if (distAbove > 0 && distAbove < 6) {
          const destab = interpolate(distAbove, [0.5, 6], [1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          const fl = random(`df-${col}-${frame}`);
          if (fl < destab * 0.6) {
            displayChar =
              fl < destab * 0.2 && carryingLetter
                ? carryingLetter
                : MATRIX_CHARS[Math.floor(fl * MATRIX_CHARS.length)];
            color = `rgba(0,255,65,${0.5 + destab * 0.5})`;
            shadow = `0 0 ${4 + destab * 14}px #00ff41`;
          }
        }
      }

      cells.push(
        <div
          key={row}
          style={{
            position: "absolute",
            left: col * CELL_W,
            top: row * CELL_H,
            width: CELL_W,
            height: CELL_H,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            color,
            fontSize: size,
            fontWeight: 700,
            fontFamily: "'Courier New', 'MS Gothic', monospace",
            textShadow: shadow,
            opacity: clearOpacity,
            zIndex: 4,
          }}
        >
          {displayChar}
        </div>
      );
      continue;
    }

    // ── Deposited subtitle line 1: "2026" ──
    if (row === SUB_ROW_1 && sub1Char !== null) {
      const age = frame - sub1DepAt;
      const flashFade = interpolate(age, [0, 10], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const extraG = Math.floor(flashFade * 40);
      cells.push(
        <div
          key={row}
          style={{
            position: "absolute",
            left: col * CELL_W,
            top: row * CELL_H,
            width: CELL_W,
            height: CELL_H,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            color: "#fff",
            fontSize: CELL_W * (0.95 + flashFade * 0.1),
            fontWeight: 700,
            fontFamily: "'Courier New', 'MS Gothic', monospace",
            textShadow: `0 0 ${8 + extraG}px #00ff41, 0 0 ${18 + extraG}px #00ff41, 0 0 35px #008f11`,
            zIndex: 6,
          }}
        >
          {sub1Char}
        </div>
      );
      continue;
    }

    // ── Deposited subtitle line 2: "Mt Bachelor, OR" ──
    if (row === SUB_ROW_2 && sub2Char !== null) {
      const age = frame - sub2DepAt;
      const flashFade = interpolate(age, [0, 10], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const extraG = Math.floor(flashFade * 30);
      cells.push(
        <div
          key={row}
          style={{
            position: "absolute",
            left: col * CELL_W,
            top: row * CELL_H,
            width: CELL_W,
            height: CELL_H,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            color: "rgba(0, 255, 65, 0.85)",
            fontSize: CELL_W * (0.65 + flashFade * 0.08),
            fontWeight: 400,
            fontFamily: "'Courier New', 'MS Gothic', monospace",
            textShadow: `0 0 ${6 + extraG}px #00ff41, 0 0 ${12 + extraG}px #008f11`,
            zIndex: 6,
          }}
        >
          {sub2Char}
        </div>
      );
      continue;
    }

    // ── Rain stream with payload ──
    if (inStream && bright > 0.05) {
      let ch: string;
      let color: string;
      let weight = 400;
      let shadow = "none";
      let size = CELL_W * 0.85;
      let zIdx = 1;

      const isPayload =
        activeCarry !== null &&
        slotIdx === PAYLOAD_POS &&
        dHead >= PAYLOAD_POS - 0.7 &&
        dHead < PAYLOAD_POS + 0.7;

      const isLeadIn =
        activeCarry !== null &&
        slotIdx >= 0 &&
        slotIdx < PAYLOAD_POS &&
        dHead >= 0 &&
        dHead < PAYLOAD_POS;

      if (isPayload) {
        ch = activeCarry;
        color = "#fff";
        weight = 700;
        shadow = "0 0 10px #00ff41, 0 0 22px #00ff41, 0 0 40px #008f11";
        size = CELL_W * 1.15;
        zIdx = 3;
      } else if (isLeadIn) {
        const cycleSpd = 2 + (PAYLOAD_POS - slotIdx);
        ch =
          MATRIX_CHARS[
            Math.floor(
              random(
                `li-${col}-${slotIdx}-${Math.floor(frame / cycleSpd)}`
              ) * MATRIX_CHARS.length
            )
          ];
        const leadBright = 0.5 + (slotIdx / PAYLOAD_POS) * 0.5;
        color = `rgba(0, 255, 65, ${leadBright})`;
        weight = 600;
        shadow = `0 0 ${4 + slotIdx * 2}px #00ff41`;
        size = CELL_W * (0.85 + slotIdx * 0.04);
        zIdx = 2;
      } else {
        ch =
          MATRIX_CHARS[
            Math.floor(
              random(`r-${col}-${row}-${Math.floor(frame / 3)}`) *
                MATRIX_CHARS.length
            )
          ];
        const g = Math.floor(80 + bright * 175);
        color = isHead
          ? `rgba(180,255,180,${bright})`
          : `rgba(0,${g},${Math.floor(g * 0.3)},${bright * 0.9})`;
        if (isHead) shadow = "0 0 8px #aaffaa";
      }

      cells.push(
        <div
          key={row}
          style={{
            position: "absolute",
            left: col * CELL_W,
            top: row * CELL_H,
            width: CELL_W,
            height: CELL_H,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            color,
            fontSize: size,
            fontWeight: weight,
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

  return <>{cells}</>;
};
