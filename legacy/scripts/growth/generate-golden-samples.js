'use strict';

/**
 * Golden Sample Generator (feature backlog v2, section 1.1)
 *
 * Produces real MP4 samples from the shipped local stack with zero paid
 * keys: one stickman_code sample, one kinetic-text sample, and one
 * satisfying/process overlay sample. Each sample ships with a reproducible
 * manifest recording engine, hardware assumptions, and render time so CI
 * regressions can be pinned to a specific engine. Demo "$0 mode" validation:
 * any paid API call during sample generation fails loudly instead of
 * silently falling back.
 */

const fs = require('fs').promises;
const path = require('path');
const { EngineRegistry } = require('../../utils/engine-registry');

const SAMPLE_SPECS = [
  {
    id: 'stickman_code_sample',
    kind: 'stickman',
    description: 'Long-form stickman explainer sample: procedural character, ASS kinetic captions.',
    spec: {
      kind: 'stickman', durationSeconds: 4, width: 1280, height: 720, fps: 24,
      background: '#101820', accent: '#ffd166',
      character: {
        color: '#f4f4f6', headRadius: 34,
        poseA: { larm: -25, rarm: 25, lleg: -12, rleg: 12 },
        poseB: { larm: 35, rarm: -35, lleg: -8, rleg: 8 }
      },
      caption: { text: 'Why did ancient cities fall? The stickman explains', startSeconds: 0.3, endSeconds: 4, fontSize: 48, color: '#ffffff' },
      beats: [{ at: 0, pose: 'A' }, { at: 1, pose: 'B' }, { at: 2, pose: 'A' }]
    }
  },
  {
    id: 'kinetic_text_sample',
    kind: 'kinetic_text',
    description: 'Kinetic-text Short sample: word-pop captions on a branded band, $0 engine.',
    spec: {
      kind: 'kinetic_text', durationSeconds: 3, width: 1080, height: 1920, fps: 24,
      background: '#0b0f14', accent: '#ffd166',
      caption: { text: 'THIS blew my mind — did you know it?', fontSize: 64, color: '#ffffff', bandY: 0.42 }
    }
  },
  {
    id: 'process_overlay_sample',
    kind: 'process_overlay',
    description: 'Satisfying/process overlay sample: animated progress bar, minimal text.',
    spec: {
      kind: 'process_overlay', durationSeconds: 3, width: 1080, height: 1920, fps: 24,
      background: '#0d1117', accent: '#7ee787',
      caption: { text: 'restoring the edge...', startSeconds: 0.4, endSeconds: 2.6, fontSize: 40, color: '#ffffff' }
    }
  }
];

async function generateSamples(outputDir, options = {}) {
  const registry = options.engineRegistry || new EngineRegistry({});
  const dir = outputDir || path.join(process.cwd(), 'samples');
  await fs.mkdir(dir, { recursive: true });

  const hardware = await registry.probeHardware();
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    zeroMode: true,
    hardware,
    samples: []
  };

  for (const sample of SAMPLE_SPECS) {
    const started = Date.now();
    const compileReport = await registry.compileScene(JSON.stringify(sample.spec), 'ffmpeg-kinetic', {
      productionId: 'samples',
      sceneId: sample.id
    });
    if (compileReport.rejected) {
      throw new Error(`Sample ${sample.id} rejected at compile time: ${JSON.stringify(compileReport.warnings)}`);
    }
    const outputPath = path.join(dir, `${sample.id}.mp4`);
    const result = await registry.renderScene(compileReport, { productionId: 'samples', sceneId: sample.id, outputPath });
    const renderTimeMs = result.cached ? result.renderTimeMs : Date.now() - started;

    // Verify the MP4 is real (ftyp signature + size)
    const stat = await fs.stat(outputPath);
    const head = Buffer.alloc(12);
    const fh = await fs.open(outputPath, 'r');
    await fh.read(head, 0, 12, 0);
    await fh.close();
    const isRealMp4 = head.slice(4, 8).toString('ascii') === 'ftyp' && stat.size > 1000;

    manifest.samples.push({
      id: sample.id,
      kind: sample.kind,
      description: sample.description,
      engine: 'ffmpeg-kinetic',
      engineVersion: hardware.ffmpegVersion,
      renderTimeMs,
      cached: result.cached,
      path: outputPath,
      sizeBytes: stat.size,
      isRealMp4,
      spec: sample.spec,
      hardwareAssumptions: `${hardware.cpuCores} CPU cores, no GPU required, FFmpeg ${hardware.ffmpegVersion}`
    });
    if (!isRealMp4) throw new Error(`Sample ${sample.id} did not produce a real MP4`);
  }

  const manifestPath = path.join(dir, 'samples-manifest.json');
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return { manifest, manifestPath, outputDir: dir };
}

module.exports = { generateSamples, SAMPLE_SPECS };

if (require.main === module) {
  generateSamples(process.argv[2] || path.join(process.cwd(), 'samples'))
    .then(({ manifest, manifestPath }) => {
      console.log(`Generated ${manifest.samples.length} golden samples in ${path.dirname(manifestPath)}`);
      manifest.samples.forEach(s => console.log(` - ${s.id}: ${s.sizeBytes} bytes, ${s.renderTimeMs}ms, engine ${s.engine}`));
    })
    .catch(error => { console.error(`Sample generation failed: ${error.message}`); process.exit(1); });
}
