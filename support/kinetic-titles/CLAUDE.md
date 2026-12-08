# CLAUDE.md

This is a remotion based video app that uses React to render videos.

Full remotion docs: https://www.remotion.dev/docs/

## Project Structure
- `src/Root.tsx` - Composition definitions (1920x1080, 30fps)
- `src/Kinetic*.tsx` - Kinetic typography animation components
- `src/KineticShowcase.tsx` - Combined demo reel of all effects

## Compositions
- **KineticSlam** - Text drops with spring bounce + shockwave
- **KineticSplit** - Letters split apart from center
- **KineticWave** - Staggered wave entrance with color cycling
- **KineticZoom** - Words zoom in rapidly one after another
- **KineticShowcase** - Combined demo: rotate stack, typewriter, scale cascade, glitch reveal

## Key Patterns
- Frame-based animation only (no useState, no useEffect)
- `interpolate()` with clamp for value mapping
- `spring()` for physics-based motion
- Staggered delays: `Math.max(0, frame - i * N)`
- Deterministic: use `random(seed)` not `Math.random()`

## Running
```bash
npm start          # Opens Remotion Studio
npm run build      # Renders KineticSlam to out/video.mp4
```
