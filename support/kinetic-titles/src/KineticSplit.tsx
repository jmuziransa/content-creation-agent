import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * KineticSplit - Text appears whole, then each letter splits apart
 * with rotation and drift, creating an explosion effect.
 */
export const KineticSplit: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const letters = text.split("");

  // Phase 1: Text fades in together (frames 0-20)
  const fadeIn = interpolate(frame, [0, 15], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Phase 2: Split apart (frames 30+)
  const splitProgress = spring({
    fps,
    frame: Math.max(0, frame - 30),
    config: { damping: 15, stiffness: 40 },
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#1a0a2e",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div
        style={{
          display: "flex",
          opacity: fadeIn,
        }}
      >
        {letters.map((letter, i) => {
          const centerIndex = (letters.length - 1) / 2;
          const distFromCenter = i - centerIndex;

          // Each letter drifts outward from center
          const driftX = distFromCenter * 80 * splitProgress;
          const driftY =
            Math.sin(i * 1.3) * 120 * splitProgress;
          const rotation = distFromCenter * 25 * splitProgress;
          const scale = interpolate(splitProgress, [0, 1], [1, 0.7], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          const letterOpacity = interpolate(
            splitProgress,
            [0.6, 1],
            [1, 0],
            {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            }
          );

          return (
            <span
              key={i}
              style={{
                fontSize: 160,
                fontWeight: 900,
                fontFamily: "Arial Black, Impact, sans-serif",
                color: "#e0d0ff",
                display: "inline-block",
                transform: `translate(${driftX}px, ${driftY}px) rotate(${rotation}deg) scale(${scale})`,
                opacity: letterOpacity,
                textShadow: `0 0 ${20 + splitProgress * 40}px rgba(140, 80, 255, ${0.5 + splitProgress * 0.5})`,
              }}
            >
              {letter === " " ? "\u00A0" : letter}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
