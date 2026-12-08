import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * KineticSlam - Text slams down from above with a heavy spring bounce,
 * then a shockwave ripple expands outward from the impact point.
 */
export const KineticSlam: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Text drops in with a heavy spring
  const drop = spring({
    fps,
    frame,
    config: { damping: 12, stiffness: 80, mass: 1.5 },
  });

  const translateY = interpolate(drop, [0, 1], [-600, 0]);

  // Scale punch on impact
  const scaleX = interpolate(drop, [0, 0.8, 1], [1, 1, 1.15], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const scaleY = interpolate(drop, [0, 0.8, 1], [1, 1, 0.9], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Shockwave ring expands after impact (starts around frame 8)
  const shockwaveProgress = interpolate(frame, [8, 40], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ringScale = interpolate(shockwaveProgress, [0, 1], [0, 8]);
  const ringOpacity = interpolate(shockwaveProgress, [0, 0.3, 1], [0, 0.6, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Background flash on impact
  const flashOpacity = interpolate(frame, [6, 10, 18], [0, 0.3, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#0a0a0a",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      {/* Flash */}
      <AbsoluteFill
        style={{
          backgroundColor: "#fff",
          opacity: flashOpacity,
        }}
      />

      {/* Shockwave ring */}
      <div
        style={{
          position: "absolute",
          width: 200,
          height: 200,
          borderRadius: "50%",
          border: "4px solid rgba(255, 100, 50, 0.8)",
          transform: `scale(${ringScale})`,
          opacity: ringOpacity,
        }}
      />

      {/* Main text */}
      <div
        style={{
          fontSize: 180,
          fontWeight: 900,
          fontFamily: "Arial Black, Impact, sans-serif",
          color: "#fff",
          textTransform: "uppercase",
          letterSpacing: 12,
          transform: `translateY(${translateY}px) scaleX(${scaleX}) scaleY(${scaleY})`,
          textShadow: "0 4px 30px rgba(255, 100, 50, 0.5)",
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};
