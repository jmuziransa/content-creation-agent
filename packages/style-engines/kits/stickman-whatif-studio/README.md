# stickman-whatif-studio: stick-figure story Shorts with Claude, free

## What you get
- **`stickman_guide.md`:** one paste. Save it as `CLAUDE.md` in an empty folder and Claude Code makes one finished 55 to 66 s vertical story Short, in the style of the stick-figure history and "what if" Shorts that pull millions of views per video:
  - flat 2D cartoon people (big white round heads, small black faces, bean bodies, hats) inside saturated 3D sets;
  - a camera that never stops moving, a cut every 1.5 to 2.5 s;
  - a lively narrator and 1 to 3 words of caption at a time.
- **The kit:** it carries its own kit (9 files it unpacks itself) and two worked examples:
  - a smoke test;
  - "Why Soldiers Break Step on Bridges", 64 s, with every fact sourced.
- **`rater/`:** a blind rater (`RATER_PROMPT.md` + `rate_prep.py`). It scores any Short on 8 rows (hook, story, sets, people, motion, captions, voice and sound, pacing) and says GOOD or WEAK.

## One-paste setup
1. Make an empty folder and save `stickman_guide.md` in it as `CLAUDE.md`.
2. Open Claude Code there and say: *"Make one video. You pick the story."* (or name one).
3. Claude does the rest:
   - unpacks the kit;
   - finds or installs the free tools: a Python venv, Blender, the Kokoro voice, a timing model and a caption font;
   - picks a true story and checks every fact on the web into `story/sources.md`;
   - draws the cast and writes the script, the voice and the 3D scene;
   - looks at stills, then renders, captions and checks the video.

You need a **Claude subscription** (for Claude Code) and nothing else: no API keys, no accounts, no paid tools.
- 3D: Blender (EEVEE), headless.
- Narrator: Kokoro-82M, which runs on your PC.
- Word timing: faster-whisper.
- Captions: Nunito (OFL).
- Music: none is generated. Drop your own free track in as `story/music.mp3` and it's mixed in under the voice.

## How long one video takes (RTX 3070)
| step | time |
|---|---|
| setup | 5 to 15 min, once |
| story, fact check, script, cast, voice | about 15 to 30 min |
| scene + still checks (Claude writes and looks) | 45 to 90 min |
| final render, 1080x1920, about 1,900 frames | about 50 min (1.5 s a frame), unattended |
| captions, sound, encode, checks | about 3 min |

## Proof
See `PROOF.md`. In short, a fresh Claude Code agent in an empty folder, with only this guide, picked its own story ("The Shoemaker Who Robbed a Town Hall", 1906). It rendered a finished 62.7 s Short that passes the kit's own checks. It hit two kit bugs and one loudness bug on the way, and all three are fixed in this version.

## Credits
The style comes from the stick-figure story Shorts on YouTube. This is an independent rebuild with free tools: the characters, stories, scripts and code are our own, and no other channel's videos, characters or assets are included.
