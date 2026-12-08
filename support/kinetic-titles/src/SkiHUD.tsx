import React from "react";
import {
  AbsoluteFill,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
  random,
} from "remotion";

// ── Color & Style Constants ──────────────────────────────────────
const CYAN = "#00ffff";
const GREEN = "#00ff88";
const ORANGE = "#ff8800";
const WHITE = "#ffffff";
const DIM_CYAN = "rgba(0,255,255,0.4)";
const MONO = "'Courier New', Consolas, monospace";

// ── Data Simulation Keyframes ────────────────────────────────────
// Speed (mph): start slow, accelerate, carve, push, coast
const SPEED_FRAMES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300];
const SPEED_VALUES = [5, 18, 34, 42, 38, 45, 52, 48, 55, 42, 30];

// Altitude (ft): skiing downhill with small plateaus
const ALT_FRAMES = [0, 60, 120, 180, 240, 300];
const ALT_VALUES = [7775, 7680, 7520, 7390, 7280, 7150];

// ── Utility Functions ────────────────────────────────────────────
function flickerOpacity(frame: number, seed: string): number {
  const r = random(`flk-${seed}-${Math.floor(frame / 2)}`);
  return r > 0.97 ? 0.3 : r > 0.94 ? 0.7 : 1;
}

function entryFade(frame: number, delay: number): number {
  return interpolate(frame, [delay, delay + 8], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

function entryScale(frame: number, delay: number): number {
  return interpolate(frame, [delay, delay + 10], [0.85, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

// ── HUDFrame: corner brackets ────────────────────────────────────
const HUDFrame: React.FC<{ frame: number }> = ({ frame }) => {
  const op = entryFade(frame, 0);
  const bracketStyle = (
    top: number | "auto",
    left: number | "auto",
    bottom: number | "auto",
    right: number | "auto",
    borders: React.CSSProperties
  ): React.CSSProperties => ({
    position: "absolute",
    top: top === "auto" ? undefined : top,
    left: left === "auto" ? undefined : left,
    bottom: bottom === "auto" ? undefined : bottom,
    right: right === "auto" ? undefined : right,
    width: 60,
    height: 60,
    opacity: op * 0.6,
    ...borders,
  });

  return (
    <>
      <div
        style={bracketStyle(30, 30, "auto", "auto", {
          borderTop: `2px solid ${DIM_CYAN}`,
          borderLeft: `2px solid ${DIM_CYAN}`,
        })}
      />
      <div
        style={bracketStyle(30, "auto", "auto", 30, {
          borderTop: `2px solid ${DIM_CYAN}`,
          borderRight: `2px solid ${DIM_CYAN}`,
        })}
      />
      <div
        style={bracketStyle("auto", 30, 30, "auto", {
          borderBottom: `2px solid ${DIM_CYAN}`,
          borderLeft: `2px solid ${DIM_CYAN}`,
        })}
      />
      <div
        style={bracketStyle("auto", "auto", 30, 30, {
          borderBottom: `2px solid ${DIM_CYAN}`,
          borderRight: `2px solid ${DIM_CYAN}`,
        })}
      />
    </>
  );
};

// ── ScanLineOverlay ──────────────────────────────────────────────
const ScanLineOverlay: React.FC<{ frame: number }> = ({ frame }) => {
  const op = entryFade(frame, 3);
  const scanOffset = (frame * 0.5) % 4;
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `repeating-linear-gradient(
          0deg,
          transparent,
          transparent 2px,
          rgba(0,255,255,0.03) 2px,
          rgba(0,255,255,0.03) 4px
        )`,
        backgroundPositionY: scanOffset,
        opacity: op,
        pointerEvents: "none",
        zIndex: 100,
      }}
    />
  );
};

// ── SpeedIndicator ───────────────────────────────────────────────
const SpeedIndicator: React.FC<{
  frame: number;
  speed: number;
}> = ({ frame, speed }) => {
  const op = entryFade(frame, 8);
  const sc = entryScale(frame, 8);
  const flicker = flickerOpacity(frame, "speed");
  const displaySpeed = Math.round(speed);
  const isGlitch =
    random(`glitch-spd-${Math.floor(frame / 60)}`) > 0.95 && frame % 60 < 2;
  const displayStr = isGlitch
    ? "---"
    : String(displaySpeed).padStart(2, " ");

  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        bottom: 120,
        opacity: op * flicker,
        transform: `scale(${sc})`,
        transformOrigin: "bottom left",
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: CYAN,
          letterSpacing: 2,
          textTransform: "uppercase",
          marginBottom: 4,
        }}
      >
        SPEED MPH
      </div>
      <div
        style={{
          fontSize: 72,
          fontFamily: MONO,
          fontWeight: 700,
          color: WHITE,
          textShadow: `0 0 20px ${CYAN}, 0 0 40px rgba(0,255,255,0.3)`,
          letterSpacing: 4,
          lineHeight: 1,
        }}
      >
        {displayStr}
      </div>
      {/* Speed bar */}
      <div
        style={{
          marginTop: 8,
          width: 180,
          height: 4,
          background: "rgba(0,255,255,0.15)",
          borderRadius: 2,
        }}
      >
        <div
          style={{
            width: `${interpolate(speed, [0, 60], [0, 100], {
              extrapolateRight: "clamp",
            })}%`,
            height: 4,
            background: `linear-gradient(90deg, ${CYAN}, ${
              speed > 45 ? ORANGE : GREEN
            })`,
            borderRadius: 2,
            boxShadow: `0 0 8px ${speed > 45 ? ORANGE : CYAN}`,
          }}
        />
      </div>
    </div>
  );
};

// ── AltitudeDisplay ──────────────────────────────────────────────
const AltitudeDisplay: React.FC<{
  frame: number;
  altitude: number;
}> = ({ frame, altitude }) => {
  const op = entryFade(frame, 11);
  const flicker = flickerOpacity(frame, "alt");
  const displayAlt = Math.round(altitude).toLocaleString();
  // Mountain profile progress (descent)
  const progress = interpolate(frame, [0, 300], [0, 1], {
    extrapolateRight: "clamp",
  });

  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        bottom: 240,
        opacity: op * flicker,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: CYAN,
          letterSpacing: 2,
          marginBottom: 4,
        }}
      >
        ELEVATION FT
      </div>
      <div
        style={{
          fontSize: 28,
          fontFamily: MONO,
          fontWeight: 700,
          color: WHITE,
          textShadow: `0 0 12px ${CYAN}`,
          letterSpacing: 2,
        }}
      >
        {displayAlt}
      </div>
      {/* Mini mountain profile */}
      <svg
        width="150"
        height="35"
        viewBox="0 0 150 35"
        style={{ marginTop: 6 }}
      >
        <path
          d="M0,35 L15,28 L35,18 L55,10 L75,4 L95,10 L115,18 L135,28 L150,35"
          fill="none"
          stroke={DIM_CYAN}
          strokeWidth="1.5"
        />
        {/* Position dot */}
        <circle
          cx={interpolate(progress, [0, 1], [55, 140])}
          cy={interpolate(progress, [0, 1], [10, 32])}
          r="4"
          fill={GREEN}
        >
          <animate
            attributeName="opacity"
            values="1;0.5;1"
            dur="1s"
            repeatCount="indefinite"
          />
        </circle>
        {/* Summit marker */}
        <circle cx="75" cy="4" r="2" fill={CYAN} opacity="0.5" />
      </svg>
    </div>
  );
};

// ── CompassStrip ─────────────────────────────────────────────────
const CompassStrip: React.FC<{
  frame: number;
  heading: number;
}> = ({ frame, heading }) => {
  const entryY = interpolate(frame, [5, 17], [-40, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const op = entryFade(frame, 5);
  const STRIP_W = 600;
  const DEG_PX = 4;
  const CARDINALS: Record<number, string> = {
    0: "N",
    45: "NE",
    90: "E",
    135: "SE",
    180: "S",
    225: "SW",
    270: "W",
    315: "NW",
  };

  const ticks: React.ReactNode[] = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const isCardinal = deg % 90 === 0;
    const isInter = deg % 45 === 0 && !isCardinal;
    const label = CARDINALS[deg] || "";
    const h = isCardinal ? 20 : isInter ? 14 : 8;
    ticks.push(
      <div
        key={deg}
        style={{
          position: "absolute",
          left: deg * DEG_PX,
          top: 24,
          width: 1,
          height: h,
          backgroundColor: isCardinal
            ? CYAN
            : isInter
            ? DIM_CYAN
            : "rgba(0,255,255,0.2)",
        }}
      >
        {label && (
          <span
            style={{
              position: "absolute",
              top: -16,
              left: -8,
              fontSize: isCardinal ? 14 : 11,
              color: isCardinal ? CYAN : DIM_CYAN,
              fontFamily: MONO,
              fontWeight: isCardinal ? 700 : 400,
              width: 20,
              textAlign: "center",
            }}
          >
            {label}
          </span>
        )}
      </div>
    );
  }

  const normalizedHeading = ((heading % 360) + 360) % 360;

  return (
    <div
      style={{
        position: "absolute",
        top: 30,
        left: 960 - STRIP_W / 2,
        width: STRIP_W,
        height: 55,
        overflow: "hidden",
        opacity: op,
        transform: `translateY(${entryY}px)`,
      }}
    >
      <div
        style={{
          position: "relative",
          transform: `translateX(${
            -normalizedHeading * DEG_PX + STRIP_W / 2
          }px)`,
        }}
      >
        {ticks}
        {/* Duplicate for seamless wrap */}
        <div style={{ position: "absolute", left: 360 * DEG_PX }}>
          {ticks.map((t, i) => (
            <React.Fragment key={`dup-${i}`}>
              {React.cloneElement(t as React.ReactElement, {
                key: `d-${i}`,
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      {/* Center indicator triangle */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: 46,
          width: 0,
          height: 0,
          borderLeft: "6px solid transparent",
          borderRight: "6px solid transparent",
          borderBottom: `8px solid ${ORANGE}`,
          transform: "translateX(-6px)",
          filter: `drop-shadow(0 0 4px ${ORANGE})`,
        }}
      />
      {/* Heading readout */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: 0,
          transform: "translateX(-50%)",
          fontSize: 13,
          fontFamily: MONO,
          color: ORANGE,
          fontWeight: 700,
        }}
      >
        {Math.round(normalizedHeading)}&deg;
      </div>
      {/* Fade edges */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 80,
          height: "100%",
          background:
            "linear-gradient(90deg, black, transparent)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          width: 80,
          height: "100%",
          background:
            "linear-gradient(-90deg, black, transparent)",
          pointerEvents: "none",
        }}
      />
    </div>
  );
};

// ── TrailInfo ────────────────────────────────────────────────────
const TrailInfo: React.FC<{
  frame: number;
}> = ({ frame }) => {
  const op = entryFade(frame, 14);
  const flicker = flickerOpacity(frame, "trail");
  // Trail switch at frame 150
  const isSecondTrail = frame >= 150;
  const trailName = isSecondTrail ? "DOWNUNDER" : "SKYLINER";
  const difficulty = isSecondTrail ? "black" : "blue";
  const diffColor = isSecondTrail ? WHITE : "#4488ff";

  // Transition flash
  const switchFlash =
    frame >= 150 && frame < 155
      ? interpolate(frame, [150, 155], [0.3, 1], {
          extrapolateRight: "clamp",
        })
      : 1;

  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        top: 140,
        opacity: op * flicker * switchFlash,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: CYAN,
          letterSpacing: 2,
          marginBottom: 6,
        }}
      >
        CURRENT TRAIL
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {/* Difficulty icon */}
        {difficulty === "blue" ? (
          <div
            style={{
              width: 18,
              height: 18,
              backgroundColor: "#4488ff",
              boxShadow: "0 0 8px #4488ff",
            }}
          />
        ) : (
          <div
            style={{
              width: 18,
              height: 18,
              backgroundColor: WHITE,
              transform: "rotate(45deg)",
              boxShadow: `0 0 8px ${WHITE}`,
            }}
          />
        )}
        <div
          style={{
            fontSize: 22,
            fontFamily: MONO,
            fontWeight: 700,
            color: diffColor,
            textShadow: `0 0 10px ${diffColor}`,
            letterSpacing: 2,
          }}
        >
          {trailName}
        </div>
      </div>
    </div>
  );
};

// ── TimerDisplay ─────────────────────────────────────────────────
const TimerDisplay: React.FC<{
  frame: number;
  fps: number;
}> = ({ frame, fps }) => {
  const op = entryFade(frame, 17);
  const flicker = flickerOpacity(frame, "timer");
  const elapsed = frame / fps;
  const mins = Math.floor(elapsed / 60);
  const secs = Math.floor(elapsed % 60);
  const ms = Math.floor((elapsed % 1) * 100);

  return (
    <div
      style={{
        position: "absolute",
        right: 60,
        top: 80,
        textAlign: "right",
        opacity: op * flicker,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: CYAN,
          letterSpacing: 2,
          marginBottom: 4,
        }}
      >
        ELAPSED
      </div>
      <div
        style={{
          fontSize: 36,
          fontFamily: MONO,
          fontWeight: 700,
          color: WHITE,
          textShadow: `0 0 12px ${CYAN}`,
          letterSpacing: 2,
        }}
      >
        {pad2(mins)}:{pad2(secs)}
        <span style={{ fontSize: 22, color: DIM_CYAN }}>
          .{pad2(ms)}
        </span>
      </div>
    </div>
  );
};

// ── TemperatureReadout ───────────────────────────────────────────
const TemperatureReadout: React.FC<{
  frame: number;
  temp: number;
}> = ({ frame, temp }) => {
  const op = entryFade(frame, 20);
  const flicker = flickerOpacity(frame, "temp");

  return (
    <div
      style={{
        position: "absolute",
        right: 60,
        top: 170,
        textAlign: "right",
        opacity: op * flicker,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: CYAN,
          letterSpacing: 2,
          marginBottom: 4,
        }}
      >
        TEMP
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
        {/* Snowflake */}
        <svg width="18" height="18" viewBox="0 0 18 18">
          <line x1="9" y1="1" x2="9" y2="17" stroke={CYAN} strokeWidth="1.5" />
          <line x1="1" y1="9" x2="17" y2="9" stroke={CYAN} strokeWidth="1.5" />
          <line x1="3" y1="3" x2="15" y2="15" stroke={CYAN} strokeWidth="1" />
          <line x1="15" y1="3" x2="3" y2="15" stroke={CYAN} strokeWidth="1" />
          {/* Branch tips */}
          <line x1="7" y1="3" x2="9" y2="1" stroke={CYAN} strokeWidth="0.8" />
          <line x1="11" y1="3" x2="9" y2="1" stroke={CYAN} strokeWidth="0.8" />
          <line x1="7" y1="15" x2="9" y2="17" stroke={CYAN} strokeWidth="0.8" />
          <line x1="11" y1="15" x2="9" y2="17" stroke={CYAN} strokeWidth="0.8" />
        </svg>
        <div
          style={{
            fontSize: 24,
            fontFamily: MONO,
            fontWeight: 700,
            color: WHITE,
            textShadow: `0 0 10px ${CYAN}`,
          }}
        >
          {Math.round(temp)}&deg;F
        </div>
      </div>
    </div>
  );
};

// ── HeartRateMonitor ─────────────────────────────────────────────
const HeartRateMonitor: React.FC<{
  frame: number;
  fps: number;
  bpm: number;
}> = ({ frame, fps, bpm }) => {
  const op = entryFade(frame, 23);
  const flicker = flickerOpacity(frame, "hr");
  const TRACE_W = 220;
  const TRACE_H = 40;

  // Build ECG trace points
  const points: string[] = [];
  const beatInterval = Math.max(1, Math.round((fps * 60) / bpm));
  for (let x = 0; x < TRACE_W; x++) {
    const traceFrame = frame - (TRACE_W - x);
    const posInBeat =
      ((traceFrame % beatInterval) + beatInterval) % beatInterval;
    let y = TRACE_H / 2;
    if (posInBeat === 0) y = TRACE_H * 0.1;
    else if (posInBeat === 1) y = TRACE_H * 0.85;
    else if (posInBeat === 2) y = TRACE_H * 0.4;
    else if (posInBeat === 3) y = TRACE_H * 0.48;
    points.push(`${x},${y}`);
  }

  // Pulse glow on beat
  const currentBeatPos =
    ((frame % beatInterval) + beatInterval) % beatInterval;
  const pulseGlow = currentBeatPos < 3 ? 1 : 0.4;

  return (
    <div
      style={{
        position: "absolute",
        right: 60,
        bottom: 120,
        textAlign: "right",
        opacity: op * flicker,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: GREEN,
          letterSpacing: 2,
          marginBottom: 4,
        }}
      >
        HEART RATE
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12 }}>
        <svg width={TRACE_W} height={TRACE_H}>
          <polyline
            points={points.join(" ")}
            fill="none"
            stroke={GREEN}
            strokeWidth="1.5"
            opacity="0.8"
          />
          {/* Glow trace */}
          <polyline
            points={points.join(" ")}
            fill="none"
            stroke={GREEN}
            strokeWidth="3"
            opacity="0.2"
          />
        </svg>
        <div
          style={{
            fontSize: 36,
            fontFamily: MONO,
            fontWeight: 700,
            color: GREEN,
            textShadow: `0 0 ${12 * pulseGlow}px ${GREEN}`,
            minWidth: 60,
          }}
        >
          {Math.round(bpm)}
        </div>
      </div>
      <div
        style={{
          fontSize: 11,
          fontFamily: MONO,
          color: "rgba(0,255,136,0.5)",
          marginTop: 2,
        }}
      >
        BPM
      </div>
    </div>
  );
};

// ── GForceGauge ──────────────────────────────────────────────────
const GForceGauge: React.FC<{
  frame: number;
  leanAngle: number;
}> = ({ frame, leanAngle }) => {
  const op = entryFade(frame, 26);
  const R = 70;
  const CX = 80;
  const CY = 80;
  // Needle endpoint
  const needleRad = (leanAngle * Math.PI) / 180;
  const needleX = CX + Math.sin(needleRad) * (R - 10);
  const needleY = CY - Math.cos(needleRad) * (R - 10);

  // Arc tick marks
  const arcTicks: React.ReactNode[] = [];
  for (let deg = -60; deg <= 60; deg += 10) {
    const rad = (deg * Math.PI) / 180;
    const x1 = CX + Math.sin(rad) * (R - 4);
    const y1 = CY - Math.cos(rad) * (R - 4);
    const x2 = CX + Math.sin(rad) * (R + 2);
    const y2 = CY - Math.cos(rad) * (R + 2);
    const isMajor = deg % 30 === 0;
    arcTicks.push(
      <line
        key={deg}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={
          Math.abs(deg) > 40
            ? ORANGE
            : Math.abs(deg) > 20
            ? DIM_CYAN
            : CYAN
        }
        strokeWidth={isMajor ? 2 : 1}
        opacity={isMajor ? 0.8 : 0.4}
      />
    );
  }

  return (
    <div
      style={{
        position: "absolute",
        right: 80,
        bottom: 280,
        opacity: op,
      }}
    >
      <div
        style={{
          fontSize: 13,
          fontFamily: MONO,
          color: CYAN,
          letterSpacing: 2,
          marginBottom: 4,
          textAlign: "center",
        }}
      >
        LEAN
      </div>
      <svg width="160" height="160" viewBox="0 0 160 160">
        {/* Outer ring */}
        <circle
          cx={CX}
          cy={CY}
          r={R}
          fill="none"
          stroke={DIM_CYAN}
          strokeWidth="1"
        />
        {/* Inner ring */}
        <circle
          cx={CX}
          cy={CY}
          r={R - 20}
          fill="none"
          stroke="rgba(0,255,255,0.1)"
          strokeWidth="0.5"
        />
        {/* Arc ticks */}
        {arcTicks}
        {/* Center dot */}
        <circle cx={CX} cy={CY} r="4" fill={CYAN} opacity="0.6" />
        {/* Needle */}
        <line
          x1={CX}
          y1={CY}
          x2={needleX}
          y2={needleY}
          stroke={Math.abs(leanAngle) > 30 ? ORANGE : WHITE}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Needle glow */}
        <line
          x1={CX}
          y1={CY}
          x2={needleX}
          y2={needleY}
          stroke={Math.abs(leanAngle) > 30 ? ORANGE : CYAN}
          strokeWidth="5"
          strokeLinecap="round"
          opacity="0.2"
        />
        {/* Angle readout */}
        <text
          x={CX}
          y={CY + 30}
          textAnchor="middle"
          fill={WHITE}
          fontSize="16"
          fontFamily={MONO}
          fontWeight="700"
        >
          {Math.round(leanAngle)}&deg;
        </text>
      </svg>
    </div>
  );
};

// ── MiniStatsBar ─────────────────────────────────────────────────
const MiniStatsBar: React.FC<{
  frame: number;
  maxSpeed: number;
  verticalDrop: number;
}> = ({ frame, maxSpeed, verticalDrop }) => {
  const entryY = interpolate(frame, [30, 42], [40, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const op = entryFade(frame, 30);

  const statStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 2,
  };
  const labelStyle: React.CSSProperties = {
    fontSize: 10,
    fontFamily: MONO,
    color: DIM_CYAN,
    letterSpacing: 1,
  };
  const valueStyle: React.CSSProperties = {
    fontSize: 16,
    fontFamily: MONO,
    fontWeight: 700,
    color: WHITE,
  };

  return (
    <div
      style={{
        position: "absolute",
        bottom: 25,
        left: "50%",
        transform: `translateX(-50%) translateY(${entryY}px)`,
        opacity: op,
        display: "flex",
        gap: 40,
        padding: "8px 32px",
        borderTop: `1px solid rgba(0,255,255,0.15)`,
      }}
    >
      <div style={statStyle}>
        <span style={labelStyle}>MAX SPEED</span>
        <span style={valueStyle}>{Math.round(maxSpeed)} mph</span>
      </div>
      <div
        style={{
          width: 1,
          height: 30,
          background: "rgba(0,255,255,0.15)",
        }}
      />
      <div style={statStyle}>
        <span style={labelStyle}>VERT DROP</span>
        <span style={valueStyle}>{Math.round(verticalDrop)} ft</span>
      </div>
      <div
        style={{
          width: 1,
          height: 30,
          background: "rgba(0,255,255,0.15)",
        }}
      />
      <div style={statStyle}>
        <span style={labelStyle}>RUNS</span>
        <span style={valueStyle}>3</span>
      </div>
      <div
        style={{
          width: 1,
          height: 30,
          background: "rgba(0,255,255,0.15)",
        }}
      />
      <div style={statStyle}>
        <span style={labelStyle}>MT BACHELOR</span>
        <span style={{ ...valueStyle, color: GREEN }}>2026</span>
      </div>
    </div>
  );
};

// ── Main SkiHUD Composition ──────────────────────────────────────
export const SkiHUD: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // ── Data simulation ──
  const speed = interpolate(frame, SPEED_FRAMES, SPEED_VALUES, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const altitude = interpolate(frame, ALT_FRAMES, ALT_VALUES, {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const heading =
    195 + Math.sin(frame * 0.04) * 35 + Math.sin(frame * 0.11) * 15;
  const bpm =
    interpolate(frame, [0, 300], [125, 158], {
      extrapolateRight: "clamp",
    }) + Math.sin(frame * 0.15) * 4;
  const leanAngle =
    Math.sin(frame * 0.04) * 25 + Math.sin(frame * 0.11) * 10;
  const temp = 22 + Math.sin(frame * 0.005) * 1;

  // Running stats
  const maxSpeed = interpolate(
    frame,
    SPEED_FRAMES,
    SPEED_VALUES.map((_, i) =>
      Math.max(...SPEED_VALUES.slice(0, i + 1))
    ),
    { extrapolateRight: "clamp" }
  );
  const verticalDrop = 7775 - altitude;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      <HUDFrame frame={frame} />
      <ScanLineOverlay frame={frame} />
      <CompassStrip frame={frame} heading={heading} />
      <SpeedIndicator frame={frame} speed={speed} />
      <AltitudeDisplay frame={frame} altitude={altitude} />
      <TrailInfo frame={frame} />
      <TimerDisplay frame={frame} fps={fps} />
      <TemperatureReadout frame={frame} temp={temp} />
      <HeartRateMonitor frame={frame} fps={fps} bpm={bpm} />
      <GForceGauge frame={frame} leanAngle={leanAngle} />
      <MiniStatsBar
        frame={frame}
        maxSpeed={maxSpeed}
        verticalDrop={verticalDrop}
      />
    </AbsoluteFill>
  );
};
