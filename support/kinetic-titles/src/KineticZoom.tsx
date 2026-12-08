import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
  Sequence,
} from "remotion";

/**
 * KineticZoom - Words zoom in rapidly one after another,
 * each replacing the last with a dramatic scale + rotation entrance.
 */
export const KineticZoom: React.FC<{ words: string[] }> = ({ words }) => {
  const { fps } = useVideoConfig();
  const framesPerWord = 20;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#111",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      {words.map((word, i) => (
        <Sequence
          key={i}
          from={i * framesPerWord}
          durationInFrames={framesPerWord + 10}
        >
          <ZoomWord word={word} fps={fps} index={i} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

const ZoomWord: React.FC<{ word: string; fps: number; index: number }> = ({
  word,
  fps,
  index,
}) => {
  const frame = useCurrentFrame();

  const entrance = spring({
    fps,
    frame,
    config: { damping: 14, stiffness: 120 },
  });

  // Zoom from massive to normal
  const scale = interpolate(entrance, [0, 1], [8, 1]);

  // Slight rotation that settles
  const rotation = interpolate(entrance, [0, 1], [15, 0]);

  // Fade out at end
  const fadeOut = interpolate(frame, [15, 22], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Cycle through accent colors
  const colors = ["#ff3366", "#33ccff", "#ffcc00", "#66ff66"];
  const color = colors[index % colors.length];

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        opacity: fadeOut,
      }}
    >
      <div
        style={{
          fontSize: 200,
          fontWeight: 900,
          fontFamily: "Arial Black, Impact, sans-serif",
          color,
          transform: `scale(${scale}) rotate(${rotation}deg)`,
          textShadow: `0 0 60px ${color}88`,
          letterSpacing: 8,
        }}
      >
        {word}
      </div>
    </AbsoluteFill>
  );
};
