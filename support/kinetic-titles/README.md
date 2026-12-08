# Kinetic Title Animations

Remotion-based kinetic typography and title animation library. Renders to ProRes 4444 / PNG sequences for import into DaVinci Resolve, Premiere, or any NLE.

## Animations

| Component | Description |
|-----------|-------------|
| **KineticSlam** | Text drops in with spring bounce and shockwave |
| **KineticSplit** | Letters split apart from center |
| **KineticWave** | Staggered wave entrance with color cycling |
| **KineticZoom** | Words zoom in rapidly one after another |
| **KineticShowcase** | Combined demo reel of all kinetic effects |
| **TumbleLock** | Combination lock tumbler effect (3 font variants) |
| **MatrixStrand** | Matrix-style column rain that resolves into text |
| **MatrixRain** | Full-screen Matrix rain background |
| **SkiHUD** | Ski data HUD overlay |

## Quick Start

```bash
npm install
npm start          # Opens Remotion Studio at localhost:3000
```

## Rendering

```bash
# MP4 (quick preview)
npx remotion render KineticSlam out/slam.mp4

# ProRes 4444 (for NLE import — alpha channel)
npx remotion render KineticSlam out/slam.mov --codec prores --prores-profile 4444

# PNG sequence
npx remotion render KineticSlam out/slam --image-format png --sequence
```

## Tech Stack

- [Remotion](https://remotion.dev) 4.0 — React-based video rendering
- React 18 / TypeScript
- 1920×1080 @ 30fps (configurable per composition)

## Key Patterns

- Frame-based animation only (no `useState`, no `useEffect`)
- `interpolate()` with clamp for value mapping
- `spring()` for physics-based motion
- Staggered delays: `Math.max(0, frame - i * N)`
- Deterministic randomness: `random(seed)` not `Math.random()`

## License

MIT
