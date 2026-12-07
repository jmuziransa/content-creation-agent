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
      async select({ mood, duration }) {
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
      const chord = m.notes.map((n, i) =>
        `sine=frequency=${n.toFixed(1)}:duration=${Math.ceil(durationSeconds + 2)}`
      ).join('+');
      // gentle amplitude wobble + low mix level for a bed feel
      const filter = `[a0]tremolo=f=${(m.tempo).toFixed(2)}:d=0.3,volume=0.5[aout]`;
      await runFfmpeg([
        '-f', 'lavfi', '-i', chord,
        '-filter_complex', `[0:a]volume=0.33[a0];${filter}`,
        '-map', '[aout]',
        '-t', String(Math.ceil(durationSeconds)),
        '-c:a', 'libmp3lame', '-b:a', '128k', out
      ]);
      return { audioPath: out, license: 'Locally generated procedural audio (no third-party rights)' };
    }
  };
}
