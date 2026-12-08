import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * KineticWave - Each letter animates in with a staggered wave effect,
 * bouncing up from below with a sinusoidal color shift.
 */
export const KineticWave: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const letters = text.split("");

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#0d1117",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div style={{ display: "flex", gap: 4 }}>
        {letters.map((letter, i) => {
          const delay = i * 3; // 3-frame stagger per letter

          const entrance = spring({
            fps,
            frame: Math.max(0, frame - delay),
            config: { damping: 10, stiffness: 100 },
          });

          const translateY = interpolate(entrance, [0, 1], [200, 0]);
          const opacity = interpolate(entrance, [0, 0.3], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });

          // Continuous wave after entrance
          const waveFrame = Math.max(0, frame - delay - 15);
          const waveY = Math.sin(waveFrame * 0.15) * 15 * Math.min(entrance, 1);

          // Color cycling - hue shifts per letter
          const hue = (i * 30 + frame * 2) % 360;

          return (
            <span
              key={i}
              style={{
                fontSize: 140,
                fontWeight: 800,
                fontFamily: "'Helvetica Neue', Arial, sans-serif",
                color: `hsl(${hue}, 80%, 65%)`,
                display: "inline-block",
                transform: `translateY(${translateY + waveY}px)`,
                opacity,
                textShadow: `0 0 30px hsla(${hue}, 90%, 60%, 0.6)`,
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
