import { Composition } from "remotion";
import { KineticSlam } from "./KineticSlam";
import { KineticSplit } from "./KineticSplit";
import { KineticWave } from "./KineticWave";
import { KineticZoom } from "./KineticZoom";
import { KineticShowcase } from "./KineticShowcase";
import { TumbleLock } from "./TumbleLock";
import { MatrixRain } from "./MatrixRain";
import { MatrixStrand } from "./MatrixStrand";
import { SkiHUD } from "./SkiHUD";

export const Root: React.FC = () => {
  return (
    <>
      {/* TumbleLock - 3 font variants */}
      <Composition
        id="TumbleLock-Helvetica"
        component={TumbleLock}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          fontFamily: "'Helvetica Neue', Helvetica, Arial, sans-serif",
        }}
      />
      <Composition
        id="TumbleLock-Inter"
        component={TumbleLock}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          fontFamily: "'Inter', 'SF Pro Display', system-ui, sans-serif",
        }}
      />
      <Composition
        id="TumbleLock-Futura"
        component={TumbleLock}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          fontFamily: "Futura, 'Century Gothic', 'Gill Sans', sans-serif",
        }}
      />
      {/* Matrix Strand - Matt (two-pass: M@ → att) */}
      <Composition
        id="MatrixStrand"
        component={MatrixStrand}
        durationInFrames={270}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          passes: [{ chars: "M@" }, { chars: "att", gap: 5 }],
          centerX: 0.2,
          targetRowFrac: 0.5,
          colSpacing: 1.2,
        }}
      />
      {/* MatrixMatthew - Matt 2 → Matthew */}
      <Composition
        id="MatrixMatthew"
        component={MatrixStrand}
        durationInFrames={400}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          passes: [
            { chars: "Matt 2" },                    // M=0,a=1,t=2,t=3,[gap],2=5
            { chars: "hew", startCol: 4, gap: -30 }, // h=4, e=5(supersedes 2), w=6 → Matthew
          ],
          centerX: 0.2,
          targetRowFrac: 0.5,
          colSpacing: 1.2,
          randomizeOrder: true,
          stagger: 8,
        }}
      />
      {/* MatrixJose */}
      <Composition
        id="MatrixJose"
        component={MatrixStrand}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          passes: [{ chars: "Jose" }],
          centerX: 0.7,
          targetRowFrac: 0.5,
          colSpacing: 1.2,
          randomizeOrder: true,
          stagger: 8,
        }}
      />
      {/* Matrix Strand - Bill ($$$$ → Bill full replacement pass) */}
      <Composition
        id="MatrixStrand-Bill"
        component={MatrixStrand}
        durationInFrames={400}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          passes: [
            { chars: "$$$$" },
            { chars: "Bill", replace: true, gap: 20 },
          ],
          centerX: 0.4,
          targetRowFrac: 0.5,
          colSpacing: 1.2,
        }}
      />
      {/* MatrixKen - Kend → Kendoll → Kendall */}
      <Composition
        id="MatrixKen"
        component={MatrixStrand}
        durationInFrames={450}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          passes: [
            { chars: "Ken doll" },          // space at col3 = visual gap
            { chars: "a", startCol: 5, gap: 30 }, // replaces 'o' at col5
          ],
          slideGroups: [
            { cols: [4, 5, 6, 7], triggerCol: 5, delta: -1, duration: 15 },
          ],
          centerX: 0.6,
          targetRowFrac: 0.5,
          colSpacing: 1.2,
          randomizeOrder: true,
          stagger: 10,
        }}
      />
      {/* MatrixEd */}
      <Composition
        id="MatrixEd"
        component={MatrixStrand}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          passes: [
            { chars: "Ed  E" },                     // E=col0, d=col1, gap gap, E=col4
            { chars: "die", startCol: 2, gap: 8 }, // d=col2, i=col3, e=col4 (replaces E)
          ],
          centerX: 0.6,
          targetRowFrac: 0.5,
          colSpacing: 1.2,
          randomizeOrder: true,
          stagger: 8,
        }}
      />
      {/* Matrix Rain */}
      <Composition
        id="MatrixRain"
        component={MatrixRain}
        durationInFrames={240}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{}}
      />
      {/* Ski HUD Overlay */}
      <Composition
        id="SkiHUD"
        component={SkiHUD}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{}}
      />
      {/* Original kinetic typography */}
      <Composition
        id="KineticSlam"
        component={KineticSlam}
        durationInFrames={90}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          text: "IMPACT",
        }}
      />
      <Composition
        id="KineticSplit"
        component={KineticSplit}
        durationInFrames={90}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          text: "BREAK APART",
        }}
      />
      <Composition
        id="KineticWave"
        component={KineticWave}
        durationInFrames={120}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          text: "WAVE MOTION",
        }}
      />
      <Composition
        id="KineticZoom"
        component={KineticZoom}
        durationInFrames={90}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{
          words: ["CREATE", "DESIGN", "ANIMATE", "INSPIRE"],
        }}
      />
      <Composition
        id="KineticShowcase"
        component={KineticShowcase}
        durationInFrames={300}
        width={1920}
        height={1080}
        fps={30}
        defaultProps={{}}
      />
    </>
  );
};
