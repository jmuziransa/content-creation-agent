'use strict';

/**
 * Music & SFX Library Service (feature backlog v2, section 2.4)
 *
 * Curated, license-safe mood catalog + user-supplied folder support with:
 *  - mood matching from the script/recipe ("tense underscore", "curious
 *    ambient", "upbeat reveal", "satisfying ASMR bed")
 *  - automatic loudness normalization + ducking guidance (the FFmpeg
 *    sidechaincompress auto-duck path already exists in the repo)
 *  - per-scene SFX trigger planning for stickman/process videos
 *  - a mute-music option for sleep/meditation channels
 *
 * No files are downloaded. Every catalog entry references a user-supplied
 * path or a documented free source; the service validates what exists on
 * disk and reports the rest as unconfigured instead of inventing assets.
 */

const fs = require('fs').promises;

// Curated mood catalog: free/license-safe sources only. `pathEnv` names the
// env var the user sets to point at their own file for that mood.
const MOOD_CATALOG = [
  { id: 'tense_underscore', label: 'Tense underscore', energy: 'low', brightness: 'dark', sources: ['user-supplied', 'Pixabay CC0 search: "dark tense ambient"'], pathEnv: 'MUSIC_TENSE_PATH', ducking: 'deep' },
  { id: 'curious_ambient', label: 'Curious ambient', energy: 'low', brightness: 'bright', sources: ['user-supplied', 'Pixabay CC0 search: "curious ambient"'], pathEnv: 'MUSIC_CURIOUS_PATH', ducking: 'medium' },
  { id: 'upbeat_reveal', label: 'Upbeat reveal', energy: 'high', brightness: 'bright', sources: ['user-supplied', 'Pixabay CC0 search: "uplifting documentary"'], pathEnv: 'MUSIC_UPBEAT_PATH', ducking: 'light' },
  { id: 'satisfying_asmr_bed', label: 'Satisfying ASMR bed', energy: 'very-low', brightness: 'neutral', sources: ['user-supplied', 'Freesound CC0 search: "asmr bed"'], pathEnv: 'MUSIC_ASMR_PATH', ducking: 'none' },
  { id: 'sleep_ambient', label: 'Sleep ambient (music muted)', energy: 'none', brightness: 'dark', sources: ['no music by design'], pathEnv: null, ducking: 'none', muteByDesign: true },
  { id: 'lofi_study', label: 'Lo-fi study', energy: 'low', brightness: 'warm', sources: ['user-supplied', 'Pixabay CC0 search: "lofi study"'], pathEnv: 'MUSIC_LOFI_PATH', ducking: 'none' }
];

// SFX trigger presets per scene kind (stickman/process emphasis)
const SFX_PRESETS = {
  stickman_beat: [
    { at: 'pose_change', sfx: 'whoosh', note: 'Light whoosh on pose transitions', pathEnv: 'SFX_WHOOSH_PATH' },
    { at: 'reveal', sfx: 'pop', note: 'Pop on beat reveal', pathEnv: 'SFX_POP_PATH' }
  ],
  process_overlay: [
    { at: 'milestone', sfx: 'click', note: 'Soft click at progress milestones', pathEnv: 'SFX_CLICK_PATH' },
    { at: 'completion', sfx: 'chime', note: 'Satisfying chime at completion', pathEnv: 'SFX_CHIME_PATH' }
  ],
  kinetic_text: [
    { at: 'word_pop', sfx: 'tick', note: 'Tick on word pop', pathEnv: 'SFX_TICK_PATH' }
  ]
};

const DUCKING_PRESETS = {
  deep: { threshold: 0.08, ratio: 8, note: 'Heaviest duck — narration is king' },
  medium: { threshold: 0.12, ratio: 6, note: 'Standard documentary duck' },
  light: { threshold: 0.18, ratio: 4, note: 'Music stays present' },
  none: { threshold: null, ratio: null, note: 'No ducking (no narration or intentional)' }
};

class MusicSFXService {
  constructor(options = {}) {
    this.logger = options.logger || console;
  }

  listMoods() {
    return MOOD_CATALOG.map(mood => ({
      ...mood,
      configured: this._moodPath(mood) !== null
    }));
  }

  _moodPath(mood) {
    if (!mood.pathEnv) return null;
    const value = process.env[mood.pathEnv];
    return value && value.trim() ? value : null;
  }

  /**
   * Mood matching: map recipe/script/visual-mode context to a mood entry.
   */
  matchMood(context = {}) {
    const mode = String(context.visualMode || '').toLowerCase();
    const recipeId = String(context.recipeId || '').toLowerCase();
    const text = `${context.recipeName || ''} ${context.scriptHint || ''} ${context.channelGoal || ''}`.toLowerCase();

    if (mode === 'ambient_loop' || /sleep|meditat/.test(text)) return { mood: MOOD_CATALOG.find(m => m.id === 'sleep_ambient'), why: 'Ambient/sleep content mutes music by design.' };
    if (mode === 'satisfying_process' || /satisfying|asmr|process/.test(text)) return { mood: MOOD_CATALOG.find(m => m.id === 'satisfying_asmr_bed'), why: 'Process/satisfying content pairs with an ASMR bed.' };
    if (mode === 'stickman_code' || mode === 'stickman_hybrid' || /psycholog|explainer|curious/.test(text)) return { mood: MOOD_CATALOG.find(m => m.id === 'curious_ambient'), why: 'Explainer formats pair with curious ambient.' };
    if (/tense|crime|mystery|unexplained|dark/.test(text)) return { mood: MOOD_CATALOG.find(m => m.id === 'tense_underscore'), why: 'Tense topics underscore dark.' };
    if (mode === 'lofi' || /lofi|study/.test(text)) return { mood: MOOD_CATALOG.find(m => m.id === 'lofi_study'), why: 'Lo-fi study loop.' };
    if (recipeId.includes('storytime') || /reveal|twist|climax/.test(text)) return { mood: MOOD_CATALOG.find(m => m.id === 'upbeat_reveal'), why: 'Storytime/reveal pacing pairs with upbeat.' };
    return { mood: null, why: 'No strong mood signal; start with curious_ambient or mute music for sleep content.' };
  }

  /**
   * Resolve a concrete track for a mood: returns the configured path when
   * the file exists; otherwise reports clearly what to configure.
   */
  async resolveTrack(moodId) {
    const mood = MOOD_CATALOG.find(m => m.id === moodId);
    if (!mood) throw new Error(`Unknown mood id: ${moodId}`);
    if (mood.muteByDesign) {
      return { mood: moodId, trackPath: null, muted: true, note: 'This mood intentionally uses no music.' };
    }
    const configuredPath = this._moodPath(mood);
    if (!configuredPath) {
      return {
        mood: moodId,
        trackPath: null,
        muted: false,
        status: 'unconfigured',
        hint: `Set ${mood.pathEnv} to a local audio file. Free sources: ${mood.sources.join(' or ')}.`
      };
    }
    const stats = await fs.stat(configuredPath).catch(() => null);
    if (!stats) {
      return { mood: moodId, trackPath: configuredPath, muted: false, status: 'missing_file', hint: `The configured path does not exist: ${configuredPath}` };
    }
    return { mood: moodId, trackPath: configuredPath, muted: false, status: 'ready', sizeBytes: stats.size };
  }

  duckingProfile(moodId) {
    const mood = MOOD_CATALOG.find(m => m.id === moodId);
    const preset = DUCKING_PRESETS[mood ? mood.ducking : 'medium'] || DUCKING_PRESETS.medium;
    return {
      ...preset,
      ffmpegHint: 'Apply with sidechaincompress under the narration track (already supported via BGM_VOLUME).',
      volumeEnv: 'BGM_VOLUME'
    };
  }

  sfxPlan(sceneKind) {
    const presets = SFX_PRESETS[sceneKind] || [];
    return presets.map(preset => ({
      ...preset,
      configured: Boolean(preset.pathEnv && process.env[preset.pathEnv])
    }));
  }

  listSfxPresets() {
    return Object.entries(SFX_PRESETS).map(([sceneKind, presets]) => ({ sceneKind, presets: presets.length }));
  }
}

module.exports = { MusicSFXService, MOOD_CATALOG, SFX_PRESETS, DUCKING_PRESETS };
