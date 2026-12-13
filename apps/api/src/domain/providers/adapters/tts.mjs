import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { probeDuration } from '../../../media/ffmpeg.mjs';

// TTS provider adapters (plan §6.1): synthesize({ text, voice, outPath })
// → { audioPath, durationSeconds, wordTimings? }
// Edge-TTS is the free path (python package). Word timings come back as
// subtitle events — kinetic captions need them.

function run(cmd, args, { cwd } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd });
    let err = '';
    proc.stderr.on('data', d => { err += d; });
    proc.stdout.on('data', () => {});
    proc.on('error', e => reject(new Error(`${cmd} spawn failed: ${e.message}`)));
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}: ${err.slice(-300)}`)));
  });
}

// ── Edge-TTS (free) ────────────────────────────────────────────────────
function edgeTtsAdapter({ voice } = {}) {
  return {
    id: 'edge_tts',
    async synthesize({ text, outPath, subtitlesPath }) {
      // The voice comes from the channel's brand config, which is free-form
      // user input and lands on a command line. Only a voice id is accepted;
      // anything else falls back to the default instead of reaching the CLI.
      const candidate = String(voice || '').trim();
      const v = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(candidate) ? candidate : 'en-US-ChristopherNeural';
      const args = ['--text', String(text).slice(0, 5000), '--write-media', outPath, '--voice', v];
      if (subtitlesPath) args.push('--write-subtitles', subtitlesPath);
      await run('edge-tts', args);
      const durationSeconds = await probeDuration(outPath);
      return { audioPath: outPath, durationSeconds, words: parseEdgeSubtitles(subtitlesPath) };
    },
    async check() {
      try { await run('edge-tts', ['--list-voices']); return { ok: true }; }
      catch (e) { return { ok: false, error: `edge-tts (pip install edge-tts) unavailable: ${e.message}` }; }
    }
  };
}

function parseEdgeSubtitles(file) {
  if (!file || !fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  // srt-like: 00:00:00.000 --> 00:00:00.840 \n word
  const events = [];
  const blocks = raw.split(/\r?\n\r?\n/);
  for (const b of blocks) {
    const lines = b.split(/\r?\n/).filter(Boolean);
    const t = lines.find(l => l.includes('-->'));
    const word = lines.filter(l => !l.includes('-->') && !/^\d+$/.test(l.trim()))[0];
    if (!t || !word) continue;
    const [a, z] = t.split('-->').map(s => s.trim());
    events.push({ word: word.trim(), start: srtTimeToSeconds(a), end: srtTimeToSeconds(z) });
  }
  return events;
}

function srtTimeToSeconds(s) {
  const m = String(s).match(/(\d+):(\d+):(\d+)[.,](\d+)/);
  if (!m) return 0;
  return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4].padEnd(3, '0')) / 1000;
}

// ── OpenAI-compatible speech (openai_tts, kokoro, local) ────────────────
function compatibleTts({ baseUrl, secret, model, voice, defaultModel, defaultVoice }) {
  const base = (baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  return {
    id: 'compatible_tts',
    async synthesize({ text, outPath }) {
      const res = await fetch(`${base}/audio/speech`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(secret ? { authorization: `Bearer ${secret}` } : {})
        },
        body: JSON.stringify({
          model: model || defaultModel,
          voice: voice || defaultVoice,
          input: String(text).slice(0, 4000),
          response_format: 'mp3'
        })
      });
      if (!res.ok) throw new Error(`tts failed ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      const durationSeconds = await probeDuration(outPath);
      return { audioPath: outPath, durationSeconds, words: null };
    }
  };
}

// ── ElevenLabs ──────────────────────────────────────────────────────────
function elevenlabs({ secret, model, voiceId }) {
  return {
    id: 'elevenlabs',
    async synthesize({ text, outPath }) {
      const v = voiceId || '21m00Tcm4TlvDq8ikWAM';
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${v}`, {
        method: 'POST',
        headers: { 'xi-api-key': secret, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({ text: String(text).slice(0, 4000), model_id: model || 'eleven_multilingual_v2' })
      });
      if (!res.ok) throw new Error(`elevenlabs failed ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      const durationSeconds = await probeDuration(outPath);
      return { audioPath: outPath, durationSeconds, words: null };
    }
  };
}

// ── Factory ─────────────────────────────────────────────────────────────
export function createTtsAdapter({ providerId, secret, model, baseUrl, extra = {} }) {
  const voice = extra.voice || null;
  switch (providerId) {
    case 'edge_tts':
      return edgeTtsAdapter({ voice });
    case 'kokoro':
      return compatibleTts({ baseUrl: baseUrl || 'http://127.0.0.1:8880/v1', secret: null, model, voice: extra.voice || 'af_heart', defaultModel: 'kokoro', defaultVoice: 'af_heart' });
    case 'openai_tts':
      if (!secret) throw new Error('openai_tts requires an API key');
      return compatibleTts({ baseUrl, secret, model, voice, defaultModel: 'gpt-4o-mini-tts', defaultVoice: 'alloy' });
    case 'elevenlabs':
      if (!secret) throw new Error('elevenlabs requires an API key');
      return elevenlabs({ secret, model, voiceId: extra.voiceId || voice });
    case 'gemini_tts':
    case 'azure_tts':
    default:
      throw new Error(`tts provider "${providerId}" is not configured`);
  }
}
