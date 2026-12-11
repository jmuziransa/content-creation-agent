import { runFfmpeg } from '../../../engines/ffmpeg.mjs';
import fs from 'node:fs';
import path from 'node:path';

// Music provider (plan §6.1): select({ mood, duration }) → { audioPath, license }.
// The free local path renders a light procedural bed with ffmpeg — sine
// chords + slow tremolo. Licensed CC0-equivalent: it is generated locally.

const MOODS = {
  playful: { notes: [261.6, 329.6, 392.0], tempo: 0.28, wave: 'triangle' },
  calm: { notes: [196.0, 261.6, 329.6], tempo: 0.12, wave: 'sine' },
  dramatic: { notes: [155.6, 196.0, 233.1], tempo: 0.06, wave: 'sawtooth' },
  curious: { notes: [220.0, 293.7, 349.2], tempo: 0.18, wave: 'triangle' }
};

export function createMusicAdapter({ providerId, extra = {} }) {
  if (providerId === 'uploaded') {
    return {
      id: 'uploaded',
      async select({ _mood, _duration }) {
        const p = extra.trackPath;
        if (!p || !fs.existsSync(p)) throw new Error('uploaded music track not found');
        return { audioPath: p, license: 'User-provided track (user responsibility)' };
      }
    };
  }
  // local_procedural
  return {
    id: 'local_procedural',
    async select({ mood = 'calm', durationSeconds = 60, outDir }) {
      fs.mkdirSync(outDir, { recursive: true });
      const out = path.join(outDir, `bed_${Date.now()}.mp3`);
      const m = MOODS[mood] || MOODS.calm;
      // aevalsrc synthesizes the chord directly — lavfi cannot sum several
      // `sine` sources with `+` (that parsed into an invalid duration).
      const waves = {
        sine: f => `sin(2*PI*${f}*t)`,
        triangle: f => `(2/PI)*asin(sin(2*PI*${f}*t))`,
        sawtooth: f => `(2/PI)*atan(tan(PI*${f}*t))`
      };
      const shape = waves[m.wave] || waves.sine;
      const expr = m.notes.map(n => `0.22*(${shape(n)})`).join('+');
      const seconds = Math.ceil(durationSeconds);
      // gentle amplitude wobble + low mix level for a bed feel
      const filter = `tremolo=f=${m.tempo.toFixed(2)}:d=0.3,volume=0.5,apad,atrim=0:${seconds}`;
      await runFfmpeg([
        '-f', 'lavfi', '-i', `aevalsrc=(${expr}):s=44100:d=${seconds + 2}`,
        '-af', filter,
        '-t', String(seconds),
        '-c:a', 'libmp3lame', '-b:a', '128k', out
      ]);
      return { audioPath: out, license: 'Locally generated procedural audio (no third-party rights)' };
    }
  };
}
