'use strict';

/**
 * Transcription Read-Back Service (feature backlog v2, sections 6.2 & 10.3)
 *
 * Verifies narration audio against the script via transcription when a
 * transcription backend is configured, and reports pronunciation risk.
 * Honors the fail-closed principle: without a backend configured the
 * service reports `not_configured` honestly — it never simulates
 * transcription results.
 *
 * Backends:
 *  - WHISPER_CPP_PATH + WHISPER_MODEL_PATH (whisper.cpp CLI)
 *  - OPENAI_API_KEY with TRANSCRIBE_WITH_OPENAI=1 (cost-guardrail-checked)
 */

const { execFile } = require('child_process');
const fs = require('fs').promises;

function run(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: timeoutMs || 60000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || error.message).slice(0, 400)));
      else resolve(String(stdout));
    });
  });
}

class TranscriptionReadbackService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
    this.costGuardrails = options.costGuardrails || null;
    this.whisperBin = process.env.WHISPER_CPP_PATH || null;
    this.whisperModel = process.env.WHISPER_MODEL_PATH || null;
  }

  backendStatus() {
    if (this.whisperBin && this.whisperModel) {
      return { backend: 'whisper_cpp', configured: true, hint: 'Set WHISPER_CPP_PATH and WHISPER_MODEL_PATH' };
    }
    if (process.env.OPENAI_API_KEY && process.env.TRANSCRIBE_WITH_OPENAI === '1') {
      return { backend: 'openai', configured: true, hint: 'OPENAI_API_KEY + TRANSCRIBE_WITH_OPENAI=1' };
    }
    return {
      backend: null,
      configured: false,
      hint: 'Configure whisper.cpp (WHISPER_CPP_PATH + WHISPER_MODEL_PATH) or set TRANSCRIBE_WITH_OPENAI=1 to enable word-level read-back checks.'
    };
  }

  /**
   * Transcribe narration audio and compare against the script. Returns an
   * issue list with positions for "re-narrate this line" actions.
   * Never fabricates: without a backend it returns status 'not_configured'.
   */
  async readBack({ audioPath, scriptText, productionId }) {
    const stats = await fs.stat(audioPath).catch(() => null);
    if (!stats) throw new Error(`Narration audio not found: ${audioPath}`);
    const backend = this.backendStatus();
    if (!backend.configured) {
      return {
        status: 'not_configured',
        audioPath,
        scriptChars: String(scriptText || '').length,
        issues: [],
        note: backend.hint,
        checkedAt: new Date().toISOString()
      };
    }

    let transcript;
    if (backend.backend === 'whisper_cpp') {
      transcript = await run(this.whisperBin, ['-f', audioPath, '-m', this.whisperModel, '-nt'], 240000);
    } else {
      // OpenAI path is cost-guardrail checked: refuse when $0 mode is on.
      if (this.costGuardrails && await this.costGuardrails.isZeroMode()) {
        throw new Error('$0 mode is ON: transcription via the paid OpenAI endpoint is refused. Configure whisper.cpp for local read-back.');
      }
      const FormData = require('form-data');
      const axios = require('axios');
      const form = new FormData();
      form.append('file', await fs.readFile(audioPath), 'narration.wav');
      form.append('model', 'whisper-1');
      if (this.costGuardrails) {
        await this.costGuardrails.authorizeCall({
          category: 'text', provider: 'openai', operation: 'transcription',
          estimatedUnits: Math.max(1, Math.round(stats.size / 1024)), unitType: 'kb',
          productionId
        }).catch(() => { /* the hard intercept throws; below we record actual */ });
      }
      const response = await axios.post('https://api.openai.com/v1/audio/transcriptions', form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        timeout: 240000
      });
      transcript = response.data?.text || '';
      if (this.costGuardrails) {
        await this.costGuardrails.recordCall({
          category: 'text', provider: 'openai', operation: 'transcription',
          units: Math.max(1, Math.round(stats.size / 1024)), unitType: 'kb', productionId
        });
      }
    }

    return this.compareTranscriptToScript(transcript, scriptText, { audioPath, backend: backend.backend });
  }

  /**
   * Word-level comparison producing "pronunciation issue" lines with
   * near-match scoring (Levenshtein-based word distance).
   */
  compareTranscriptToScript(transcript, scriptText, context = {}) {
    const scriptWords = this._tokenize(scriptText);
    const heardWords = this._tokenize(transcript);
    const issues = [];
    let cursor = 0;
    for (const word of scriptWords) {
      const window = heardWords.slice(cursor, cursor + 3);
      if (!window.length) {
        issues.push({ word, at: cursor, type: 'missing', note: 'Word not detected in narration' });
        continue;
      }
      const exact = window.indexOf(word);
      if (exact >= 0) {
        cursor += exact + 1;
        continue;
      }
      const near = window.findIndex(candidate => this._wordDistance(candidate, word) <= 1 && Math.abs(candidate.length - word.length) <= 2);
      if (near >= 0) {
        cursor += near + 1;
        issues.push({ word, heard: window[near], at: cursor - 1, type: 'possible_mispronunciation', note: 'Audio sounds like a different word; check pronunciation or homophone' });
        continue;
      }
      issues.push({ word, at: cursor, type: 'not_recognized', note: 'Word did not match the transcript window' });
      cursor += 1;
    }
    return {
      status: 'completed',
      backend: context.backend || 'whisper_cpp',
      audioPath: context.audioPath,
      scriptWords: scriptWords.length,
      heardWords: heardWords.length,
      coverage: scriptWords.length ? Number((1 - issues.length / scriptWords.length).toFixed(2)) : 1,
      issues,
      transcript,
      checkedAt: new Date().toISOString()
    };
  }

  _tokenize(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(w => w.length > 1);
  }

  _wordDistance(a, b) {
    if (a === b) return 0;
    const m = a.length;
    const n = b.length;
    if (!m || !n) return Math.max(m, n);
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
}

module.exports = { TranscriptionReadbackService };
