import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
  random,
} from "remotion";

/**
 * TumbleLock - "ro" stays pixel-locked at exact center.
 * Letters spin around it like combination lock tumblers.
 *
 * Phases:
 *   0: [nothing] ro [nothing]  → spin in
 *   1: Tethe-ro-w              → hold 1s
 *   2: PickleB-ro-s            → hold 1s
 *   3: SnoB-ro-s               → hold 1s
 */

const PHASES = [
  { left: "", right: "" },
  { left: "Tethe", right: "w" },
  { left: "PickleB", right: "s" },
  { left: "SnoB", right: "s" },
];

const MAX_LEFT = Math.max(...PHASES.map((p) => p.left.length));
const MAX_RIGHT = Math.max(...PHASES.map((p) => p.right.length));

const TUMBLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const HOLD_FRAMES = 30;
const SPIN_DURATION = 32;
const STAGGER = 3;

export interface TumbleLockProps {
  fontFamily?: string;
}

export const TumbleLock: React.FC<TumbleLockProps> = ({
  fontFamily = "'Helvetica Neue', Arial, sans-serif",
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const transitionStarts: number[] = [];
  let t = 0;
  for (let i = 0; i < PHASES.length - 1; i++) {
    transitionStarts.push(t);
    const maxSlots = Math.max(
      PHASES[i].left.length,
      PHASES[i + 1].left.length,
      PHASES[i].right.length,
      PHASES[i + 1].right.length
    );
    t += SPIN_DURATION + STAGGER * maxSlots + HOLD_FRAMES;
  }

  // Left slots: chars in reading order (leftmost first),
  // but indexed by distance from "ro" for stagger timing.
  // Unused slots collapse to width 0 and the flex container
  // right-aligns everything so it stays flush against "ro".
  const leftSlots: React.ReactNode[] = [];
  for (let i = 0; i < MAX_LEFT; i++) {
    const phaseChars = PHASES.map((p) => {
      // Pad left side so chars align to the right (flush with "ro")
      const padded = p.left.padStart(MAX_LEFT, "\0");
      return padded[i] === "\0" ? null : padded[i];
    });

    const distFromRo = MAX_LEFT - 1 - i;

    leftSlots.push(
      <TumblerSlot
        key={`L${i}`}
        slotId={i}
        phaseChars={phaseChars}
        transitionStarts={transitionStarts}
        frame={frame}
        fps={fps}
        staggerIndex={distFromRo}
        fontFamily={fontFamily}
      />
    );
  }

  // Right slots: chars grow RIGHT from "ro"
  const rightSlots: React.ReactNode[] = [];
  for (let posFromRo = 0; posFromRo < MAX_RIGHT; posFromRo++) {
    const phaseChars = PHASES.map((p) =>
      posFromRo < p.right.length ? p.right[posFromRo] : null
    );

    rightSlots.push(
      <TumblerSlot
        key={`R${posFromRo}`}
        slotId={MAX_LEFT + posFromRo}
        phaseChars={phaseChars}
        transitionStarts={transitionStarts}
        frame={frame}
        fps={fps}
        staggerIndex={posFromRo + 1}
        fontFamily={fontFamily}
      />
    );
  }

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#0a0a0a",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      {/* "ro" is absolutely centered; left/right grow outward from it */}
      <div
        style={{
          position: "relative",
          height: SLOT_HEIGHT,
          width: SLOT_WIDTH * 2, // width of "ro" only
        }}
      >
        {/* Fixed "ro" at center */}
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            display: "flex",
            width: SLOT_WIDTH * 2,
          }}
        >
          <StaticChar char="r" fontFamily={fontFamily} />
          <StaticChar char="o" fontFamily={fontFamily} />
        </div>

        {/* Left side: right edge flush with left edge of "ro" */}
        <div
          style={{
            position: "absolute",
            right: "100%", // flush against left edge of container (= left edge of "r")
            top: 0,
            display: "flex",
            flexDirection: "row", // reading order, container pushes right
            justifyContent: "flex-end", // right-align so chars stay flush
          }}
        >
          {leftSlots}
        </div>

        {/* Right side: left edge flush with right edge of "ro" */}
        <div
          style={{
            position: "absolute",
            left: "100%", // flush against right edge of container (= right edge of "o")
            top: 0,
            display: "flex",
          }}
        >
          {rightSlots}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const SLOT_WIDTH = 72;
const SLOT_HEIGHT = 130;
const FONT_SIZE = 105;

const StaticChar: React.FC<{ char: string; fontFamily: string }> = ({
  char,
  fontFamily,
}) => (
  <div
    style={{
      width: SLOT_WIDTH,
      height: SLOT_HEIGHT,
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
    }}
  >
    <span
      style={{
        fontSize: FONT_SIZE,
        fontWeight: 700,
        fontFamily,
        color: "#ffffff",
        lineHeight: 1,
      }}
    >
      {char}
    </span>
  </div>
);

const TumblerSlot: React.FC<{
  slotId: number;
  phaseChars: (string | null)[];
  transitionStarts: number[];
  frame: number;
  fps: number;
  staggerIndex: number;
  fontFamily: string;
}> = ({ slotId, phaseChars, transitionStarts, frame, fps, staggerIndex, fontFamily }) => {
  let fromChar: string | null = phaseChars[0];
  let toChar: string | null = phaseChars[0];
  let spinFrame = 0;
  let isSpinning = false;
  let settled = true;

  for (let t = 0; t < transitionStarts.length; t++) {
    const tStart = transitionStarts[t] + staggerIndex * STAGGER;
    const localFrame = frame - tStart;

    if (localFrame < 0) {
      fromChar = phaseChars[t];
      toChar = phaseChars[t];
      settled = true;
      break;
    } else if (localFrame < SPIN_DURATION) {
      fromChar = phaseChars[t];
      toChar = phaseChars[t + 1];
      spinFrame = localFrame;
      isSpinning = true;
      settled = false;
      break;
    } else {
      fromChar = phaseChars[t + 1];
      toChar = phaseChars[t + 1];
      settled = true;
    }
  }

  const isAppearing = fromChar === null && toChar !== null;
  const isDisappearing = fromChar !== null && toChar === null;
  const bothNull = fromChar === null && toChar === null;

  if (bothNull && !isSpinning) {
    return <div style={{ width: 0, height: SLOT_HEIGHT, overflow: "hidden" }} />;
  }

  const spinProgress = isSpinning
    ? interpolate(spinFrame, [0, SPIN_DURATION], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;

  const settleProgress =
    isSpinning && !isDisappearing
      ? spring({
          fps,
          frame: Math.max(0, spinFrame - SPIN_DURATION + 12),
          config: { damping: 14, stiffness: 120 },
        })
      : 0;

  // Width animation
  let slotWidth: number;
  if (isAppearing && isSpinning) {
    slotWidth = interpolate(spinFrame, [0, 10], [0, SLOT_WIDTH], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  } else if (isDisappearing && isSpinning) {
    slotWidth = interpolate(spinFrame, [20, SPIN_DURATION], [SLOT_WIDTH, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  } else if (toChar === null && !isSpinning) {
    slotWidth = 0;
  } else {
    slotWidth = SLOT_WIDTH;
  }

  // Opacity
  const slotOpacity =
    isDisappearing && isSpinning
      ? interpolate(spinFrame, [12, SPIN_DURATION - 3], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : isAppearing && isSpinning
        ? interpolate(spinFrame, [0, 8], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })
        : toChar !== null
          ? 1
          : 0;

  // Display character
  const landThreshold = 0.85;
  let displayChar: string;

  if (!isSpinning && settled) {
    displayChar = (toChar ?? fromChar) || "";
  } else if (isDisappearing && spinProgress > 0.65) {
    displayChar = "";
  } else if (!isDisappearing && spinProgress >= landThreshold) {
    displayChar = toChar || "";
  } else if (spinFrame <= 1 && fromChar) {
    displayChar = fromChar;
  } else {
    const ci = Math.floor(
      random(`s-${slotId}-${Math.floor(spinFrame / 2)}`) * TUMBLE_CHARS.length
    );
    displayChar = TUMBLE_CHARS[ci];
  }

  const scrollActive =
    isSpinning && spinProgress > 0.03 && spinProgress < landThreshold;
  const scrollOffset = scrollActive
    ? Math.sin(spinFrame * 0.9) * 18 * (1 - spinProgress)
    : 0;

  const blurAmount = scrollActive
    ? interpolate(spinProgress, [0, 0.08, 0.65, landThreshold], [0, 2, 1.5, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;

  const rotX = scrollActive
    ? Math.sin(spinFrame * 0.7) * 12 * (1 - spinProgress)
    : 0;

  const charColor = scrollActive
    ? `hsl(${(spinFrame * 14 + slotId * 40) % 360}, 35%, 72%)`
    : "#ffffff";

  const settleY = interpolate(settleProgress, [0, 1], [4, 0]);

  const disappearY =
    isDisappearing && isSpinning
      ? interpolate(spinProgress, [0.4, 1], [0, -20], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;

  return (
    <div
      style={{
        width: slotWidth,
        height: SLOT_HEIGHT,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        overflow: "hidden",
        position: "relative",
        opacity: slotOpacity,
      }}
    >
      {scrollActive && !isDisappearing && (
        <div
          style={{
            position: "absolute",
            inset: 3,
            borderRadius: 6,
            backgroundColor: "rgba(255, 255, 255, 0.025)",
            border: "1px solid rgba(255, 255, 255, 0.05)",
          }}
        />
      )}

      <span
        style={{
          fontSize: FONT_SIZE,
          fontWeight: 700,
          fontFamily,
          color: charColor,
          lineHeight: 1,
          transform: `translateY(${scrollOffset + settleY + disappearY}px) perspective(400px) rotateX(${rotX}deg)`,
          filter: blurAmount > 0 ? `blur(${blurAmount}px)` : "none",
          whiteSpace: "nowrap",
        }}
      >
        {displayChar}
      </span>
    </div>
  );
};
