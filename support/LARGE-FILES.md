# Files excluded from the support branch (GitHub limits)

GitHub rejects files over 100 MB and pushes over 2 GB, so upstream files
over the thresholds below are removed from the vendored trees. Every
excluded file is recoverable from its upstream repo — `manifest.json`
records the exact commit each folder was vendored at, and
`update-support.sh` re-applies these rules on every refresh.

Deletion rules (see `trim-large-files.py`):

- video/audio media, archives, fonts, native binaries > **2 MB**
- images (png/jpg/gif/psd) > **4 MB**
- JSON data dumps > **10 MB** · PDFs > **8 MB**

Source code, docs and small assets are always kept.

## Initial vendoring — 2026-12-08

**17 repos lost files, 1781 MB removed total** (vendored tree went from 3364 MB to 1583 MB).
The first run's per-file list was lost to a reporting bug before it was
committed (the report was rewritten instead of appended — fixed since;
per-file lists accumulate in this file from every future update run).
By category the removals were:

| Category | Removed (MB) | Notes |
|---|---|---|
| video/audio media >2 MB | ~1273 | .mp4 616 · .mp3 320 · .wav 212 · .gif 218 · others |
| font collections >2 MB | ~441 | .ttc 441 (StykAnimate, MoneyPrinterPlus fonts) |
| native binaries >2 MB | ~180 | .so 71 · .dylib 34 · .node 21 · .phar 12 · .dll/.wasm |
| large images >4 MB | ~120 | demo screenshots, promo art |
| JSON data dumps >10 MB | ~100 | engine test fixtures |
| **categories (overlapping passes)** | **~2114** | actual initial trim = 1781 MB |

Per repo (pre-trim → post-trim):

| Repo | Upstream MB | Vendored MB | Excluded MB |
|---|---|---|---|
| stickman-video-director | 946 | 298 | 648 |
| remotion | 596 | 380 | 216 |
| MoneyPrinterTurbo | 207 | 49 | 158 |
| MoneyPrinterPlus | 149 | 2 | 147 |
| story-flicks | 145 | 4 | 141 |
| ApcH | 144 | 24 | 120 |
| moviepy | 95 | 18 | 77 |
| openshorts | 93 | 20 | 73 |
| HunyuanVideo | 56 | 8 | 48 |
| StykAnimate | 555 | 509 | 46 |
| claude-stickman-shorts | 81 | 41 | 40 |
| auto-editor | 34 | 6 | 28 |
| whisperX | 18 | 1 | 17 |
| short-video-maker | 54 | 38 | 16 |
| CogVideoX | 14 | 12 | 2 |
| Pixelle-Video | 12 | 10 | 2 |
| Wan2.2 | 10 | 8 | 2 |

### What the biggest exclusions were

- `stickman-video-director` — 568 MB character-pack assets + 251 MB audio
  library (b-audio-library) + 74 MB README preview videos.
- `StykAnimate` — .ttc font collections (~441 MB across repos) and native
  engine builds.
- `remotion` — media fixtures and images across the package monorepo.
- `openshorts` — 63 MB demo GIF + 6 MB demo MP4.
- `MoneyPrinterTurbo` / `MoneyPrinterPlus` / `story-flicks` — demo media,
  bundled fonts, model data dumps.

To fetch any excluded file back:

```bash
cd support/<repo-folder>
git init . && git remote add origin <upstream-url-from-manifest.json>
git fetch --depth 1 origin <commit-from-manifest.json> && git checkout FETCH_HEAD -- <path>
```

