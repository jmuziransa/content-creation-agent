import React from "react";
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/**
 * KineticShowcase - A longer composition that sequences multiple
 * kinetic typography techniques together as a demo reel.
 */
export const KineticShowcase: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: "#0a0a0a" }}>
      {/* Scene 1: Rotate-in word stack */}
      <Sequence from={0} durationInFrames={75}>
        <RotateStack words={["MOTION", "IS", "EVERYTHING"]} />
      </Sequence>

      {/* Scene 2: Typewriter with cursor */}
      <Sequence from={75} durationInFrames={75}>
        <Typewriter text="KINETIC TYPOGRAPHY" />
      </Sequence>

      {/* Scene 3: Scale bounce cascade */}
      <Sequence from={150} durationInFrames={75}>
        <ScaleCascade text="RESOLVE" />
      </Sequence>

      {/* Scene 4: Glitch reveal */}
      <Sequence from={225} durationInFrames={75}>
        <GlitchReveal text="CREATE" />
      </Sequence>
    </AbsoluteFill>
  );
};

/** Words rotate in from different angles and stack vertically */
const RotateStack: React.FC<{ words: string[] }> = ({ words }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        gap: 0,
        flexDirection: "column",
      }}
    >
      {words.map((word, i) => {
        const delay = i * 10;
        const entrance = spring({
          fps,
          frame: Math.max(0, frame - delay),
          config: { damping: 12, stiffness: 80 },
        });

        const rotateX = interpolate(entrance, [0, 1], [90, 0]);
        const opacity = interpolate(entrance, [0, 0.2], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
        const translateY = interpolate(entrance, [0, 1], [40, 0]);

        return (
          <div
            key={i}
            style={{
              fontSize: i === 2 ? 120 : 80,
              fontWeight: 900,
              fontFamily: "Arial Black, Impact, sans-serif",
              color: i === 2 ? "#ff3366" : "#ffffff",
              transform: `perspective(600px) rotateX(${rotateX}deg) translateY(${translateY}px)`,
              opacity,
              lineHeight: 1.1,
            }}
          >
            {word}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/** Character-by-character typewriter with blinking cursor */
const Typewriter: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();

  const charsVisible = Math.min(
    text.length,
    Math.floor(frame / 3) // 1 char every 3 frames
  );
  const visibleText = text.slice(0, charsVisible);

  // Cursor blinks every 15 frames
  const cursorVisible = Math.floor(frame / 15) % 2 === 0 || charsVisible < text.length;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: "#0a0a0a",
      }}
    >
      <div
        style={{
          fontSize: 100,
          fontWeight: 700,
          fontFamily: "'Courier New', monospace",
          color: "#33ff99",
          textShadow: "0 0 20px rgba(51, 255, 153, 0.4)",
        }}
      >
        {visibleText}
        <span
          style={{
            opacity: cursorVisible ? 1 : 0,
            color: "#33ff99",
            marginLeft: 4,
          }}
        >
          |
        </span>
      </div>
    </AbsoluteFill>
  );
};

/** Letters scale up one by one in a cascade */
const ScaleCascade: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const letters = text.split("");

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: "#0a0a0a",
      }}
    >
      <div style={{ display: "flex" }}>
        {letters.map((letter, i) => {
          const delay = i * 4;
          const pop = spring({
            fps,
            frame: Math.max(0, frame - delay),
            config: { damping: 8, stiffness: 150 },
          });

          const scale = interpolate(pop, [0, 0.5, 1], [0, 1.4, 1]);
          const opacity = interpolate(pop, [0, 0.1], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });

          return (
            <span
              key={i}
              style={{
                fontSize: 160,
                fontWeight: 900,
                fontFamily: "Arial Black, Impact, sans-serif",
                color: "#ffcc00",
                display: "inline-block",
                transform: `scale(${scale})`,
                opacity,
                textShadow: "0 0 30px rgba(255, 204, 0, 0.5)",
              }}
            >
              {letter}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Text revealed through a glitch/slice effect */
const GlitchReveal: React.FC<{ text: string }> = ({ text }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const reveal = spring({
    fps,
    frame,
    config: { damping: 20, stiffness: 60 },
  });

  // Glitch offset slices
  const glitchIntensity = interpolate(frame, [0, 10, 25], [30, 15, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const slice1X = Math.sin(frame * 2.5) * glitchIntensity;
  const slice2X = Math.cos(frame * 3.1) * glitchIntensity * -1;

  const opacity = interpolate(reveal, [0, 0.3], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: "#0a0a0a",
        overflow: "hidden",
      }}
    >
      {/* Glitch layers */}
      <div
        style={{
          position: "absolute",
          fontSize: 180,
          fontWeight: 900,
          fontFamily: "Arial Black, Impact, sans-serif",
          color: "rgba(255, 0, 80, 0.7)",
          transform: `translateX(${slice1X}px)`,
          opacity: opacity * (glitchIntensity > 0 ? 1 : 0),
          clipPath: "inset(30% 0 40% 0)",
        }}
      >
        {text}
      </div>
      <div
        style={{
          position: "absolute",
          fontSize: 180,
          fontWeight: 900,
          fontFamily: "Arial Black, Impact, sans-serif",
          color: "rgba(0, 200, 255, 0.7)",
          transform: `translateX(${slice2X}px)`,
          opacity: opacity * (glitchIntensity > 0 ? 1 : 0),
          clipPath: "inset(50% 0 20% 0)",
        }}
      >
        {text}
      </div>

      {/* Main text */}
      <div
        style={{
          fontSize: 180,
          fontWeight: 900,
          fontFamily: "Arial Black, Impact, sans-serif",
          color: "#ffffff",
          opacity,
          textShadow:
            glitchIntensity > 0
              ? `${slice1X}px 0 rgba(255,0,80,0.5), ${slice2X}px 0 rgba(0,200,255,0.5)`
              : "none",
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};
