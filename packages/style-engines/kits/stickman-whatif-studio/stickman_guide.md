# CLAUDE.md: make ONE stick-figure story Short (flat cartoon people in 3D sets, free tools only)

You are Claude Code, and this folder is a one-video studio. Follow this file top to bottom. You'll make **one** finished vertical Short, 55 to 66 seconds, in a format that pulls tens of millions of views per video on YouTube Shorts right now:
- one true history story (or one "what if"), told fast by a lively male narrator;
- flat 2D cartoon people (big white round heads, small black faces, bean bodies, thin black limbs, hats) standing inside saturated 3D sets;
- a camera that never stops moving, a cut every 1.5 to 2.5 seconds, and 1 to 3 words of white caption at a time.

**Hard rules**
1. **One video.** No series, no "part 2", no channel plan. One video that's as good as the best ones in the format.
2. **Free only.** Blender, Python packages, the Kokoro voice model and a free font. Nothing that needs an account, an API key, a card or a login. If something asks for one, stop and use the free path here.
3. **Original.** The style is free to use; other channels' characters, scripts, names and logos are not. Draw your own cast with `kit/chars.py` and write your own story.
4. **True facts only.** Every fact in the script is checked on the web, with the page written into `story/sources.md`. If a fact can't be backed, cut it.
5. **Never paint over problems.** If a frame looks broken, fix the scene and re-render it. Captions don't hide anything.
6. **Headless only.** Blender always runs with `-b` (no window). Nothing in this kit opens a window or plays a sound.

Times below are from a PC with an RTX 3070 (8 GB). Slower GPUs take longer; any GPU or Apple Silicon works.

---

## 1. Setup (5 to 15 min, once)

1. Save this whole guide as `CLAUDE.md` in an empty folder (if it isn't already). Then unpack the kit and the examples from it with this exact snippet. Don't retype the files: one wrong character breaks a render 30 minutes in.
   ```python
   import os, re
   t = open("CLAUDE.md", encoding="utf-8").read()
   for name, body in re.findall(r"^`((?:kit|examples)/[\w./]+)`\n```\w*\n(.*?)\n```", t, re.S | re.M):
       os.makedirs(os.path.dirname(name), exist_ok=True)
       open(name, "w", encoding="utf-8").write(body + "\n"); print("wrote", name)
   ```
   It must print 16 files.
2. Run `python kit/setup.py` (Mac / Linux: `python3`). It finds or installs everything and writes `kit/env.json`:
   - a Python with `kokoro-onnx soundfile numpy pillow faster-whisper imageio-ffmpeg` (it makes its own venv if needed);
   - Blender 4.2 or newer (it downloads the free portable Blender if none is found; on a Mac, install Blender from blender.org first);
   - the Kokoro-82M voice model (Apache-2.0, about 350 MB), the faster-whisper `base.en` model for word times, and the Nunito caption font (OFL).

   Every download has a fallback: no font means a bold system font, no timing model means estimated word times, and no Kokoro means the computer's own voice (which `check.py` then fails, so fix it).
3. Below, `PY` means the `python` path in `kit/env.json` and `BLENDER` means its `blender` path.
4. Smoke test (2 to 4 min): copy `examples/smoke` to `smoke/`, then run
   ```
   PY kit/chars.py smoke
   PY kit/voice.py smoke
   BLENDER -b --factory-startup --python kit/render.py -- smoke --stills auto
   ```
   Open `smoke/cast/lineup.jpg` and the two JPGs in `smoke/stills/`. You should see a baker and a mayor standing on a cobbled street in sunshine, with houses, trees and mountains behind. If you do, the kit works.

## 2. Pick the story (15 min)

Pitch **8** true stories (or what-ifs), then score each 1 to 5 on these five points:
- **A strange act with a reason.** Someone did something that looks crazy ("sawed gaps into a railroad", "put a ball in a dragon's mouth"), or a rule exists that sounds silly ("soldiers break step on bridges"). The reason is the payoff.
- **A turn.** People doubted, laughed, or ignored it, and then something happened that proved the point.
- **It can be shown with flat people and simple 3D sets:** streets, rivers, bridges, rooms, fields, ships, walls, towers. Big physical moments (a crack, a fall, a splash, a crowd) beat abstract ones (money, laws, feelings).
- **The facts are checkable** on Wikipedia or a museum, university or newspaper page.
- **It ends on a punch line** you can say in one sentence.

Pick the top one. Then check every fact you plan to use on the web and write `story/sources.md`: a table of each claim, the page, and what the page says. Anything you can't back goes. Don't make up dialogue that changes the facts; one short invented mocking line ("You're wrecking my railroad!") is fine if it's clearly the gist of what happened.

## 3. Write the script (15 min): `story/script.json`

The shape that works, in this order:
1. **Hook, 0 to 3 s, one sentence.** The strange act or the strange rule, said as plain fact. No "did you know", no question, no "in this video".
2. **"You see,"** and the setup: who, where, what's at stake.
3. **The turn starts:** people doubt or mock it, with one short quoted line (give it its own `"voice"` so a second Kokoro voice reads it).
4. **The middle:** short, time-marked steps that build ("Then...", "Weeks later...", "On the hottest day...").
5. **The payoff, the last 15 to 20 s:** what happened, then the mechanism in one plain sentence.
6. **The ending:** the last line is the punch, and the video stops on it. No call to action, no "follow for more".

Rules:
- **198 to 238 words** in total (55 to 66 s at the format's pace). Count them.
- Short, concrete, visual sentences. Lots of "And", "But", "Then", "So". Spell numbers as they're said ("seventy-four", "1831" is fine as a year).
- Every line should give the scene something to show. If a line can't be drawn, rewrite it.
- No dashes, no semicolons, no brackets. Commas and full stops only (Kokoro reads them as pauses).

```json
{"title": "Why Soldiers Break Step on Bridges", "voice": "am_liam+am_puck", "speed": 1.22, "pause": 0.08,
 "lines": [{"text": "Soldiers are ordered to stop marching in step whenever they cross a bridge, because of one day in 1831."},
           {"text": "Left! Right! Left! Right!", "voice": "bm_george", "speed": 1.15, "who": "sergeant"}]}
```
- `voice` `am_liam+am_puck` (a 50/50 mix) is the narrator: a young, lively male storyteller. Don't change it without a reason.
- Quoted lines get their own voice (`bm_george`, `am_michael`, `am_fenrir`, `bm_lewis`; women: `af_heart`, `bf_emma`) and a `who` naming the character who says it.

## 4. Cast (5 min): `story/cast.json` then `PY kit/chars.py story`

Every person is drawn by the kit as flat PNG parts (head, faces, body, arms, legs). Describe them in `story/cast.json`:
```json
{"chars": {"sergeant": {"outfit": "#2c4a30", "trim": "#d8d8d0", "hat": "shako", "hat_color": "#18181c", "plume": "#2c4a30",
                        "hair": "short", "hair_color": "#4a2f1b", "extras": ["cross_straps", "belt", "epaulettes"], "facial": "mustache"}},
 "groups": {"rifleman": {"count": 12, "seed": 4, "base": {"outfit": "#2c4a30", "hat": "shako", "extras": ["cross_straps", "belt"]},
                         "vary": {"hair_color": ["#3b2a1e", "#a8743c"], "facial": ["none", "mustache", "stubble"]}}},
 "crowd": {"count": 18, "seed": 9}}
```
- **Hats:** none flat_cap bowler top_hat shako crown hard_hat police_cap chef beret helmet tricorn straw_hat headscarf.
- **Hair:** none short side_part spiky curly bun long ponytail. **facial:** none mustache beard stubble. **glasses:** true.
- **extras:** buttons belt cross_straps vest tie bowtie apron lab_coat sash collar badge epaulettes dress stripes.
- **height:** 1.0 is an adult (1.6 m); 0.72 is a child.
- **groups** make `name_01` to `name_NN` with small differences (soldiers, workers). **crowd** makes `crowd_01` to `crowd_NN` in mixed bright clothes.
- Main characters must be told apart by hat and outfit colour at phone size. Give the hero the strongest colour.

Open `story/cast/lineup.jpg` and check everyone reads clearly.

## 5. Voice (2 min): `PY kit/voice.py story`

It writes `story/voice.wav` and `story/timing.json` (the start and end of every word). It speeds the narrator up or down once by itself so the whole thing lands at 200 to 225 words a minute. Read its last line: it must say `engine kokoro` and a length of 55 to 66 s. If it's longer, cut words; never push the speed past 1.35.

## 6. Build the scene (the main work, 45 to 90 min): `story/scene.py`

`story/scene.py` starts with `from studio import *` and builds the whole Short in code with `kit/studio.py`. Read the worked example (section 10) before you write a line: copy its structure.

### 6.1 Sets

- **One set per story beat, far apart** (1000 m), so each shot sees only its own set and no set's mountains reach another: `A, B, C = V(0, 0, 0), V(1000, 0, 0), V(0, 1000, 0)`. The example uses 5 sets for 64 s. Sets come back 2 to 3 times.
- **Every outdoor set is a full place:** ground (`terrain`, or raised banks with `box`), something behind (`house_row`, trees, a wall), props in the foreground (`bench`, `barrel`, `crate`, `cart`, `fence`, `lamp_post`, `sign`), ground detail (`scatter` for grass tufts and flowers), and `mountains` plus `clouds` for the sky. An empty green plane is the fastest way to look cheap.
- **Indoor sets** get a floor, two or three walls, a window, furniture (`table`, `chair`, `shelf`, `candle`) and their own lights (`light("AREA", ...)`), with `look="indoor"` on their shots.
- **The hero object is the most detailed thing in the video.** In the example it's the chain bridge: plinths, columns with gold finials, catenary chains with hangers, link chains to the anchors, and the bolt that breaks. Build it from `box`, `cyl`, `ball`, `tube`, `chain` and friends, and group its moving parts (`group([...], at=pivot)`) so you can animate them.
- Colours: saturated and warm. Materials have a `kind` that adds texture: `M("#8a6440", "planks")`, `"wood"`, `"brick"`, `"stone"`, `"cobble"`, `"grass"`, `"metal"`, `"gold"`, `"water"`, `"glow"` (with `emit=`).

### 6.2 People

- `p = char("name", at, face=1)` puts a cast member on the ground at `at` (feet), always turned to the camera. `face=1` looks right on screen, `-1` left.
- Verbs (times in seconds): `p.walk(t0, t1, to, hz=1.3, phase=None)`, `p.march(t0, t1)` (steps on the spot), `p.move(t0, t1, to, kind="in")` (slides or falls), `p.bounce(t0, t1, amp, hz, axis)`, `p.turn(t, face)`, `p.expr(t, "shocked")`, `p.say(t0, t1)` (mouth flaps on the words), `p.gesture(t0, t1, "point")`, `p.tilt(t0, t1, deg)`, `p.gag(t0, t1, "steam")`, `p.hide(t)`, `p.show(t)`.
- **Expressions:** neutral happy grin smug angry shocked worried sad laugh sleep determined whistle dizzy. **Gestures:** point raise wave shrug hips hold scratch fist facepalm reach salute cover. **Gags:** steam sweat question exclaim zzz stars sparkle heart notes cross.
- A walk covers about 1.2 m a second. People marching together get `phase=0.0` so they step as one; a crowd gets random `hz` and `phase`.
- **Every face changes on its key word.** Shock on the crack, a grin on the joke, anger on the mocking line. Static faces read as cheap.
- The same cast member can appear in two sets: call `char()` twice.

### 6.3 Timing: tie everything to the words

- `T.at("word")` is when a word starts, `T.end("word")` when it ends, `T.line(i)` the start and end of line i, `T.dur` the video length.
- **A word said more than once needs `after=`** (the first time it's said after that many seconds): `T.at("Every", after=37)`. The kit stops with an error rather than guess, because a wrong guess silently puts a shot 10 seconds early.
- Every line gets at least one event that lands on its key word: a face change, a gesture, a prop moving, a splash.
- Prop helpers: `key_move(ob, t0, t1, to=..., rot=(x, y, z), kind="in")`, `pop_in(ob, t)`, `show_at(ob, t_on, t_off)`, `wobble(...)`, `prop_bounce(ob, t0, t1, amp, hz, axis)` (give people standing on it the same numbers in `p.bounce`), `splash(at, t, size)`.

### 6.4 Camera: a cut every 1.5 to 2.5 s, always moving

- `shot(t0, t1, target, yaw=(a, b), pitch=(a, b), dist=(a, b), lens=(a, b), target_b=None, look="day", fstop=4, shake=0)`. Every value is a start and end pair, so every shot moves. `yaw` 0 puts the camera south of the target looking north, 90 east, 180 north. `target_b` makes the camera track something that walks.
- Cut on the words: `shot(T.at("crack"), T.at("An"), ...)`. Shots must cover 0 to `T.dur` with no gaps (the render warns about gaps).
- Mix the moves the format uses: a fast push-in on the hook, low tracking shots beside walking people, slow orbits round the hero object, high wides for crowds, close-ups at `fstop=2.0` for faces and small objects.
- `lens` 22 to 26 for wides and walking shots, 28 to 38 for close-ups. `pitch` 2 to 8 is the low, dramatic angle the format loves.
- `look`: day, golden, dusk, night, overcast, indoor. Night shots need practical lights (`lamp_post(..., lit=True)`, glow bulbs, a `light("POINT", ...)`).

### 6.5 Look rules (each one cost a fix in our test runs)

- **Check where the camera is.** A camera inside a wall, a booth or a hill shows one flat colour. Look at the stills; if one is a single colour, move the camera or the prop.
- **Keep people out of props.** Feet go on the floor: on a deck, a road or a bank, give `at` the floor's height.
- **People 1 to 4 m from the camera for faces, 5 to 15 m for groups, 20 to 40 m for wides.** A face smaller than a caption letter doesn't read.
- **Never leave the sky empty:** `mountains()` and `clouds()` in every outdoor set.
- **The first frame already moves:** the hook shot starts mid-action (people already walking, the camera already pushing in).

## 7. Look at stills before rendering anything long (loop until right)

```
BLENDER -b --factory-startup --python kit/render.py -- story --stills auto
```
It renders one half-size still from the middle of every shot into `story/stills/` (about 5 to 10 min for 30 shots, most of it building the scene). Open every one and ask:
- Is the subject the line is about clearly in frame and in focus?
- Is anything inside anything else (a camera in a wall, a person in a prop)?
- Does each set look like a full place, with something behind and something in front?
- Do the faces show the right expression for the line?

Fix the scene and run it again. Use `--stills 12.5,30.2` for exact moments, and check a still just after each cut and in the middle of any fast move: the auto stills only show the middle of each shot. Don't render the full video until every still is right.

## 8. Render, finish, check (40 to 70 min, mostly unattended)

1. `BLENDER -b --factory-startup --python kit/render.py -- story` renders every frame to `story/frames/` (about 1 to 1.5 s a frame on an RTX 3070, so 30 to 50 min for 64 s). It's resume-safe: run it again after a crash and it skips the frames already done. Use `--frames 1-300` to render a part. Because done frames are skipped, **delete the old JPGs in `story/frames/` for a range before you re-render it**, or nothing changes. Look at a few rendered frames around the cuts while it runs: mid-shot stills miss fast pans and people walking through the frame.
2. `PY kit/finish.py story` adds the captions (1 to 3 words, on the spoken word, 70% down the frame) and the voice, and writes `story/final.mp4` (H.264, 1080x1920, 30 fps, -14 LUFS).
   - **Music (optional):** put your own free music file in `story/` as `music.mp3` (for example from the YouTube Audio Library or Pixabay Music) and run finish again. It sits about 18 dB under the voice and fades at the end. Nothing is generated in code.
3. `PY kit/check.py story` checks size, length, voice engine, pace, loudness, cuts, frozen frames, black frames, flashes and captions. Every FAIL line names its fix. Open `story/check/sheet.jpg`, `hook.jpg` and `ending.jpg`.

## 9. Before you call it done: the rater

1. `PY kit/rater/rate_prep.py story/final.mp4` writes a folder of frames, sheets and numbers.
2. Ask a fresh Claude (a new chat, or a subagent that hasn't seen your work) to rate that folder with `kit/rater/RATER_PROMPT.md`. Don't tell it who made the video.
3. **GOOD** means every row is 7 or more and the total is 60 or more out of 80. If it says WEAK, do its top fix (in `scene.py`, never by painting over), delete those frames from `story/frames/`, re-render them (`--frames a-b`), finish, check and rate again. Up to 3 rounds.

## 10. The worked example: "Why Soldiers Break Step on Bridges"

The files in `examples/bridge/` make the example video: copy the folder to `story/` and run sections 4 to 8 on it. Read `scene.py` before you write your own: it shows sets far apart, a hero object with moving parts, people tied to words, a deck and the people on it bouncing together, a collapse with splashes, a night set with lights, and 33 shots that cut on the words.

## 11. The kit (unpacked by the snippet in step 1)

`kit/studio.py`
```python
"""studio.py: the Blender side of the kit. story/scene.py does `from studio import *` and builds the whole Short with it.

Run through kit/render.py, never by hand:
    BLENDER -b --factory-startup --python kit/render.py -- story --stills auto      one still per shot (fast look check)
    BLENDER -b --factory-startup --python kit/render.py -- story                    the full render, frames to story/frames/

What is in here (all free, all built in code, no downloads):
    timing      T.at("word"), T.end("word"), T.line(i), T.dur   word times from story/timing.json
    looks       day / golden / night / dusk / indoor / overcast skies and sun, switched per shot
    materials   M(color, kind=...) paint wood planks brick stone cobble grass dirt sand water metal gold glass glow fabric rock snow
    shapes      box cyl cone ball rock_shape prism plane tube text3d, all with soft bevels
    props       tree bush rock lamp_post fence bench barrel crate cart flag house house_row window door table chair shelf
                candle lantern sign clouds mountains terrain water road rails chain arrow crowd_spots
    characters  C = char("name", at, face) then C.walk C.move C.say C.expr C.gesture C.gag C.tilt C.hide C.show
    camera      shot(t0, t1, target, yaw, pitch, dist, lens, ...): every shot moves; hard cut at each shot start
The 2.5D look: 3D sets with soft light and depth of field, flat 2D people who always turn to the camera."""
import bpy, bmesh, json, math, os, random
from mathutils import Vector, Euler, Matrix

STORY = os.environ["STUDIO_STORY"]
KIT = os.path.dirname(os.path.abspath(__file__))
FPS = 30
PREVIEW = os.environ.get("STUDIO_PREVIEW") == "1"
_MATS, _IMGS = {}, {}
_CHARS, _SHOTS, _LOOKS_AT = [], [], []
_RNG = random.Random(11)

# ------------------------------------------------------------------ small helpers

def fr(t):
    """time in seconds -> frame number (frame 1 = 0.0 s)"""
    return int(round(t * FPS)) + 1


def ease(s, kind="inout"):
    s = max(0.0, min(1.0, s))
    if kind == "in": return s * s * s
    if kind == "out": return 1 - (1 - s) ** 3
    if kind == "linear": return s
    if kind == "back":
        c = 1.70158 * 1.15
        return 1 + (c + 1) * (s - 1) ** 3 + c * (s - 1) ** 2
    return s * s * (3 - 2 * s)


def lerp(a, b, s):
    if isinstance(a, (int, float)): return a + (b - a) * s
    return Vector(a).lerp(Vector(b), s)


def V(*a):
    return Vector(a[0]) if len(a) == 1 else Vector(a)


def _try(obj, name, value):
    try:
        setattr(obj, name, value)
        return True
    except Exception:
        return False


def shash(text):
    """a stable number from a name (Python's own hash() changes every run)"""
    import zlib
    return zlib.crc32(str(text).encode("utf-8"))


def rnd(seed=None):
    return random.Random(seed) if seed is not None else _RNG


# ------------------------------------------------------------------ timing

class Timing:
    """word times from story/timing.json (written by kit/voice.py)"""

    def __init__(self, path):
        d = json.load(open(path, encoding="utf-8"))
        self.lines = d["lines"]
        self.words = []
        for li, L in enumerate(self.lines):
            for w in L["words"]:
                self.words.append({"w": w["w"], "n": _norm(w["w"]), "s": w["s"], "e": w["e"], "line": li})
        self.dur = float(d.get("video_end", d["voice_end"] + 0.35))
        self.voice_end = float(d["voice_end"])

    def _find(self, word, n=None, after=None):
        k = _norm(word)
        hits = [w for w in self.words if w["n"] == k and w["s"] >= (after or 0.0) - 1e-6]
        if len(hits) < (n or 1):
            near = sorted({w["w"] for w in self.words if k[:3] and w["n"].startswith(k[:3])})
            raise KeyError(f"word '{word}' (#{n or 1}, after {after or 0:.2f} s) is not in the narration. Similar: {near[:8]}")
        if n is None and after is None and len(hits) > 1:
            # "Every" also matches the "every" said 10 seconds earlier: a silent wrong time breaks shots, so stop here
            raise KeyError(f"word '{word}' is said {len(hits)} times (at " + ", ".join(f"{w['s']:.2f}" for w in hits) +
                           f" s): write T.at('{word}', after=SECONDS) with a time just before the one you mean")
        return hits[(n or 1) - 1]

    def at(self, word, n=None, after=None):
        """start time of this word. Said more than once? Add after=seconds (the first time it is said after that) or n=2"""
        return self._find(word, n, after)["s"]

    def end(self, word, n=None, after=None):
        return self._find(word, n, after)["e"]

    def line(self, i):
        L = self.lines[i]
        return L["start"], L["end"]

    def words_in(self, t0, t1):
        return [w for w in self.words if t0 - 1e-6 <= w["s"] < t1]


def _norm(w):
    return "".join(ch for ch in w.lower() if ch.isalnum())


T = Timing(os.path.join(STORY, "timing.json"))

# ------------------------------------------------------------------ scene setup and looks

LOOKS = {
    # zenith, horizon, ground bounce, world strength, sun energy, sun colour, sun elevation, sun azimuth (deg), haze
    "day":      dict(zen=(0.035, 0.20, 0.80), hor=(0.36, 0.62, 0.96), gnd=(0.30, 0.28, 0.22), world=1.0, sun=4.6, sun_col=(1.0, 0.93, 0.80), elev=42, azim=-35),
    "golden":   dict(zen=(0.10, 0.22, 0.66), hor=(1.0, 0.58, 0.30), gnd=(0.36, 0.25, 0.16), world=0.95, sun=4.6, sun_col=(1.0, 0.72, 0.44), elev=16, azim=-60),
    "dusk":     dict(zen=(0.08, 0.08, 0.32), hor=(0.95, 0.42, 0.36), gnd=(0.16, 0.12, 0.14), world=0.85, sun=2.2, sun_col=(1.0, 0.55, 0.45), elev=7, azim=-70),
    "night":    dict(zen=(0.010, 0.025, 0.11), hor=(0.06, 0.10, 0.30), gnd=(0.03, 0.04, 0.07), world=1.0, sun=1.1, sun_col=(0.55, 0.66, 1.0), elev=40, azim=140),
    "overcast": dict(zen=(0.40, 0.48, 0.60), hor=(0.70, 0.73, 0.76), gnd=(0.30, 0.30, 0.30), world=1.3, sun=1.4, sun_col=(0.9, 0.92, 1.0), elev=60, azim=-20),
    "indoor":   dict(zen=(0.30, 0.24, 0.18), hor=(0.36, 0.30, 0.24), gnd=(0.20, 0.16, 0.12), world=0.55, sun=0.0, sun_col=(1.0, 0.9, 0.8), elev=50, azim=0),
}


def setup(duration=None, samples=None):
    """empty scene, EEVEE, 1080x1920 at 30 fps, sky, sun, colour management, depth of field"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    dur = duration or T.dur
    sc.render.fps = FPS
    sc.frame_start, sc.frame_end = 1, fr(dur) - 1
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 1080, 1920
    sc.render.resolution_percentage = 50 if PREVIEW else 100
    ee = sc.eevee
    _try(ee, "taa_render_samples", 8 if PREVIEW else int(samples or os.environ.get("STUDIO_SAMPLES", "24")))
    _try(ee, "use_raytracing", True)
    _try(ee, "use_shadows", True)
    _try(ee, "shadow_ray_count", 2)
    _try(ee, "shadow_step_count", 8)
    _try(ee, "use_fast_gi", True)
    _try(ee, "fast_gi_distance", 3.0)
    _try(ee, "use_volumetric_shadows", False)
    sc.render.use_motion_blur = not PREVIEW
    _try(sc.render, "motion_blur_shutter", 0.5)
    _try(sc.render, "motion_blur_position", "START")
    _try(sc.view_settings, "view_transform", os.environ.get("STUDIO_VIEW", "Standard"))
    _try(sc.view_settings, "look", os.environ.get("STUDIO_LOOK", "Medium High Contrast"))
    _try(sc.view_settings, "exposure", float(os.environ.get("STUDIO_EXPOSURE", "-0.3")))
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 92
    sc.render.use_overwrite = False
    sc.render.use_placeholder = True
    _world()
    sd = bpy.data.lights.new("sun", "SUN"); sd.angle = math.radians(3.0)
    _try(sd, "shadow_maximum_resolution", 0.001)
    sun = bpy.data.objects.new("sun", sd); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.sensor_fit = "VERTICAL"; cam.data.sensor_height = 24.0
    cam.data.clip_start = 0.05; cam.data.clip_end = 900
    cam.data.dof.use_dof = True
    cam.data.dof.aperture_fstop = 4.0
    _bloom(sc)
    _apply_look("day", 1)
    return sc


def _world():
    w = bpy.data.worlds.new("sky"); bpy.context.scene.world = w; w.use_nodes = True
    nt = w.node_tree; N = nt.nodes; L = nt.links; N.clear()
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Generated"], sep.inputs["Vector"])
    # up = max(z, 0) ** 0.55 blends horizon -> zenith; below the horizon: ground bounce
    up = N.new("ShaderNodeMath"); up.operation = "MAXIMUM"; up.inputs[1].default_value = 0.0; L.new(sep.outputs["Z"], up.inputs[0])
    pw = N.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 0.55; L.new(up.outputs[0], pw.inputs[0])
    zen = N.new("ShaderNodeRGB"); zen.name = "ZEN"; hor = N.new("ShaderNodeRGB"); hor.name = "HOR"; gnd = N.new("ShaderNodeRGB"); gnd.name = "GND"
    mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"; L.new(pw.outputs[0], mix.inputs["Factor"])
    L.new(hor.outputs[0], mix.inputs["A"]); L.new(zen.outputs[0], mix.inputs["B"])
    below = N.new("ShaderNodeMath"); below.operation = "LESS_THAN"; below.inputs[1].default_value = -0.02; L.new(sep.outputs["Z"], below.inputs[0])
    mix2 = N.new("ShaderNodeMix"); mix2.data_type = "RGBA"; L.new(below.outputs[0], mix2.inputs["Factor"])
    L.new(mix.outputs["Result"], mix2.inputs["A"]); L.new(gnd.outputs[0], mix2.inputs["B"])
    bg = N.new("ShaderNodeBackground"); bg.name = "BG"
    L.new(mix2.outputs["Result"], bg.inputs["Color"])
    out = N.new("ShaderNodeOutputWorld"); L.new(bg.outputs[0], out.inputs["Surface"])


def _bloom(sc):
    """a soft glow on bright things (lamps, windows, the sun on water). Skipped quietly if this Blender can't."""
    try:
        if hasattr(sc, "compositing_node_group"):
            tree = bpy.data.node_groups.new("comp", "CompositorNodeTree")
            sc.compositing_node_group = tree
            gi = tree.interface.new_socket("Image", in_out="INPUT", socket_type="NodeSocketColor")
            go = tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
            rl = tree.nodes.new("CompositorNodeRLayers")
            gl = tree.nodes.new("CompositorNodeGlare")
            out = tree.nodes.new("NodeGroupOutput")
            for k, v in (("glare_type", "BLOOM"), ("quality", "MEDIUM")):
                _try(gl, k, v)
            for nm, v in (("Threshold", 1.0), ("Strength", 0.35), ("Size", 0.6)):
                if nm in gl.inputs: gl.inputs[nm].default_value = v
            tree.links.new(rl.outputs["Image"], gl.inputs["Image"])
            sat = float(os.environ.get("STUDIO_SAT", "1.12"))
            hs = tree.nodes.new("CompositorNodeHueSat")
            for nm, v in (("Saturation", sat), ("Value", 1.0), ("Hue", 0.5), ("Factor", 1.0), ("Fac", 1.0)):
                if nm in hs.inputs: hs.inputs[nm].default_value = v
            tree.links.new(gl.outputs["Image"], hs.inputs["Image"])
            tree.links.new(hs.outputs["Image"], out.inputs[0])
        else:
            sc.use_nodes = True
            tree = sc.node_tree; tree.nodes.clear()
            rl = tree.nodes.new("CompositorNodeRLayers"); gl = tree.nodes.new("CompositorNodeGlare"); comp = tree.nodes.new("CompositorNodeComposite")
            _try(gl, "glare_type", "BLOOM") or _try(gl, "glare_type", "FOG_GLOW")
            _try(gl, "mix", -0.75); _try(gl, "threshold", 1.0)
            tree.links.new(rl.outputs["Image"], gl.inputs["Image"]); tree.links.new(gl.outputs["Image"], comp.inputs["Image"])
    except Exception as e:
        print("bloom skipped:", e)


def _apply_look(name, frame):
    L = LOOKS[name]
    w = bpy.context.scene.world; N = w.node_tree.nodes
    for key, node in (("zen", "ZEN"), ("hor", "HOR"), ("gnd", "GND")):
        N[node].outputs[0].default_value = (*L[key], 1)
        N[node].outputs[0].keyframe_insert("default_value", frame=frame)
    N["BG"].inputs["Strength"].default_value = L["world"]; N["BG"].inputs["Strength"].keyframe_insert("default_value", frame=frame)
    sun = bpy.data.objects["sun"]
    sun.data.energy = L["sun"]; sun.data.keyframe_insert("energy", frame=frame)
    sun.data.color = L["sun_col"]; sun.data.keyframe_insert("color", frame=frame)
    sun.rotation_euler = Euler((math.radians(90 - L["elev"]), 0, math.radians(L["azim"])))
    sun.keyframe_insert("rotation_euler", frame=frame)


def _constant(idblock):
    ad = getattr(idblock, "animation_data", None)
    if not ad or not ad.action: return
    for fc in _fcurves(ad.action):
        for k in fc.keyframe_points: k.interpolation = "CONSTANT"


def _fcurves(action):
    """F-curves of an action in Blender 4.x (action.fcurves) and 5.x (layered actions)"""
    if hasattr(action, "fcurves") and action.fcurves is not None:
        try:
            return list(action.fcurves)
        except Exception:
            pass
    out = []
    for layer in getattr(action, "layers", []):
        for strip in layer.strips:
            for cb in getattr(strip, "channelbags", []):
                out += list(cb.fcurves)
    return out


# ------------------------------------------------------------------ materials

def _hex(c):
    if isinstance(c, str):
        h = c.lstrip("#")
        return tuple((int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))
    return tuple(c[:3])


def M(color="#bbbbbb", kind="paint", rough=None, scale=1.0, var=None, metal=None, emit=0.0, color2=None, bump=None, alpha=1.0, key=None):
    """a stylized procedural material. color: '#rrggbb' or (r, g, b) linear. kind:
    paint (soft mottled colour), wood, planks, brick, stone, cobble, grass, dirt, sand, rock, snow, water, metal, gold, glass,
    glow (emission), fabric (fine weave), stripes (color + color2), checker (color + color2). scale = metres per pattern."""
    k = key or f"{kind}|{color}|{color2}|{rough}|{scale}|{var}|{metal}|{emit}|{alpha}"
    if k in _MATS: return _MATS[k]
    c = _hex(color)
    c2 = _hex(color2) if color2 else None
    m = bpy.data.materials.new(kind); _MATS[k] = m
    m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    b = N["Principled BSDF"]
    _try(b.inputs["Specular IOR Level"], "default_value", 0.3)
    tc = N.new("ShaderNodeTexCoord"); mp = N.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / scale, 1 / scale, 1 / scale)
    L.new(tc.outputs["Object"], mp.inputs["Vector"])
    vec = mp.outputs["Vector"]

    def noise(sc=4.0, detail=3.0, rgh=0.55):
        n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = sc; n.inputs["Detail"].default_value = detail
        _try(n.inputs["Roughness"], "default_value", rgh); L.new(vec, n.inputs["Vector"]); return n

    def ramp(fac, a, bcol):
        mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"
        L.new(fac, mx.inputs["Factor"]); mx.inputs["A"].default_value = (*a, 1); mx.inputs["B"].default_value = (*bcol, 1)
        return mx.outputs["Result"]

    def tone(col, k):
        return tuple(max(0.0, min(1.0, v * k)) for v in col)

    def bumpit(height, strength):
        bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = strength
        L.new(height, bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])

    v = var if var is not None else 0.18
    R = 0.6
    if kind in ("paint", "fabric", "snow"):
        n = noise(3.0 / max(scale, 1e-3) * scale, 3, 0.5)
        col = ramp(n.outputs["Fac"], tone(c, 1 - v), tone(c, 1 + v * 0.8))
        L.new(col, b.inputs["Base Color"]); R = 0.65 if kind != "snow" else 0.8
        if kind == "fabric":
            w = N.new("ShaderNodeTexWave"); w.inputs["Scale"].default_value = 60; L.new(vec, w.inputs["Vector"]); bumpit(w.outputs["Fac"], 0.08)
        else:
            bumpit(n.outputs["Fac"], bump if bump is not None else 0.12)
    elif kind in ("wood", "planks"):
        w = N.new("ShaderNodeTexWave"); w.wave_type = "BANDS"; _try(w, "bands_direction", "Z") ; w.inputs["Scale"].default_value = 2.5
        w.inputs["Distortion"].default_value = 6.0; w.inputs["Detail"].default_value = 2.0; L.new(vec, w.inputs["Vector"])
        col = ramp(w.outputs["Fac"], tone(c, 0.72), tone(c, 1.15))
        if kind == "planks":
            br = N.new("ShaderNodeTexBrick"); L.new(vec, br.inputs["Vector"])
            br.inputs["Scale"].default_value = 1.0; br.inputs["Mortar Size"].default_value = 0.012
            _try(br.inputs["Brick Width"], "default_value", 1.6); _try(br.inputs["Row Height"], "default_value", 0.22)
            br.offset = 0.5; br.squash = 1.0
            br.inputs["Color1"].default_value = (1, 1, 1, 1); br.inputs["Color2"].default_value = (0.82, 0.82, 0.82, 1)
            br.inputs["Mortar"].default_value = (0.15, 0.15, 0.15, 1)
            mul = N.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1.0
            L.new(col, mul.inputs["A"]); L.new(br.outputs["Color"], mul.inputs["B"]); col = mul.outputs["Result"]
            bumpit(br.outputs["Fac"], 0.35)
        else:
            bumpit(w.outputs["Fac"], 0.15)
        L.new(col, b.inputs["Base Color"]); R = 0.7
    elif kind in ("brick", "stone"):
        # the brick texture is flat (X/Y), so project it per face: floors use X/Y, walls facing Y use X/Z, walls facing X use Y/Z
        # (without this, walls show vertical stripes instead of courses)
        def mth(op, a, b2=None):
            n_ = N.new("ShaderNodeMath"); n_.operation = op
            (L.new(a, n_.inputs[0]) if not isinstance(a, (int, float)) else n_.inputs[0].__setattr__("default_value", a))
            if b2 is not None:
                (L.new(b2, n_.inputs[1]) if not isinstance(b2, (int, float)) else n_.inputs[1].__setattr__("default_value", b2))
            return n_.outputs[0]
        sn = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Normal"], sn.inputs[0])
        ax, ay, az = (mth("ABSOLUTE", sn.outputs[i]) for i in range(3))
        wy = mth("MULTIPLY", mth("GREATER_THAN", ay, ax), mth("GREATER_THAN", ay, az))
        wx = mth("MULTIPLY", mth("GREATER_THAN", ax, ay), mth("GREATER_THAN", ax, az))
        sp = N.new("ShaderNodeSeparateXYZ"); L.new(vec, sp.inputs[0])
        px, py, pz = sp.outputs[0], sp.outputs[1], sp.outputs[2]
        u = mth("ADD", px, mth("MULTIPLY", wx, mth("SUBTRACT", py, px)))
        v = mth("ADD", py, mth("MULTIPLY", mth("ADD", wy, wx), mth("SUBTRACT", pz, py)))
        cv = N.new("ShaderNodeCombineXYZ"); L.new(u, cv.inputs[0]); L.new(v, cv.inputs[1])
        br = N.new("ShaderNodeTexBrick"); L.new(cv.outputs[0], br.inputs["Vector"])
        br.inputs["Scale"].default_value = 1.0 if kind == "brick" else 0.6
        br.inputs["Mortar Size"].default_value = 0.02 if kind == "brick" else 0.03
        _try(br.inputs["Brick Width"], "default_value", 0.5 if kind == "brick" else 0.9)
        _try(br.inputs["Row Height"], "default_value", 0.2 if kind == "brick" else 0.45)
        n = noise(6, 2, 0.5)
        a = ramp(n.outputs["Fac"], tone(c, 0.8), tone(c, 1.12)); a2 = ramp(n.outputs["Fac"], tone(c, 0.68), tone(c, 0.95))
        L.new(a, br.inputs["Color1"]); L.new(a2, br.inputs["Color2"])
        br.inputs["Mortar"].default_value = (*tone(c2 or (0.8, 0.78, 0.72), 1.0), 1)
        L.new(br.outputs["Color"], b.inputs["Base Color"]); bumpit(br.outputs["Fac"], 0.4); R = 0.85
    elif kind == "cobble":
        vo = N.new("ShaderNodeTexVoronoi"); vo.inputs["Scale"].default_value = 3.5; L.new(vec, vo.inputs["Vector"])
        _try(vo, "feature", "F1")
        vo2 = N.new("ShaderNodeTexVoronoi"); vo2.inputs["Scale"].default_value = 3.5; _try(vo2, "feature", "DISTANCE_TO_EDGE"); L.new(vec, vo2.inputs["Vector"])
        col = ramp(vo.outputs["Color"], tone(c, 0.8), tone(c, 1.1))
        edge = N.new("ShaderNodeMapRange"); edge.inputs["From Max"].default_value = 0.06; L.new(vo2.outputs["Distance"], edge.inputs["Value"])
        mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; L.new(edge.outputs["Result"], mx.inputs["Factor"])
        mx.inputs["A"].default_value = (*tone(c, 0.45), 1); L.new(col, mx.inputs["B"])
        L.new(mx.outputs["Result"], b.inputs["Base Color"]); bumpit(edge.outputs["Result"], 0.5); R = 0.8
    elif kind in ("grass", "dirt", "sand", "rock"):
        n = noise({"grass": 8, "dirt": 5, "sand": 14, "rock": 3}[kind], 4, 0.6)
        n2 = noise(40, 2, 0.5)
        k1 = {"grass": (0.75, 1.2), "dirt": (0.7, 1.15), "sand": (0.88, 1.08), "rock": (0.62, 1.2)}[kind]
        col = ramp(n.outputs["Fac"], tone(c, k1[0]), tone(c, k1[1]))
        mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs["Factor"].default_value = 0.35
        L.new(col, mx.inputs["A"]); L.new(n2.outputs["Color"], mx.inputs["B"])
        L.new(mx.outputs["Result"] if kind != "grass" else col, b.inputs["Base Color"])
        bumpit(n2.outputs["Fac"] if kind != "rock" else n.outputs["Fac"], 0.25 if kind != "rock" else 0.6); R = 0.9
    elif kind == "water":
        b.inputs["Base Color"].default_value = (*c, 1); R = 0.06
        _try(b.inputs["Transmission Weight"], "default_value", 0.0)
        n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 1.6; n.inputs["Detail"].default_value = 3
        mp2 = N.new("ShaderNodeMapping"); L.new(tc.outputs["Object"], mp2.inputs["Vector"]); L.new(mp2.outputs["Vector"], n.inputs["Vector"])
        d = mp2.inputs["Location"].driver_add("default_value", 2).driver; d.type = "SCRIPTED"; d.expression = "frame/90"
        d = mp2.inputs["Location"].driver_add("default_value", 0).driver; d.type = "SCRIPTED"; d.expression = "frame/240"
        bumpit(n.outputs["Fac"], 0.35)
        lw = N.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.35
        col = ramp(lw.outputs["Facing"], c, tuple(min(1, x * 1.8 + 0.08) for x in c))
        L.new(col, b.inputs["Base Color"])
    elif kind in ("metal", "gold"):
        b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Metallic"].default_value = 1.0
        n = noise(5, 3, 0.5); rr = N.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value = 0.22; rr.inputs["To Max"].default_value = 0.45
        L.new(n.outputs["Fac"], rr.inputs["Value"]); L.new(rr.outputs["Result"], b.inputs["Roughness"]); R = None
    elif kind == "glass":
        b.inputs["Base Color"].default_value = (*c, 1); _try(b.inputs["Transmission Weight"], "default_value", 1.0); R = 0.05
        _try(m, "surface_render_method", "BLENDED")
    elif kind == "glow":
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Emission Color"].default_value = (*c, 1); b.inputs["Emission Strength"].default_value = emit or 4.0; R = 0.5
    elif kind in ("stripes", "checker"):
        if kind == "stripes":
            w = N.new("ShaderNodeTexWave"); w.wave_type = "BANDS"; w.inputs["Scale"].default_value = 2.0; L.new(vec, w.inputs["Vector"])
            st = N.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = 0.5; L.new(w.outputs["Fac"], st.inputs[0]); f = st.outputs[0]
        else:
            ch = N.new("ShaderNodeTexChecker"); ch.inputs["Scale"].default_value = 2.0; L.new(vec, ch.inputs["Vector"]); f = ch.outputs["Fac"]
        col = ramp(f, c, c2 or (0.95, 0.95, 0.92)); L.new(col, b.inputs["Base Color"]); R = 0.6
    else:
        b.inputs["Base Color"].default_value = (*c, 1)
    if R is not None:
        b.inputs["Roughness"].default_value = rough if rough is not None else R
    if metal is not None:
        b.inputs["Metallic"].default_value = metal
    if emit and kind != "glow":
        b.inputs["Emission Color"].default_value = (*c, 1); b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha; _try(m, "surface_render_method", "BLENDED")
    return m


# ------------------------------------------------------------------ shapes

def _link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _finish(ob, mat, bevel, smooth=True):
    if mat is not None:
        ob.data.materials.append(mat if not isinstance(mat, str) else M(mat))
    if bevel:
        bv = ob.modifiers.new("bevel", "BEVEL"); bv.width = bevel; bv.segments = 3; bv.limit_method = "ANGLE"
        _try(bv, "harden_normals", True)
    if smooth:
        for p in ob.data.polygons: p.use_smooth = True
        _try(ob.data, "set_sharp_from_angle", None)
        try:
            ob.data.set_sharp_from_angle(angle=math.radians(35))
        except Exception:
            try:
                ob.modifiers.new("autosmooth", "SMOOTH_BY_ANGLE")
            except Exception:
                pass
    return ob


def box(size, at, mat="#cccccc", bevel=0.03, origin="bottom", rot=(0, 0, 0), name="box"):
    """a box of size (x, y, z) metres. origin bottom: `at` is the centre of its bottom face."""
    sx, sy, sz = size
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx; v.co.y *= sy; v.co.z *= sz
        if origin == "bottom": v.co.z += sz / 2
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me)); ob.location = at; ob.rotation_euler = [math.radians(a) for a in rot]
    return _finish(ob, M(mat) if isinstance(mat, str) else mat, min(bevel, min(size) * 0.45) if bevel else 0)


def cyl(r, h, at, mat="#cccccc", axis="Z", seg=32, r2=None, bevel=0.0, origin="bottom", rot=None, name="cyl"):
    """a cylinder (or a cone/frustum with r2) along axis X, Y or Z"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    if origin == "bottom":
        for v in bm.verts: v.co.z += h / 2
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me)); ob.location = at
    if rot is not None: ob.rotation_euler = [math.radians(a) for a in rot]
    elif axis == "X": ob.rotation_euler = (0, math.radians(90), 0)
    elif axis == "Y": ob.rotation_euler = (math.radians(-90), 0, 0)
    return _finish(ob, M(mat) if isinstance(mat, str) else mat, bevel)


def cone(r, h, at, mat="#cccccc", seg=24, name="cone"):
    return cyl(r, h, at, mat, seg=seg, r2=0.0, name=name)


def ball(r, at, mat="#cccccc", squash=(1, 1, 1), noise=0.0, seg=24, seed=None, name="ball"):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(8, seg // 2), radius=r)
    rr = rnd(seed if seed is not None else shash(name) & 0xffff)
    for v in bm.verts:
        v.co.x *= squash[0]; v.co.y *= squash[1]; v.co.z *= squash[2]
        if noise: v.co *= 1 + noise * (rr.random() - 0.5)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me)); ob.location = at
    return _finish(ob, M(mat) if isinstance(mat, str) else mat, 0)


def rock_shape(size, at, mat=None, seed=1, flat=0.7, name="rock"):
    """a lumpy low-poly rock about `size` metres across"""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=size / 2)
    rr = rnd(seed)
    for v in bm.verts:
        v.co *= 0.75 + 0.5 * rr.random()
        v.co.z *= flat
        if v.co.z < -size * 0.12: v.co.z = -size * 0.12
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me)); ob.location = at; ob.rotation_euler = (0, 0, rr.random() * 6.28)
    return _finish(ob, mat or M("#8b8478", "rock", scale=1.5), 0, smooth=False)


def prism(profile, depth, at, mat="#cccccc", axis="Y", bevel=0.0, name="prism"):
    """extrude a 2D outline [(u, v), ...] (counter-clockwise, u = x, v = z) by depth along Y (centred)"""
    bm = bmesh.new()
    a = [bm.verts.new((u, -depth / 2, z)) for u, z in profile]
    b = [bm.verts.new((u, depth / 2, z)) for u, z in profile]
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[j], a[i], b[i], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me)); ob.location = at
    if axis == "X": ob.rotation_euler = (0, 0, math.radians(90))
    return _finish(ob, M(mat) if isinstance(mat, str) else mat, bevel, smooth=False)


def plane(size, at, mat="#cccccc", rot=(0, 0, 0), name="plane", subdiv=0):
    sx, sy = size
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1 + subdiv, y_segments=1 + subdiv, size=0.5)
    for v in bm.verts: v.co.x *= sx; v.co.y *= sy
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me)); ob.location = at; ob.rotation_euler = [math.radians(a) for a in rot]
    return _finish(ob, M(mat) if isinstance(mat, str) else mat, 0)


def tube(points, r, mat="#333333", seg=8, name="tube"):
    """a round tube through 3D points (ropes, cables, pipes, chains seen from afar)"""
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = max(1, seg // 4)
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY"); sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points): p.co = (*q, 1)
    ob = _link(bpy.data.objects.new(name, cu))
    ob.data.materials.append(M(mat) if isinstance(mat, str) else mat)
    return ob


def text3d(text, at, size=0.5, mat="#222222", depth=0.02, align="CENTER", rot=(90, 0, 0), font=None, name="text"):
    """3D text (signs, newspapers, labels). Standing up and facing -Y by default."""
    cu = bpy.data.curves.new(name, "FONT"); cu.body = text; cu.size = size; cu.extrude = depth
    cu.align_x = align; cu.align_y = "CENTER"
    f = font or os.environ.get("STUDIO_FONT")
    if f and os.path.exists(f):
        try: cu.font = bpy.data.fonts.load(f, check_existing=True)
        except Exception: pass
    ob = _link(bpy.data.objects.new(name, cu)); ob.location = at; ob.rotation_euler = [math.radians(a) for a in rot]
    ob.data.materials.append(M(mat) if isinstance(mat, str) else mat)
    return ob


def group(objs, name="group", at=None):
    """parent objects under one empty so they move together; returns the empty"""
    e = bpy.data.objects.new(name, None); _link(e)
    if at is not None: e.location = at
    inv = Matrix.LocRotScale(e.location, e.rotation_euler, e.scale).inverted()
    for o in objs:
        if o.parent is None:      # world = parent @ inverse @ own = own: nothing moves, no slow scene update needed
            o.parent = e; o.matrix_parent_inverse = inv
        else:
            bpy.context.view_layer.update()
            mw = o.matrix_world.copy(); o.parent = e; o.matrix_parent_inverse = e.matrix_world.inverted(); o.matrix_world = mw
    return e


def light(kind, at, energy=200, color=(1, 0.8, 0.6), radius=0.2, reach=25, rot=(0, 0, 0), name="light"):
    """a local light: POINT, AREA or SPOT. reach = metres it affects (keeps far sets unlit by it)"""
    ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = color
    _try(ld, "shadow_soft_size", radius); _try(ld, "use_custom_distance", True); _try(ld, "cutoff_distance", reach)
    if kind == "AREA": ld.size = radius
    ob = _link(bpy.data.objects.new(name, ld)); ob.location = at; ob.rotation_euler = [math.radians(a) for a in rot]
    return ob


# ------------------------------------------------------------------ keyframe helpers for props

def key_move(ob, t0, t1, to=None, rot=None, scale=None, kind="inout", frm=None):
    """animate an object from its current (or `frm`) state at t0 to `to` / rot (degrees) / scale at t1"""
    f0, f1 = fr(t0), fr(t1)
    a_loc, a_rot, a_sc = (Vector(frm) if frm else ob.location.copy()), ob.rotation_euler.copy(), ob.scale.copy()
    b_loc = Vector(to) if to is not None else a_loc
    b_rot = Euler([math.radians(x) for x in rot]) if rot is not None else a_rot
    b_sc = Vector(scale) if scale is not None else a_sc
    step = 1 if (f1 - f0) < 90 else 2
    for f in list(range(f0, f1, step)) + [f1]:
        s = ease((f - f0) / max(1, f1 - f0), kind)
        ob.location = a_loc.lerp(b_loc, s); ob.keyframe_insert("location", frame=f)
        ob.rotation_euler = Euler([a + (b - a) * s for a, b in zip(a_rot, b_rot)]); ob.keyframe_insert("rotation_euler", frame=f)
        ob.scale = a_sc.lerp(b_sc, s); ob.keyframe_insert("scale", frame=f)
    return ob


def pop_in(ob, t, dur=0.35, final=None):
    """scale up from nothing with a small overshoot at time t"""
    sc = Vector(final) if final else ob.scale.copy()
    ob.scale = (0.001, 0.001, 0.001); ob.keyframe_insert("scale", frame=max(1, fr(t) - 1))
    f0, f1 = fr(t), fr(t + dur)
    for f in range(f0, f1 + 1):
        ob.scale = sc * max(0.001, ease((f - f0) / max(1, f1 - f0), "back")); ob.keyframe_insert("scale", frame=f)
    return ob


def show_at(ob, t_on=None, t_off=None):
    """hard on/off: hidden before t_on and after t_off"""
    for o in [ob] + list(ob.children_recursive):
        o.hide_render = t_on is not None; o.keyframe_insert("hide_render", frame=1)     # the state before anything happens
        if t_on is not None:
            o.hide_render = False; o.keyframe_insert("hide_render", frame=fr(t_on))
        if t_off is not None:
            o.hide_render = True; o.keyframe_insert("hide_render", frame=fr(t_off))
        _constant(o)


def wobble(ob, t0, t1, axis=2, amp=0.05, hz=2.0, what="location"):
    """a sine shake/bounce on one axis between t0 and t1 (bridges, boats, nervous objects)"""
    f0, f1 = fr(t0), fr(t1)
    base = getattr(ob, what).copy()
    for f in range(f0, f1 + 1):
        t = (f - f0) / FPS
        env = min(1.0, (f - f0) / 8, (f1 - f) / 8)
        v = base.copy(); v[axis] = base[axis] + amp * env * math.sin(2 * math.pi * hz * t)
        setattr(ob, what, v); ob.keyframe_insert(what, frame=f)
    setattr(ob, what, base)


def bounce_value(t, t0, t1, amp, hz, grow=0.0, steps=False):
    """the shared shake curve of Char.bounce and prop_bounce (so people and floors move as one)"""
    if not (t0 <= t < t1): return 0.0
    env = min(1.0, (t - t0) / 0.25, (t1 - t) / 0.25)
    g = 1 + grow * (t - t0) / max(1e-3, t1 - t0)
    w = (2 * abs(math.sin(math.pi * hz * t)) - 1) if steps else math.sin(2 * math.pi * hz * (t - t0))
    return amp * env * g * w


def prop_bounce(ob, t0, t1, amp=0.05, hz=2.6, axis=2, grow=0.0, steps=False):
    """shake a prop (a bridge deck, a boat) with the same curve as Char.bounce: give both the same numbers"""
    base = ob.location.copy()
    for f in range(max(1, fr(t0) - 1), fr(t1) + 2):
        v = base.copy(); v[axis] += bounce_value((f - 1) / FPS, t0, t1, amp, hz, grow, steps)
        ob.location = v; ob.keyframe_insert("location", frame=f)
    ob.location = base


# ------------------------------------------------------------------ props (stylized, game-like)

PAL = {"wood": "#8a5a36", "dark_wood": "#5a3820", "stone": "#9a958c", "roof_red": "#a8442f", "roof_slate": "#4c5466",
       "leaf": "#4f8f3a", "leaf2": "#6aa84f", "trunk": "#6b4a2f", "grass": "#5e9a3e", "dirt": "#8a6a48", "water": "#1f5f8f",
       "brass": "#d4a23c", "iron": "#3a3d44", "cream": "#efe4cc", "brick": "#a6533b"}


def tree(at, kind="round", h=4.0, seed=None, leaf=None):
    """round (blob crown), pine (stacked cones) or palm"""
    rr = rnd(seed if seed is not None else int(abs(at[0] * 13 + at[1] * 7)))
    x, y, z = at
    parts = [cyl(h * 0.05, h * 0.55, (x, y, z), M(PAL["trunk"], "wood", scale=0.5), r2=h * 0.035, seg=10, name="trunk")]
    lc = leaf or rr.choice([PAL["leaf"], PAL["leaf2"], "#3f7f3a"])
    if kind == "pine":
        for i in range(3):
            parts.append(cone(h * (0.32 - i * 0.07), h * 0.42, (x, y, z + h * (0.3 + i * 0.2)), M(lc, "paint", var=0.25), seg=12, name="pine"))
    elif kind == "palm":
        for i in range(7):
            a = i / 7 * 6.28
            parts.append(ball(h * 0.22, (x + math.cos(a) * h * 0.18, y + math.sin(a) * h * 0.18, z + h * 0.58), M(lc, "paint", var=0.25), squash=(1.4, 0.5, 0.25), name="frond"))
    else:
        for i in range(5):
            dx, dy, dz = rr.uniform(-.25, .25) * h, rr.uniform(-.25, .25) * h, rr.uniform(0.55, 0.85) * h
            parts.append(ball(h * rr.uniform(0.22, 0.3), (x + dx * 0.6, y + dy * 0.6, z + dz), M(lc, "paint", var=0.25), noise=0.18, seg=14, seed=rr.randint(0, 999), name="leaves"))
    return group(parts, "tree")


def bush(at, r=0.6, seed=None, color=None):
    rr = rnd(seed if seed is not None else int(abs(at[0] * 31 + at[1] * 17)))
    parts = [ball(r * rr.uniform(0.7, 1.0), (at[0] + rr.uniform(-r, r) * 0.6, at[1] + rr.uniform(-r, r) * 0.6, at[2] + r * 0.5),
                  M(color or PAL["leaf"], "paint", var=0.3), noise=0.2, seg=12, seed=rr.randint(0, 999), name="bush") for _ in range(3)]
    return group(parts, "bush")


def rock(at, size=1.0, seed=1, color="#8b8478"):
    return rock_shape(size, at, M(color, "rock", scale=1.2), seed=seed)


def lamp_post(at, h=3.2, lit=True, color="#2b2d33"):
    x, y, z = at
    parts = [cyl(0.06, h, (x, y, z), M(color, "metal"), seg=12, name="post"),
             cyl(0.14, 0.12, (x, y, z), M(color, "metal"), seg=12, name="base"),
             box((0.28, 0.28, 0.36), (x, y, z + h), M(color, "metal"), bevel=0.02, name="lamp_cage"),
             box((0.2, 0.2, 0.28), (x, y, z + h + 0.04), M("#ffd27a", "glow", emit=6.0 if lit else 0.3), bevel=0.01, name="lamp_glass"),
             cone(0.24, 0.16, (x, y, z + h + 0.36), M(color, "metal"), seg=4, name="lamp_cap")]
    if lit:
        parts.append(light("POINT", (x, y, z + h + 0.15), energy=60, color=(1, 0.75, 0.45), radius=0.15, reach=12))
    return group(parts, "lamp")


def fence(a, b, h=0.9, color=PAL["wood"], gap=1.2):
    a, b = Vector(a), Vector(b)
    n = max(2, int((b - a).length / gap) + 1)
    parts = []
    for i in range(n):
        p = a.lerp(b, i / (n - 1))
        parts.append(box((0.08, 0.08, h), p, M(color, "wood", scale=0.4), bevel=0.015, name="fence_post"))
    d = b - a; ang = math.degrees(math.atan2(d.y, d.x))
    for zz in (h * 0.4, h * 0.8):
        m = (a + b) / 2
        parts.append(box((d.length, 0.04, 0.09), (m.x, m.y, a.z + zz), M(color, "wood", scale=0.4), rot=(0, 0, ang), bevel=0.01, name="fence_rail"))
    return group(parts, "fence")


def bench(at, rot=0, color=PAL["wood"]):
    x, y, z = at
    p = [box((1.6, 0.45, 0.06), (0, 0, 0.45), M(color, "planks", scale=0.5), name="seat"),
         box((1.6, 0.06, 0.4), (0, 0.2, 0.55), M(color, "planks", scale=0.5), name="back")]
    for sx in (-0.7, 0.7):
        p.append(box((0.06, 0.45, 0.45), (sx, 0, 0), M(PAL["iron"], "metal"), name="leg"))
    g = group(p, "bench"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def barrel(at, r=0.32, h=0.85, color=PAL["wood"]):
    p = [cyl(r, h, at, M(color, "wood", scale=0.3), seg=20, name="barrel")]
    for zz in (0.12, h - 0.16):
        p.append(cyl(r * 1.03, 0.05, (at[0], at[1], at[2] + zz), M(PAL["iron"], "metal"), seg=20, name="hoop"))
    return group(p, "barrel")


def crate(at, s=0.7, color="#a8784a", rot=0):
    return box((s, s, s), at, M(color, "planks", scale=0.35), bevel=0.03, rot=(0, 0, rot), name="crate")


def cart(at, rot=0, color="#8a5a36"):
    p = [box((1.8, 1.0, 0.12), (0, 0, 0.55), M(color, "planks", scale=0.4), name="cart_bed")]
    for sy in (-0.52, 0.52):
        p.append(box((1.8, 0.06, 0.35), (0, sy, 0.62), M(color, "planks", scale=0.4), name="cart_side"))
        w = cyl(0.42, 0.08, (0.3, sy * 1.12, 0.42), M(PAL["dark_wood"], "wood"), axis="Y", seg=20, name="wheel")
        p.append(w)
    p.append(box((1.4, 0.06, 0.06), (1.5, 0, 0.6), M(color, "wood"), name="handle"))
    g = group(p, "cart"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def flag(at, h=3.0, color="#c0392b", color2=None, wave=True):
    x, y, z = at
    pole = cyl(0.04, h, at, M("#d8d2c4", "metal"), seg=10, name="pole")
    cloth = plane((1.0, 0.65), (x + 0.5, y, z + h - 0.38), M(color, "fabric") if not color2 else M(color, "stripes", color2=color2, scale=0.3), rot=(90, 0, 0), name="flag", subdiv=6)
    if wave:
        wv = cloth.modifiers.new("wave", "WAVE"); wv.height = 0.06; wv.width = 0.5; wv.speed = 0.08; wv.use_normal = False
        wv.use_x = True; wv.use_y = False
    return group([pole, cloth], "flag")


def window(at, w=0.9, h=1.2, rot=0, frame="#efe4cc", lit=False, shutters=None):
    """a window on a wall that faces -Y (rotate with rot degrees around Z)"""
    p = [box((w + 0.16, 0.08, h + 0.16), (0, 0, -0.08), M(frame), bevel=0.02, name="win_frame"),
         box((w, 0.1, h), (0, -0.01, 0), M("#ffd98a", "glow", emit=3.0) if lit else M("#2c3e57", "glass", rough=0.1), bevel=0.0, name="win_glass"),
         box((0.05, 0.12, h), (0, -0.02, 0), M(frame), bevel=0.0, name="win_bar"),
         box((w, 0.12, 0.05), (0, -0.02, h / 2 - 0.025), M(frame), bevel=0.0, name="win_bar2"),
         box((w + 0.3, 0.2, 0.07), (0, -0.06, -0.12), M(frame), bevel=0.02, name="sill")]
    if shutters:
        for s in (-1, 1):
            p.append(box((w * 0.45, 0.05, h + 0.1), (s * (w / 2 + w * 0.26), -0.03, -0.05), M(shutters, "planks", scale=0.25), bevel=0.01, name="shutter"))
    g = group(p, "window"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def door(at, w=1.0, h=2.1, rot=0, color="#6e3b23", frame="#efe4cc"):
    p = [box((w + 0.2, 0.1, h + 0.1), (0, 0.0, 0), M(frame), bevel=0.02, name="door_frame"),
         box((w, 0.12, h), (0, -0.02, 0), M(color, "planks", scale=0.3), bevel=0.02, name="door"),
         ball(0.05, (w * 0.35, -0.1, h * 0.48), M(PAL["brass"], "gold"), name="knob")]
    g = group(p, "door"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def house(at, w=5.0, d=4.0, h=3.2, wall="#e9d8b8", roof=PAL["roof_red"], floors=1, rot=0, lit=False, trim="#efe4cc", door_color="#6e3b23", seed=None, chimney=True):
    """a stylized house whose front faces -Y: walls, gabled roof, windows, a door, a chimney"""
    rr = rnd(seed if seed is not None else int(abs(at[0] * 3 + at[1] * 5)))
    H = h * floors
    p = [box((w, d, H), (0, 0, 0), M(wall, "paint", var=0.1), bevel=0.04, name="walls"),
         box((w + 0.12, d + 0.12, 0.25), (0, 0, 0), M("#8d8478", "stone", scale=0.6), bevel=0.02, name="plinth")]
    rp = [(-w / 2 - 0.35, H - 0.1), (w / 2 + 0.35, H - 0.1), (0, H + w * 0.42)]
    p.append(prism(rp, d + 0.5, (0, 0, 0), M(roof, "brick", scale=0.5, color2=roof), name="roof"))
    if chimney:
        cx = rr.choice([-1, 1]) * w * 0.28
        p.append(box((0.5, 0.5, w * 0.42), (cx, 0.4, H + w * 0.12), M(PAL["brick"], "brick", scale=0.6), bevel=0.02, name="chimney"))
    ncol = max(1, int(w / 1.6))
    for f in range(floors):
        for i in range(ncol):
            x = -w / 2 + w * (i + 0.5) / ncol
            if f == 0 and i == ncol // 2:
                p.append(door((x, -d / 2 - 0.02, 0.25), rot=0, color=door_color, frame=trim)); continue
            p.append(window((x, -d / 2 - 0.03, f * h + h * 0.55), w=0.8, h=1.0, frame=trim, lit=lit and rr.random() < 0.7,
                            shutters=rr.choice([None, "#3f6e8f", "#5b7f3a", "#8e3b30"])))
    g = group(p, "house"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def house_row(start, n=5, facing=0, spacing=0.3, seed=3, lit=False, floors=(1, 3)):
    """a street front of n houses, side by side along +X from `start`, fronts facing -Y (rotate with facing deg)"""
    rr = rnd(seed)
    walls = ["#e9d8b8", "#d9b38c", "#c98f6b", "#e6c88f", "#bfa38a", "#d7c7a8", "#b9c4c9", "#e3b9a0"]
    roofs = [PAL["roof_red"], PAL["roof_slate"], "#7a4a3a", "#5d6b4f", "#8c3b2e"]
    out, x = [], 0.0
    for i in range(n):
        w = rr.uniform(4.0, 6.0); fl = rr.randint(*floors)
        hs = house((x + w / 2, 0, 0), w=w, d=rr.uniform(4, 5), h=3.0, floors=fl, wall=rr.choice(walls), roof=rr.choice(roofs), lit=lit, seed=rr.randint(0, 999))
        out.append(hs); x += w + spacing
    g = group(out, "street"); g.location = start; g.rotation_euler = (0, 0, math.radians(facing)); return g


def table(at, w=1.6, d=0.9, h=0.78, color=PAL["wood"], rot=0):
    p = [box((w, d, 0.07), (0, 0, h - 0.07), M(color, "planks", scale=0.4), bevel=0.02, name="table_top")]
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box((0.07, 0.07, h - 0.07), (sx * (w / 2 - 0.1), sy * (d / 2 - 0.1), 0), M(color, "wood"), bevel=0.01, name="table_leg"))
    g = group(p, "table"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def chair(at, rot=0, color=PAL["wood"]):
    p = [box((0.5, 0.5, 0.06), (0, 0, 0.45), M(color, "wood"), bevel=0.01, name="seat"),
         box((0.5, 0.06, 0.55), (0, 0.22, 0.5), M(color, "wood"), bevel=0.01, name="back")]
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box((0.05, 0.05, 0.45), (sx * 0.2, sy * 0.2, 0), M(color, "wood"), name="leg"))
    g = group(p, "chair"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def shelf(at, w=1.6, h=2.0, rot=0, color=PAL["dark_wood"], seed=4):
    rr = rnd(seed)
    p = [box((w, 0.4, h), (0, 0.2, 0), M(color, "wood"), bevel=0.02, name="shelf_back")]
    for k in range(4):
        z = 0.15 + k * (h - 0.2) / 4
        p.append(box((w, 0.42, 0.04), (0, 0.0, z), M(color, "wood"), name="shelf_board"))
        x = -w / 2 + 0.08
        while x < w / 2 - 0.1:
            bw = rr.uniform(0.04, 0.09); bh = rr.uniform(0.22, 0.34)
            p.append(box((bw, 0.25, bh), (x + bw / 2, -0.05, z + 0.04), M(rr.choice(["#8e3b30", "#2f5d7c", "#3f6e4f", "#c9a24b", "#5b4a7a"])), bevel=0.005, name="book"))
            x += bw + 0.005
    g = group(p, "shelf"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def candle(at, h=0.25, lit=True):
    p = [cyl(0.035, h, at, M("#f3ead2"), seg=12, name="candle"),
         ball(0.025, (at[0], at[1], at[2] + h + 0.03), M("#ffb347", "glow", emit=12.0), squash=(0.7, 0.7, 1.4), name="flame")]
    if lit:
        p.append(light("POINT", (at[0], at[1], at[2] + h + 0.12), energy=8, color=(1, 0.65, 0.35), radius=0.05, reach=6))
    return group(p, "candle")


def lantern(at, color="#2b2d33"):
    p = [box((0.22, 0.22, 0.3), at, M(color, "metal"), bevel=0.01, name="lantern"),
         box((0.16, 0.16, 0.22), (at[0], at[1], at[2] + 0.04), M("#ffcf6e", "glow", emit=8.0), name="lantern_glow"),
         light("POINT", (at[0], at[1], at[2] + 0.15), energy=25, color=(1, 0.7, 0.4), radius=0.1, reach=8)]
    return group(p, "lantern")


def sign(text, at, w=2.0, h=0.7, rot=0, board="#6b4423", ink="#f4ecd8", posts=True, size=None):
    """a wooden sign with words, facing -Y"""
    p = [box((w, 0.08, h), (0, 0, 0), M(board, "planks", scale=0.4), bevel=0.02, name="sign_board"),
         text3d(text, (0, -0.06, h / 2), size=size or h * 0.42, mat=M(ink), depth=0.01, name="sign_text")]
    if posts:
        for sx in (-w * 0.4, w * 0.4):
            p.append(box((0.08, 0.08, 1.2), (sx, 0.05, -1.2), M(board, "wood"), name="sign_post"))
    g = group(p, "sign"); g.location = at; g.rotation_euler = (0, 0, math.radians(rot)); return g


def clouds(center, n=12, radius=70, height=(14, 26), seed=2, color="#ffffff"):
    """puffy 3D clouds in a ring around a set"""
    rr = rnd(seed); out = []
    for i in range(n):
        a = rr.uniform(0, 6.28); d = rr.uniform(radius * 0.6, radius)
        c = Vector(center) + Vector((math.cos(a) * d, math.sin(a) * d, rr.uniform(*height)))
        s = rr.uniform(2.5, 5.0)
        parts = [ball(s * rr.uniform(0.6, 1.0), c + Vector((rr.uniform(-1.5, 1.5) * s, rr.uniform(-0.4, 0.4) * s, rr.uniform(-0.2, 0.3) * s)),
                      M(color, "paint", var=0.04, rough=1.0, emit=0.6), squash=(1.3, 1.0, 0.7), seg=14, noise=0.1, seed=rr.randint(0, 999), name="cloud") for _ in range(4)]
        out.append(group(parts, "cloud"))
    return out


def mountains(center, n=9, dist=(110, 170), h=(22, 48), color="#a3bde0", seed=5, haze=0.55, snow=True):
    """a ring of distant stylized mountains for the horizon: wide jagged peaks, pale and hazy so they sit far away"""
    rr = rnd(seed); out = []
    m = M(color, "rock", scale=12, var=0.10, emit=haze)
    ms = M("#f4f7fb", "snow", emit=haze * 0.8)
    for i in range(n):
        a = rr.uniform(0, 6.28); d = rr.uniform(*dist)
        p = Vector(center) + Vector((math.cos(a) * d, math.sin(a) * d, -1))
        hh = rr.uniform(*h)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=11, radius1=hh * rr.uniform(1.5, 2.1), radius2=hh * 0.06, depth=hh)
        bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > hh * 0.5], cuts=2)
        for v in bm.verts:
            v.co.z += hh / 2
            k = 1 - v.co.z / hh
            if 0.02 < v.co.z < hh * 0.98:
                v.co.x *= 1 + rr.uniform(-0.18, 0.18) * k; v.co.y *= 1 + rr.uniform(-0.18, 0.18) * k; v.co.z *= 1 + rr.uniform(-0.08, 0.06)
        me = bpy.data.meshes.new("mountain"); bm.to_mesh(me); bm.free()
        ob = _link(bpy.data.objects.new("mountain", me)); ob.location = p; ob.rotation_euler = (0, 0, rr.uniform(0, 6.28))
        me.materials.append(m)
        if snow:
            me.materials.append(ms)
            for poly in me.polygons:
                if poly.center.z > hh * 0.72: poly.material_index = 1
        out.append(ob)
    return out


def scatter(center, size=(30, 30), n=300, kinds=("tuft", "tuft", "flower"), seed=7, avoid=(), colors=None, grass="#4fae3c"):
    """small ground detail: grass tufts, flowers and pebbles spread over an area (cheap: they share meshes).
    avoid = list of (x0, y0, x1, y1) rectangles in world metres to keep clear (paths, roads, water)."""
    rr = rnd(seed); c = Vector(center)
    colors = colors or ["#f5d742", "#ffffff", "#e94f6b", "#9a6bff", "#ff9a3c"]
    meshes = {}

    def tuft_mesh():
        bm = bmesh.new()
        for k in range(5):
            ang = k / 5 * 6.28 + rr.uniform(0, 0.5); lean = rr.uniform(0.04, 0.09); hgt = rr.uniform(0.16, 0.28)
            base = Vector((math.cos(ang) * 0.03, math.sin(ang) * 0.03, 0))
            tip = Vector((math.cos(ang) * lean, math.sin(ang) * lean, hgt))
            side = Vector((-math.sin(ang), math.cos(ang), 0)) * 0.018
            bm.faces.new([bm.verts.new(base - side), bm.verts.new(base + side), bm.verts.new(tip)])
        me = bpy.data.meshes.new("tuft"); bm.to_mesh(me); bm.free(); me.materials.append(M(grass, "paint", var=0.08)); return me

    def flower_mesh(col):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=0.008, radius2=0.008, depth=0.2)
        for v in bm.verts: v.co.z += 0.1
        r = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=0.045)
        for v in r["verts"]: v.co.z = v.co.z * 0.5 + 0.21
        me = bpy.data.meshes.new("flower"); bm.to_mesh(me); bm.free()
        me.materials.append(M("#3f8f30")); me.materials.append(M(col, "paint", emit=0.15))
        for poly in me.polygons:
            if poly.center.z > 0.19: poly.material_index = 1
        return me

    def pebble_mesh():
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.07)
        for v in bm.verts: v.co.z *= 0.5; v.co *= 0.8 + 0.4 * rr.random()
        me = bpy.data.meshes.new("pebble"); bm.to_mesh(me); bm.free(); me.materials.append(M("#9a958c", "rock")); return me

    placed = 0; tries = 0
    while placed < n and tries < n * 6:
        tries += 1
        p = c + Vector((rr.uniform(-0.5, 0.5) * size[0], rr.uniform(-0.5, 0.5) * size[1], 0))
        if any(x0 <= p.x <= x1 and y0 <= p.y <= y1 for (x0, y0, x1, y1) in avoid): continue
        kind = rr.choice(kinds)
        key = kind if kind != "flower" else "flower" + str(rr.randrange(len(colors)))
        if key not in meshes:
            meshes[key] = tuft_mesh() if kind == "tuft" else pebble_mesh() if kind == "pebble" else flower_mesh(colors[int(key[6:])])
        ob = _link(bpy.data.objects.new(kind, meshes[key])); ob.location = p
        ob.rotation_euler = (0, 0, rr.uniform(0, 6.28)); sc_ = rr.uniform(0.8, 1.4); ob.scale = (sc_, sc_, sc_)
        placed += 1
    return placed


def terrain(center, size=(80, 80), color=PAL["grass"], kind="grass", hills=0.6, seed=1, scale=3.0):
    """a ground plane with soft bumps (the floor of an outdoor set)"""
    sx, sy = size
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=60, y_segments=60, size=0.5)
    rr = rnd(seed); ph = [rr.uniform(0, 6.28) for _ in range(4)]
    for v in bm.verts:
        v.co.x *= sx; v.co.y *= sy
        r = math.hypot(v.co.x, v.co.y) / (max(sx, sy) * 0.5)
        h = hills * (math.sin(v.co.x * 0.13 + ph[0]) * math.cos(v.co.y * 0.11 + ph[1]) + 0.5 * math.sin(v.co.x * 0.31 + ph[2]) * math.sin(v.co.y * 0.27 + ph[3]))
        v.co.z = h * min(1.0, max(0.0, (r - 0.15) / 0.35))
    me = bpy.data.meshes.new("terrain"); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new("terrain", me)); ob.location = center
    return _finish(ob, M(color, kind, scale=scale), 0)


def water(center, size=(40, 20), color=PAL["water"], z=0.0):
    sx, sy = size
    ob = plane((sx, sy), (center[0], center[1], center[2] + z), M(color, "water"), name="water", subdiv=0)
    return ob


def road(a, b, w=4.0, color="#8a8378", kind="cobble"):
    a, b = Vector(a), Vector(b); d = b - a
    ob = box((d.length, w, 0.06), ((a + b) / 2), M(color, kind, scale=1.0), bevel=0.02, rot=(0, 0, math.degrees(math.atan2(d.y, d.x))), name="road")
    return ob


def rails(a, b, gauge=1.435, sleeper="#6b4a2f", rail="#5a5d66"):
    a, b = Vector(a), Vector(b); d = b - a; L = d.length; ang = math.degrees(math.atan2(d.y, d.x))
    u = d.normalized(); nrm = Vector((-u.y, u.x, 0))
    p = []
    n = int(L / 0.65)
    for i in range(n):
        c = a + u * (i + 0.5) * L / n
        p.append(box((0.24, gauge + 0.9, 0.14), c, M(sleeper, "wood", scale=0.4), bevel=0.02, rot=(0, 0, ang), name="sleeper"))
    for s in (-1, 1):
        c = (a + b) / 2 + nrm * s * gauge / 2
        p.append(box((L, 0.08, 0.12), c + Vector((0, 0, 0.14)), M(rail, "metal"), bevel=0.01, rot=(0, 0, ang), name="rail"))
    p.append(box((L, gauge + 1.6, 0.1), (a + b) / 2 - Vector((0, 0, 0.02)), M("#8c8378", "cobble", scale=0.35), bevel=0.05, rot=(0, 0, ang), name="ballast"))
    return group(p, "rails")


def chain(a, b, sag=0.3, link=0.12, mat=None):
    """an iron chain hanging between two points (built from torus-like links)"""
    a, b = Vector(a), Vector(b)
    n = max(2, int((b - a).length / link))
    out = []
    mat = mat or M(PAL["iron"], "metal")
    for i in range(n):
        s = (i + 0.5) / n
        p = a.lerp(b, s) - Vector((0, 0, sag * 4 * s * (1 - s)))
        bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=False, segments=10, radius=link * 0.45)
        me = bpy.data.meshes.new("link"); bm.to_mesh(me); bm.free()
        ob = _link(bpy.data.objects.new("link", me)); ob.location = p
        sk = ob.modifiers.new("skin", "SKIN")
        for v in me.skin_vertices[0].data: v.radius = (link * 0.09, link * 0.09)
        d = b - a
        ob.rotation_euler = (math.radians(90) if i % 2 else 0, 0, math.atan2(d.y, d.x))
        ob.data.materials.append(mat)
        out.append(ob)
    return group(out, "chain")


def arrow(at, length=1.5, color="#ffffff", rot=(0, 0, 0), name="arrow"):
    """a fat white arrow (forces, flows) pointing along +X before rotation"""
    L = length; w = L * 0.18
    prof = [(0, -w / 2), (L * 0.62, -w / 2), (L * 0.62, -w), (L, 0), (L * 0.62, w), (L * 0.62, w / 2), (0, w / 2)]
    ob = prism([(x, z) for x, z in prof], w * 0.5, at, M(color, emit=0.6), name=name)
    ob.rotation_euler = [math.radians(a) for a in rot]
    return ob


def crowd_spots(center, n, spread=(4, 3), seed=1, min_gap=0.7):
    """n ground spots around center for crowd characters, never closer than min_gap"""
    rr = rnd(seed); pts = []
    tries = 0
    while len(pts) < n and tries < n * 200:
        tries += 1
        p = Vector(center) + Vector((rr.uniform(-1, 1) * spread[0], rr.uniform(-1, 1) * spread[1], 0))
        if all((p - q).length >= min_gap for q in pts): pts.append(p)
    return pts


def splash(at, t, size=1.0, n=14, seed=None, color="#e8f4ff"):
    """water splash at time t: droplets fly up and fall back, plus a ring that spreads and fades"""
    rr = rnd(seed if seed is not None else int(t * 100))
    at = Vector(at)
    m = M(color, "paint", var=0.05, rough=0.15, emit=0.4)
    for i in range(n):
        a = rr.uniform(0, 6.28); sp = rr.uniform(0.4, 1.0) * size
        d = ball(rr.uniform(0.05, 0.11) * size, at, m, seg=10, name="drop")
        vx, vy, vz = math.cos(a) * sp * 1.2, math.sin(a) * sp * 1.2, rr.uniform(2.2, 3.6) * size
        f0 = fr(t)
        d.scale = (0.001,) * 3; d.keyframe_insert("scale", frame=max(1, f0 - 1))
        for f in range(f0, f0 + 26):
            tt = (f - f0) / FPS
            z = vz * tt - 4.9 * tt * tt
            d.location = at + Vector((vx * tt, vy * tt, max(-0.3, z)))
            d.scale = (1, 1, 1) if z > -0.05 else (0.001,) * 3
            d.keyframe_insert("location", frame=f); d.keyframe_insert("scale", frame=f)
    ring = cyl(0.3 * size, 0.04, at + Vector((0, 0, 0.02)), M("#ffffff", "paint", emit=0.6, alpha=0.8), seg=32, name="ring")
    ring.scale = (0.001,) * 3; ring.keyframe_insert("scale", frame=max(1, fr(t) - 1))
    key_move(ring, t, t + 0.9, scale=(4, 4, 1), frm=None, kind="out")
    ring.scale = (0.001,) * 3; ring.keyframe_insert("scale", frame=fr(t + 0.95))
    return ring


# ------------------------------------------------------------------ fast keyframes

class _Keys:
    """collects per-frame values and writes whole F-curves at once (much faster than keyframe_insert per frame)"""

    def __init__(self):
        self.d = {}

    def _put(self, idb, path, index, f, v, interp):
        k = (idb.as_pointer(), path, index)
        if k not in self.d: self.d[k] = (idb, path, index, {}, interp)
        self.d[k][3][f] = v

    def vec(self, idb, path, f, v, interp=1):
        for i, x in enumerate(v): self._put(idb, path, i, f, float(x), interp)

    def val(self, idb, path, f, v, interp=1):
        self._put(idb, path, -1, f, float(v), interp)

    def const(self, idb, path, f, v):
        self._put(idb, path, -1, f, float(v), 0)

    def flush(self):
        for (idb, path, index, fv, interp) in self.d.values():
            if idb.animation_data is None: idb.animation_data_create()
            if idb.animation_data.action is None:
                idb.animation_data.action = bpy.data.actions.new(idb.name + "_act")
            act = idb.animation_data.action
            idx = max(0, index)
            try:
                fc = act.fcurve_ensure_for_datablock(idb, path, index=idx)
            except AttributeError:
                fc = act.fcurves.find(path, index=idx) or act.fcurves.new(path, index=idx)
            items = sorted(fv.items())
            old = [(int(k.co[0]), k.co[1]) for k in fc.keyframe_points]
            if old:
                merged = dict(old); merged.update(items); items = sorted(merged.items())
                fc.keyframe_points.clear()
            n = len(items)
            fc.keyframe_points.add(n)
            co = [x for f, v in items for x in (f, v)]
            fc.keyframe_points.foreach_set("co", co)
            cuts = self.cuts.get(idb.as_pointer(), set()) if hasattr(self, "cuts") else set()
            fc.keyframe_points.foreach_set("interpolation", [0 if (interp == 0 or f in cuts) else 1 for f, v in items])
            fc.update()
        self.d = {}


KEYS = _Keys()
KEYS.cuts = {}

# ------------------------------------------------------------------ characters (flat 2D cut-outs in 3D)

_CAST = None


def _cast():
    global _CAST
    if _CAST is None:
        _CAST = json.load(open(os.path.join(STORY, "cast", "meta.json"), encoding="utf-8"))
    return _CAST


def _img(path):
    if path not in _IMGS:
        im = bpy.data.images.load(path, check_existing=True); im.alpha_mode = "STRAIGHT"; _IMGS[path] = im
    return _IMGS[path]


def _cutout_mat(path, flat=0.8):
    key = "cut|" + path
    if key in _MATS: return _MATS[key]
    m = bpy.data.materials.new(os.path.basename(path)); _MATS[key] = m
    m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links
    b = N["Principled BSDF"]
    t = N.new("ShaderNodeTexImage"); t.image = _img(path); t.interpolation = "Linear"; t.extension = "CLIP"
    L.new(t.outputs["Color"], b.inputs["Base Color"]); L.new(t.outputs["Alpha"], b.inputs["Alpha"])
    L.new(t.outputs["Color"], b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = flat
    b.inputs["Roughness"].default_value = 1.0; _try(b.inputs["Specular IOR Level"], "default_value", 0.0)
    _try(m, "surface_render_method", "DITHERED"); _try(m, "use_transparent_shadow", True)
    _try(m, "blend_method", "CLIP"); _try(m, "shadow_method", "CLIP")
    m.use_backface_culling = False
    return m


def _cutout(path, wh, pivot, name):
    """a vertical plane (XZ, facing -Y) showing a PNG; wh and pivot in metres, pivot measured from the image's top-left"""
    w, h = wh; px, py = pivot
    bm = bmesh.new()
    vs = [bm.verts.new((-px, 0, py - h)), bm.verts.new((w - px, 0, py - h)), bm.verts.new((w - px, 0, py)), bm.verts.new((-px, 0, py))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    for loop, co in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): loop[uv].uv = co
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = _link(bpy.data.objects.new(name, me))
    ob.data.materials.append(_cutout_mat(path))
    ob.visible_shadow = True
    return ob


class Char:
    """one flat character standing in the 3D set, always turned to the camera.
    at = ground point, face = 1 (looks right on screen) or -1 (left), scale = overall size (1.0 = 1.6 m tall)."""

    def __init__(self, name, at, face=1, scale=1.0, expr="neutral"):
        meta = _cast()
        if name not in meta["chars"]:
            raise KeyError(f"no character '{name}' in story/cast.json (have: {sorted(meta['chars'])[:12]})")
        cm = meta["chars"][name]; self.name = name
        d = os.path.join(STORY, "cast", name)
        k = scale * cm.get("height", 1.0); self.k = k
        self.root = bpy.data.objects.new(f"char_{name}", None); _link(self.root)
        self.root.location = at; self.root.scale = (k, k, k)
        self.face0 = face
        # LOCKED_TRACK drops a negative scale on the root, so the mirror (face=-1) lives on a child empty no constraint touches
        self.flip = bpy.data.objects.new(f"flip_{name}", None); _link(self.flip)
        self.flip.parent = self.root; self.flip.scale = (face, 1, 1)
        con = self.root.constraints.new("LOCKED_TRACK"); con.target = bpy.context.scene.camera
        con.track_axis = "TRACK_NEGATIVE_Y"; con.lock_axis = "LOCK_Z"
        LEG, ARM = meta["leg"], meta["arm"]; BW, BH = meta["body"]; HD = meta["head_d"]
        self.hip = LEG
        self.body_z = LEG - 0.04
        self.shoulder_z = self.body_z + BH - 0.15
        self.head_z = self.body_z + BH - 0.03 + HD * 0.42
        P = lambda part, img: _cutout(os.path.join(d, img), (cm[part]["w"], cm[part]["h"]), cm[part]["pivot"], f"{name}_{img[:-4]}")
        self.leg_l = P("leg_l", "leg_l.png"); self.leg_r = P("leg_r", "leg_r.png")
        self.body = P("body", "body.png")
        self.arm_l = P("arm", "arm.png"); self.arm_r = P("arm", "arm.png")
        self.head = P("head", "head.png")
        self.faces = {}
        for fn in sorted(os.listdir(d)):
            if fn.startswith("face_"):
                _, e, mo = fn[:-4].split("_")
                self.faces[(e, int(mo))] = P("head", fn)
        self.parts = [self.leg_l, self.leg_r, self.body, self.arm_l, self.arm_r, self.head] + list(self.faces.values())
        for o in self.parts: o.parent = self.flip
        for f in self.faces.values():
            f.parent = self.head; f.location = (0, -0.006, 0)
        # base positions (root space; -y is toward the camera)
        self.base = {self.leg_l: Vector((-0.07, 0.006, LEG)), self.leg_r: Vector((0.07, 0.004, LEG)),
                     self.body: Vector((0, 0.0, self.body_z)),
                     self.arm_l: Vector((-(BW / 2 - 0.035), -0.004, self.shoulder_z)), self.arm_r: Vector((BW / 2 - 0.035, -0.006, self.shoulder_z)),
                     self.head: Vector((0, -0.010, self.head_z))}
        self.moves = []        # (t0, t1, a, b, walk, kind)
        self.facing = [(0.0, face)]
        self.exprs = [(0.0, expr)]
        self.talks = []        # (t0, t1)
        self.gestures = []     # (t0, t1, kind)
        self.tilts = []        # (t0, t1, deg)
        self.vis = []          # (t, visible)
        self.gags = []
        self.marches = []
        self.bounces = []
        self.phase = (shash(name) % 628) / 100.0
        self.hz = 1.3
        self.pos0 = Vector(at)
        self.seed = shash(name) & 0xff
        _CHARS.append(self)

    # --- verbs (all times in seconds) ---
    def walk(self, t0, t1, to, face=None, phase=None, hz=1.3):
        """walk to a ground point between t0 and t1 (legs and arms swing). A walk covers about 1.2 m a second.
        phase: give marching soldiers the same phase (0) so they step together; leave None for a natural random step."""
        if face is not None: self.facing.append((t0, face))
        self.moves.append((t0, t1, None, Vector(to), True, "linear", hz, phase)); return self

    def march(self, t0, t1, phase=0.0, hz=1.3):
        """step on the spot (legs swing, no travel): marching in place, stomping, waiting impatiently"""
        self.marches.append((t0, t1, phase, hz)); return self

    def bounce(self, t0, t1, amp=0.08, hz=2.6, axis=2, grow=0.0, steps=False):
        """an extra shake added to the position (axis 2 = up/down, 0 = sideways): standing on a bouncing bridge, a boat, a shaking floor.
        grow > 0 makes it get bigger over time (amp * (1 + grow * s)). steps=True dips on every footfall of an in-step walk
        (walk/march phase 0): use the same numbers in prop_bounce() on the floor so feet and floor move together."""
        self.bounces.append((t0, t1, amp, hz, axis, grow, steps)); return self

    def move(self, t0, t1, to, kind="inout"):
        """slide to a point without walking (carried, falling, floating, sitting down)"""
        self.moves.append((t0, t1, None, Vector(to), False, kind, None, None)); return self

    def turn(self, t, face):
        self.facing.append((t, face)); return self

    def expr(self, t, name):
        """swap the face at time t: neutral happy grin smug angry shocked worried sad laugh sleep determined"""
        self.exprs.append((t, name)); return self

    def say(self, t0, t1):
        """mouth flaps on the spoken words between t0 and t1 (use T.line(i) for a quoted line)"""
        self.talks.append((t0, t1)); return self

    def gesture(self, t0, t1, kind):
        """arm pose between t0 and t1: point, raise, wave, shrug, hips, hold, scratch, fist, facepalm, reach, salute, cover"""
        self.gestures.append((t0, t1, kind)); return self

    def tilt(self, t0, t1, deg):
        """lean the whole body (deg > 0 leans back, < 0 forward) between t0 and t1"""
        self.tilts.append((t0, t1, deg)); return self

    def hide(self, t):
        self.vis.append((t, False)); return self

    def show(self, t):
        self.vis.append((t, True)); return self

    def gag(self, t0, t1, kind):
        """a cartoon effect by the head: steam, sweat, question, exclaim, zzz, stars, sparkle, heart, notes (music), cross (anger mark)"""
        self.gags.append((t0, t1, kind)); return self

    # --- evaluation ---
    def _pos(self, t):
        """position at time t, whether walking, and the step rhythm (hz, phase) of the walk in progress"""
        p = self.pos0.copy(); walking = False; rhythm = (self.hz, self.phase)
        for (t0, t1, a, b, wk, kind, hz, ph) in sorted(self.moves, key=lambda m: m[0]):
            if t < t0: break
            start = p.copy()
            if t >= t1: p = b.copy(); continue
            s = (t - t0) / max(1e-3, t1 - t0)
            p = start.lerp(b, ease(s, "linear" if wk else kind)); walking = wk
            if wk: rhythm = (hz or self.hz, self.phase if ph is None else ph)
            break
        return p, walking, rhythm

    def _at(self, lst, t, default):
        v = default
        for tt, x in sorted(lst, key=lambda e: e[0]):
            if tt <= t + 1e-6: v = x
        return v

    def _arms(self, t, idle):
        """returns (left, right) arm angles in degrees: 0 = hanging down, 90 = straight out to the side, 180 = up"""
        aL, aR = 8 + idle * 4, 8 - idle * 4
        for (t0, t1, kind) in self.gestures:
            if t0 - 0.2 <= t <= t1 + 0.2:
                w = min(1.0, (t - (t0 - 0.2)) / 0.2, ((t1 + 0.2) - t) / 0.2)
                w = ease(w)
                ph = (t - t0)
                gL, gR = {
                    "point": (10, 95), "raise": (155, 155), "wave": (10, 150 + 20 * math.sin(ph * 12)), "shrug": (60, 60),
                    "hips": (150 - 120, 30), "hold": (40, 55), "scratch": (10, 165), "fist": (10, 140 + 12 * math.sin(ph * 14)),
                    "facepalm": (10, 170), "reach": (10, 75), "salute": (10, 150), "cover": (165, 165)}.get(kind, (aL, aR))
                aL, aR = aL + (gL - aL) * w, aR + (gR - aR) * w
        return aL, aR

    def _visible(self, t):
        ev = sorted(self.vis)
        v = not (ev and ev[0][1] is True and ev[0][0] > 0)
        for tt, x in ev:
            if tt <= t + 1e-6: v = x
        return v

    def _active_frames(self):
        """frames where a shot looks at this character's set (characters elsewhere are not baked: faster)"""
        fs = set()
        end = bpy.context.scene.frame_end
        for sh in _SHOTS:
            if min((sh["target"] - self.pos0).length, (sh["target_b"] - self.pos0).length) < 90:
                fs.update(range(max(1, fr(sh["t0"]) - 2), min(end + 2, fr(sh["t1"]) + 3)))
        return sorted(fs)

    def bake(self):
        face_now = "unset"
        K = KEYS
        frames = self._active_frames()
        for f in frames:
            t = (f - 1) / FPS
            p, walking, (whz, wph) = self._pos(t)
            face = self._at(self.facing, t, self.face0)
            k = self.k
            ph = t * whz * 2 * math.pi + wph
            for (m0, m1, mph, mhz) in self.marches:
                if m0 <= t < m1:
                    walking = True; ph = t * mhz * 2 * math.pi + mph
            idle = math.sin(t * 1.7 + self.seed)
            extra = Vector((0, 0, 0))
            for (b0, b1, amp, bhz, axis, grow, steps) in self.bounces:
                extra[axis] += bounce_value(t, b0, b1, amp, bhz, grow, steps)
            bob = 0.035 * abs(math.sin(ph)) if walking else 0.008 * math.sin(t * 2.2 + self.seed)
            loc = p + Vector((0, 0, bob * k)) + extra
            K.vec(self.root, "location", f, loc)
            K.vec(self.root, "scale", f, (k, k, k)); K.vec(self.flip, "scale", f, (face, 1, 1))
            tilt = 0.0
            for (t0, t1, deg) in self.tilts:
                if t0 - 0.2 <= t <= t1 + 0.2:
                    tilt = deg * ease(min(1.0, (t - (t0 - 0.2)) / 0.25, ((t1 + 0.2) - t) / 0.25))
            sway = (3.0 * math.sin(ph) if walking else 1.2 * idle)
            sw = 26 * math.sin(ph) if walking else 0.0
            rot = math.radians(-tilt + sway * 0.4)
            c, sn = math.cos(rot), math.sin(rot)

            def around_hip(v):
                dz = v.z - self.hip
                return Vector((v.x * c + dz * sn, v.y, self.hip + (-v.x * sn + dz * c)))
            K.vec(self.leg_l, "location", f, self.base[self.leg_l]); K.vec(self.leg_l, "rotation_euler", f, (0, math.radians(sw), 0))
            K.vec(self.leg_r, "location", f, self.base[self.leg_r]); K.vec(self.leg_r, "rotation_euler", f, (0, math.radians(-sw), 0))
            K.vec(self.body, "location", f, around_hip(self.base[self.body])); K.vec(self.body, "rotation_euler", f, (0, rot, 0))
            aL, aR = self._arms(t, idle)
            if walking and not any(g0 - 0.2 <= t <= g1 + 0.2 for (g0, g1, _) in self.gestures):
                aL, aR = 12 + 22 * math.sin(ph), 12 - 22 * math.sin(ph)
            K.vec(self.arm_l, "location", f, around_hip(self.base[self.arm_l])); K.vec(self.arm_l, "rotation_euler", f, (0, math.radians(aL) + rot, 0))
            K.vec(self.arm_r, "location", f, around_hip(self.base[self.arm_r])); K.vec(self.arm_r, "rotation_euler", f, (0, -math.radians(aR) + rot, 0))
            hb = self.base[self.head].copy(); hb.z += 0.006 * math.sin(t * 2.2 + self.seed + 1)
            hrot = rot + math.radians(2.5 * math.sin(t * 1.3 + self.seed))
            K.vec(self.head, "location", f, around_hip(hb)); K.vec(self.head, "rotation_euler", f, (0, hrot, 0))
            # face: expression + mouth (sparse visibility keys)
            e = self._at(self.exprs, t, "neutral")
            mo = 0
            for (t0, t1) in self.talks:
                if t0 <= t < t1:
                    for w in T.words_in(t0 - 0.01, t1):
                        if w["s"] <= t < w["e"]:
                            mo = 1 if int((t - w["s"]) * 9) % 2 == 0 else 0
            if (e, mo) not in self.faces: mo = 0
            if (e, 0) not in self.faces: e = "neutral"
            cur = (e, mo) if self._visible(t) else None
            if cur != face_now:
                for key, ob in self.faces.items():
                    K.const(ob, "hide_render", f, key != cur)
                face_now = cur
        if not frames:
            for key, ob in self.faces.items():
                K.const(ob, "hide_render", 1, key != (self._at(self.exprs, 0, "neutral"), 0))
        # hide/show the whole character
        body = [self.leg_l, self.leg_r, self.body, self.arm_l, self.arm_r, self.head]
        ev = sorted(self.vis)
        if ev:
            for o in body: K.const(o, "hide_render", 1, not self._visible(0.0))   # the first key sets the state before it too
            for (t, v) in ev:
                for o in body: K.const(o, "hide_render", fr(t), not v)
        self._bake_gags()

    def _bake_gags(self):
        meta = _cast()
        for i, (t0, t1, kind) in enumerate(self.gags):
            g = meta["gags"].get(kind)
            if not g: print("unknown gag", kind); continue
            path = os.path.join(STORY, "cast", "gags", kind + ".png")
            pos = {"steam": (0.32, -0.03, self.head_z + 0.18), "sweat": (0.3, -0.03, self.head_z + 0.12), "question": (0.0, -0.03, self.head_z + 0.62),
                   "exclaim": (0.05, -0.03, self.head_z + 0.62), "zzz": (0.25, -0.03, self.head_z + 0.35), "stars": (0.0, -0.03, self.head_z + 0.4),
                   "sparkle": (0.35, -0.03, self.head_z + 0.3), "heart": (0.3, -0.03, self.head_z + 0.45),
                   "notes": (0.38, -0.03, self.head_z + 0.3), "cross": (0.3, -0.03, self.head_z + 0.4)}[kind]
            obs = []
            sides = (1, -1) if kind == "steam" else (1,)
            for s in sides:
                ob = _cutout(path, (g["w"], g["h"]), (g["w"] / 2 if kind != "steam" else 0.05, g["h"] / 2), f"{self.name}_gag_{kind}_{i}")
                ob.parent = self.flip; ob.location = (pos[0] * s, pos[1] - 0.01, pos[2]); ob.scale = (s, 1, 1)
                obs.append(ob)
            for ob in obs:
                KEYS.const(ob, "hide_render", 1, True); KEYS.const(ob, "hide_render", fr(t0), False); KEYS.const(ob, "hide_render", fr(t1), True)
                base = ob.location.copy(); bs = ob.scale.copy()
                for f in range(fr(t0), fr(t1) + 1):
                    tt = (f - fr(t0)) / FPS
                    pul = 1 + 0.12 * math.sin(tt * 14) if kind in ("steam", "exclaim", "stars", "cross") else 1.0
                    KEYS.vec(ob, "location", f, base + Vector((0, 0, 0.03 * math.sin(tt * 6))))
                    KEYS.vec(ob, "scale", f, (bs.x * pul, bs.y, bs.z * pul))


def char(name, at, face=1, scale=1.0, expr="neutral"):
    return Char(name, at, face, scale, expr)


# ------------------------------------------------------------------ camera

def orbit_pos(target, yaw, pitch, dist):
    """camera position around a target: yaw 0 = camera south of the target (-Y) looking north, 90 = east; pitch up in degrees"""
    y, p = math.radians(yaw), math.radians(pitch)
    return Vector(target) + dist * Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))


def shot(t0, t1, target, yaw=(0, 0), pitch=(8, 8), dist=(6, 5), lens=(30, 30), target_b=None, look="day", kind="inout",
         fstop=4.0, focus=None, shake=0.0, roll=0.0, whip_out=False):
    """one camera shot from t0 to t1 (seconds). The camera orbits `target` (moving to target_b if given):
    yaw / pitch / dist / lens are (start, end) pairs, so every shot moves. look = the sky preset for this shot.
    fstop: lower = blurrier background (2.0 close-ups, 5.6 wide). shake: metres of handheld wobble.
    whip_out: a fast pan in the last 5 frames, blurred, into the next shot."""
    pair = lambda v: v if isinstance(v, (tuple, list)) and len(v) == 2 and not isinstance(v[0], (tuple, list)) else (v, v)
    _SHOTS.append(dict(t0=t0, t1=t1, target=Vector(target), target_b=Vector(target_b) if target_b is not None else Vector(target),
                       yaw=pair(yaw), pitch=pair(pitch), dist=pair(dist), lens=pair(lens), look=look, kind=kind, fstop=fstop,
                       focus=focus, shake=shake, roll=roll, whip=whip_out))


def _bake_camera():
    cam = bpy.context.scene.camera
    if not _SHOTS: raise RuntimeError("no shots: add shot(...) calls that cover the whole video")
    shots = sorted(_SHOTS, key=lambda s: s["t0"])
    end = bpy.context.scene.frame_end
    t = 0.0
    for s in shots:
        if s["t0"] > t + 0.05: print(f"WARNING: no shot between {t:.2f} and {s['t0']:.2f} s")
        t = max(t, s["t1"])
    if t < (end - 1) / FPS - 0.05: print(f"WARNING: shots stop at {t:.2f} s but the video runs to {(end - 1) / FPS:.2f} s")
    last_look = None
    cut_frames = set()
    for i, s in enumerate(shots):
        f0 = fr(s["t0"]); f1 = min(end + 2, fr(s["t1"]))
        if i + 1 < len(shots): f1 = min(f1, fr(shots[i + 1]["t0"]))
        if s["look"] != last_look:
            _apply_look(s["look"], f0); last_look = s["look"]
        cut_frames.add(f1 - 1)
        for f in range(f0, f1):
            u = (f - f0) / max(1, f1 - f0 - 1)
            e = ease(u, s["kind"])
            tg = s["target"].lerp(s["target_b"], e)
            yaw = lerp(*s["yaw"], e); pitch = lerp(*s["pitch"], e); dist = lerp(*s["dist"], e); lens = lerp(*s["lens"], e)
            if s["whip"] and f >= f1 - 5:
                yaw += (f - (f1 - 5)) ** 2 * 3.0
            pos = orbit_pos(tg, yaw, pitch, dist)
            if s["shake"]:
                tt = f / FPS
                pos += Vector((math.sin(tt * 37.3 + 1), math.sin(tt * 31.1 + 2), math.sin(tt * 43.7 + 3))) * s["shake"]
            q = (tg - pos).to_track_quat("-Z", "Y")
            eul = q.to_euler(); eul.rotate_axis("Z", math.radians(s["roll"]))
            KEYS.vec(cam, "location", f, pos); KEYS.vec(cam, "rotation_euler", f, eul)
            KEYS.val(cam.data, "lens", f, lens)
            fp = Vector(s["focus"]) if s["focus"] is not None else tg
            KEYS.val(cam.data, "dof.focus_distance", f, max(0.2, (fp - pos).length))
            KEYS.val(cam.data, "dof.aperture_fstop", f, s["fstop"])
    KEYS.cuts[cam.as_pointer()] = cut_frames
    KEYS.cuts[cam.data.as_pointer()] = cut_frames
    for idb in (bpy.context.scene.world.node_tree, bpy.data.objects["sun"], bpy.data.objects["sun"].data):
        _constant(idb)


def shot_list():
    return sorted(_SHOTS, key=lambda s: s["t0"])


def finalize():
    """bake every character and the camera. kit/render.py calls this after story/scene.py."""
    import time
    t0 = time.time()
    for c in _CHARS: c.bake()
    _bake_camera()
    KEYS.flush()
    print(f"baked {len(_CHARS)} characters and {len(_SHOTS)} shots in {time.time() - t0:.1f} s")
```

`kit/chars.py`
```python
"""chars.py STORY_DIR : draws the flat 2D cast from STORY_DIR/cast.json into STORY_DIR/cast/<name>/ (PNG parts + meta.json).

Every character is a set of transparent PNG parts that studio.py stands up in the 3D set as camera-facing cut-outs:
  head.png (head + hair + hat), face_<expression>_<0|1>.png (1 = mouth open), body.png, arm.png, leg_l.png / leg_r.png
Plus gags/ (steam, sweat, question, exclaim, zzz, stars, sparkle, heart) shared by everyone.

cast.json:
{
  "chars": {
    "sergeant": {"outfit": "#b8322a", "trim": "#f2c14e", "hat": "shako", "hair": "short", "hair_color": "#4a2f1b",
                 "extras": ["cross_straps", "buttons", "belt"], "facial": "mustache", "height": 1.0},
    "mayor":    {"outfit": "#2d3e66", "hat": "top_hat", "extras": ["vest", "bowtie"], "facial": "beard"}
  },
  "crowd": {"count": 8, "seed": 3, "hats": ["flat_cap", "bowler", "none"], "outfits": ["#7a4b2a", "#3f6e4f", "#8c6f3c"]},
  "groups": {"rifleman": {"count": 12, "seed": 2, "base": {"outfit": "#2f4a2f", "hat": "shako", "extras": ["cross_straps", "belt"]},
                          "vary": {"hair_color": ["#3b2a1e", "#6b4423", "#a8743c"], "facial": ["none", "mustache", "stubble"]}}}
}
groups: a uniformed team (soldiers, workers, a choir) named rifleman_01, rifleman_02, ... Each copies "base" and picks a
random value from every list in "vary".
Options:
  hat:    none flat_cap bowler top_hat shako crown hard_hat police_cap chef beret helmet tricorn straw_hat headscarf
  hair:   none short side_part spiky curly bun long ponytail     hair_color: any colour
  facial: none mustache beard stubble       glasses: true/false
  extras: buttons belt cross_straps vest tie bowtie apron lab_coat sash collar badge epaulettes dress stripes
  height: body scale (1.0 = adult, 0.75 = child)
Expressions drawn for everyone: neutral happy grin smug angry shocked worried sad laugh sleep determined
The style is the 2.5D stick-figure look: big white round head with a thin black outline, small black face,
a bean-shaped body in one strong colour, thin black limbs. All designs here are original."""
import json, math, os, random, sys, zlib
from PIL import Image, ImageDraw, ImageFilter

PPM = 1000            # pixels per metre in the parts
SS = 2                # supersampling factor
INK = (22, 20, 24, 255)
WHITE = (250, 249, 245, 255)
EXPR = ["neutral", "happy", "grin", "smug", "angry", "shocked", "worried", "sad", "laugh", "sleep", "determined", "whistle", "dizzy"]

# body proportions in metres (height 1.0)
HEAD_D = 0.60
BODY_W, BODY_H = 0.44, 0.60
LEG_L = 0.56
ARM_L = 0.44
LIMB_W = 0.030
OUT_W = 0.0075        # outline width


def hexc(h, a=255):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (a,)


def shade(c, k):
    """k < 1 darker, k > 1 lighter"""
    if k < 1:
        return tuple(int(v * k) for v in c[:3]) + (c[3],)
    return tuple(int(v + (255 - v) * (k - 1)) for v in c[:3]) + (c[3],)


class Canvas:
    """a supersampled RGBA canvas in metres; origin at (ox, oy) metres from the top-left, y up"""

    def __init__(self, w, h, ox, oy):
        self.w, self.h, self.ox, self.oy = w, h, ox, oy
        self.im = Image.new("RGBA", (int(w * PPM * SS), int(h * PPM * SS)), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def p(self, x, y):
        return ((self.ox + x) * PPM * SS, (self.oy - y) * PPM * SS)

    def s(self, v):
        return v * PPM * SS

    def ellipse(self, cx, cy, rx, ry, fill=None, outline=None, width=0.0):
        a = self.p(cx - rx, cy + ry); b = self.p(cx + rx, cy - ry)
        self.d.ellipse([a, b], fill=fill, outline=outline, width=max(0, int(self.s(width))))

    def poly(self, pts, fill=None, outline=None, width=0.0):
        P = [self.p(x, y) for x, y in pts]
        self.d.polygon(P, fill=fill)
        if outline and width > 0:
            self.d.line(P + [P[0]], fill=outline, width=int(self.s(width)), joint="curve")

    def line(self, pts, fill=INK, width=LIMB_W, round_cap=True):
        P = [self.p(x, y) for x, y in pts]
        wpx = int(self.s(width))
        self.d.line(P, fill=fill, width=wpx, joint="curve")
        if round_cap:
            r = wpx / 2
            for x, y in (P[0], P[-1]):
                self.d.ellipse([x - r, y - r, x + r, y + r], fill=fill)

    def arc(self, cx, cy, rx, ry, a0, a1, width, fill=INK):
        """a0, a1 in degrees, 0 = right, counter-clockwise (y up)"""
        n = 24
        pts = [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
        self.line(pts, fill=fill, width=width)

    def rrect(self, x0, y0, x1, y1, r, fill=None, outline=None, width=0.0):
        a = self.p(x0, y1); b = self.p(x1, y0)
        self.d.rounded_rectangle([a, b], radius=self.s(r), fill=fill, outline=outline, width=max(0, int(self.s(width))))

    def save(self, path):
        im = self.im.resize((int(self.w * PPM), int(self.h * PPM)), Image.LANCZOS)
        im.save(path)
        return im.size


# ------------------------------------------------------------------ head, hair, hats

def draw_hair_back(c, spec, R):
    hc = hexc(spec.get("hair_color", "#3b2a1e"))
    hair = spec.get("hair", "short")
    if hair == "long":
        c.rrect(-R * 1.02, -R * 0.95, R * 1.02, R * 0.4, R * 0.5, fill=hc, outline=INK, width=OUT_W)
    if hair == "ponytail":
        c.ellipse(-R * 1.0, R * 0.05, R * 0.28, R * 0.5, fill=hc, outline=INK, width=OUT_W)
    if hair == "bun":
        c.ellipse(-R * 0.25, R * 1.05, R * 0.3, R * 0.26, fill=hc, outline=INK, width=OUT_W)


def draw_hair_front(c, spec, R, hat):
    hc = hexc(spec.get("hair_color", "#3b2a1e"))
    hair = spec.get("hair", "short")
    if hair in ("none", None) or hat in ("crown_full",):
        return
    if hair in ("short", "side_part", "bun", "ponytail", "long"):
        # a cap of hair over the top and back of the head; the fringe curves down toward the back (-x)
        pts = []
        for i in range(25):
            a = math.radians(205 - 160 * i / 24)
            pts.append((R * 1.02 * math.cos(a), R * 1.02 * math.sin(a)))
        drop = 0.1 if hair == "side_part" else 0.0
        for i in range(13):
            u = i / 12
            x = R * (0.72 - 1.62 * u)
            y = R * (0.70 - drop - 0.42 * u * u) - R * 0.08 * math.sin(math.pi * u)
            pts.append((x, y))
        if hair == "long":
            pts += [(-R * 1.0, -R * 0.25)]
        c.poly(pts, fill=hc, outline=INK, width=OUT_W)
    elif hair == "spiky":
        pts = []
        for i in range(9):
            a = math.radians(195 - 170 * i / 8)
            r = R * (1.22 if i % 2 else 0.98)
            pts.append((r * math.cos(a), r * math.sin(a)))
        pts += [(R * 0.7, R * 0.55), (0, R * 0.62), (-R * 0.8, R * 0.3)]
        c.poly(pts, fill=hc, outline=INK, width=OUT_W)
    elif hair == "curly":
        for i in range(9):
            a = math.radians(200 - 165 * i / 8)
            c.ellipse(R * 0.92 * math.cos(a), R * 0.92 * math.sin(a), R * 0.24, R * 0.24, fill=hc, outline=INK, width=OUT_W)
        c.ellipse(0, R * 0.78, R * 0.6, R * 0.25, fill=hc)


def draw_hat(c, spec, R):
    hat = spec.get("hat", "none")
    col = hexc(spec.get("hat_color", {"flat_cap": "#6b5b4b", "bowler": "#26262b", "top_hat": "#1f1f24", "shako": "#1e2a44",
                                       "crown": "#e8b730", "hard_hat": "#f0b429", "police_cap": "#1f2d4d", "chef": "#ffffff",
                                       "beret": "#b33a3a", "helmet": "#6c7a63", "tricorn": "#2b2420", "straw_hat": "#e3c27a",
                                       "headscarf": "#c25b4a"}.get(hat, "#333333")))
    trim = hexc(spec.get("trim", "#f2c14e"))
    O = dict(outline=INK, width=OUT_W)
    if hat == "flat_cap":
        c.poly([(-R * 0.95, R * 0.45), (-R * 0.8, R * 0.95), (R * 0.2, R * 1.12), (R * 0.95, R * 0.85), (R * 1.35, R * 0.55), (R * 0.9, R * 0.5)], fill=col, **O)
        for k in range(4):
            x = -R * 0.6 + k * R * 0.38
            c.line([(x, R * 0.55), (x + R * 0.12, R * 1.0)], fill=shade(col, 0.75), width=0.012)
    elif hat == "bowler":
        c.ellipse(0, R * 0.62, R * 1.15, R * 0.16, fill=col, **O)
        c.poly([(-R * 0.8, R * 0.66), (-R * 0.75, R * 1.05), (-R * 0.45, R * 1.32), (R * 0.45, R * 1.32), (R * 0.75, R * 1.05), (R * 0.8, R * 0.66)], fill=col, **O)
        c.line([(-R * 0.7, R * 0.78), (R * 0.7, R * 0.78)], fill=shade(col, 1.6), width=0.02)
    elif hat == "top_hat":
        c.ellipse(0, R * 0.66, R * 1.2, R * 0.15, fill=col, **O)
        c.rrect(-R * 0.68, R * 0.66, R * 0.68, R * 1.85, R * 0.06, fill=col, **O)
        c.rrect(-R * 0.68, R * 0.74, R * 0.68, R * 0.98, 0.01, fill=hexc(spec.get("band", "#7a1f1f")))
    elif hat == "shako":
        c.rrect(-R * 0.62, R * 0.6, R * 0.62, R * 1.7, R * 0.08, fill=col, **O)
        c.rrect(-R * 0.62, R * 1.55, R * 0.62, R * 1.7, R * 0.05, fill=trim)
        c.ellipse(R * 0.0, R * 1.12, R * 0.2, R * 0.22, fill=trim, **O)
        c.ellipse(0, R * 1.95, R * 0.17, R * 0.3, fill=hexc(spec.get("plume", "#f4f1ea")), **O)
        c.poly([(-R * 0.1, R * 0.6), (R * 1.05, R * 0.52), (R * 0.95, R * 0.7), (-R * 0.1, R * 0.74)], fill=shade(col, 0.6), **O)
    elif hat == "crown":
        pts = [(-R * 0.75, R * 0.62), (-R * 0.85, R * 1.35), (-R * 0.45, R * 1.0), (0, R * 1.5), (R * 0.45, R * 1.0), (R * 0.85, R * 1.35), (R * 0.75, R * 0.62)]
        c.poly(pts, fill=col, **O)
        for x in (-R * 0.4, 0, R * 0.4):
            c.ellipse(x, R * 0.78, R * 0.09, R * 0.09, fill=hexc("#c0392b"), **O)
    elif hat == "hard_hat":
        c.poly([(-R * 1.1, R * 0.5), (R * 1.15, R * 0.5), (R * 1.15, R * 0.62), (-R * 1.1, R * 0.62)], fill=col, **O)
        c.arc(0, R * 0.6, R * 0.9, R * 0.65, 0, 180, 0.012)
        c.d.pieslice([c.p(-R * 0.9, R * 1.25), c.p(R * 0.9, R * -0.05)], 180, 360, fill=col, outline=INK, width=int(c.s(OUT_W)))
        c.line([(0, R * 0.62), (0, R * 1.22)], fill=shade(col, 0.8), width=0.03)
    elif hat == "police_cap":
        c.rrect(-R * 0.85, R * 0.62, R * 0.85, R * 1.25, R * 0.25, fill=col, **O)
        c.poly([(-R * 0.1, R * 0.62), (R * 1.15, R * 0.5), (R * 1.0, R * 0.7)], fill=hexc("#111111"), **O)
        c.ellipse(0, R * 0.95, R * 0.15, R * 0.15, fill=trim, **O)
    elif hat == "chef":
        c.rrect(-R * 0.6, R * 0.6, R * 0.6, R * 1.1, R * 0.05, fill=col, **O)
        for x, y in ((-R * 0.5, R * 1.3), (0, R * 1.5), (R * 0.5, R * 1.3)):
            c.ellipse(x, y, R * 0.42, R * 0.38, fill=col, **O)
        c.rrect(-R * 0.58, R * 0.62, R * 0.58, R * 1.08, R * 0.04, fill=col)
    elif hat == "beret":
        c.ellipse(-R * 0.1, R * 0.82, R * 1.0, R * 0.35, fill=col, **O)
        c.line([(0, R * 1.15), (R * 0.08, R * 1.3)], width=0.02)
    elif hat == "helmet":
        c.d.pieslice([c.p(-R * 1.05, R * 1.5), c.p(R * 1.05, R * -0.4)], 180, 360, fill=col, outline=INK, width=int(c.s(OUT_W)))
        c.line([(-R * 1.15, R * 0.55), (R * 1.15, R * 0.55)], fill=shade(col, 0.7), width=0.035)
    elif hat == "tricorn":
        c.poly([(-R * 1.25, R * 0.75), (-R * 0.6, R * 0.55), (R * 0.6, R * 0.55), (R * 1.25, R * 0.75), (R * 0.7, R * 1.3), (-R * 0.7, R * 1.3)], fill=col, **O)
        c.line([(-R * 1.15, R * 0.78), (R * 1.15, R * 0.78)], fill=trim, width=0.012)
    elif hat == "straw_hat":
        c.ellipse(0, R * 0.62, R * 1.5, R * 0.2, fill=col, **O)
        c.rrect(-R * 0.65, R * 0.62, R * 0.65, R * 1.15, R * 0.2, fill=col, **O)
        c.rrect(-R * 0.65, R * 0.66, R * 0.65, R * 0.82, 0.01, fill=hexc("#8e3b2f"))
    elif hat == "headscarf":
        pts = []
        for i in range(25):
            a = math.radians(205 - 180 * i / 24)
            pts.append((R * 1.06 * math.cos(a), R * 1.06 * math.sin(a)))
        pts += [(R * 0.6, R * 0.45), (-R * 0.6, R * 0.45)]
        c.poly(pts, fill=col, **O)
        c.ellipse(-R * 0.95, R * 0.1, R * 0.16, R * 0.16, fill=col, **O)


def head_canvas(spec):
    R = HEAD_D / 2
    top = {"top_hat": 2.2, "shako": 2.6, "chef": 2.1, "crown": 1.8}.get(spec.get("hat"), 1.6) * R
    return Canvas(R * 3.4, R * 1.1 + top, R * 1.7, top)


def draw_head(path, spec):
    R = HEAD_D / 2
    c = head_canvas(spec)
    draw_hair_back(c, spec, R)
    c.ellipse(0, 0, R, R, fill=WHITE, outline=INK, width=OUT_W)
    # a soft shade on the side away from the light, to read as a ball in 3D (kept very light: the style is flat)
    sh = Image.new("RGBA", c.im.size, (0, 0, 0, 0)); sd = ImageDraw.Draw(sh)
    a = c.p(-R * 1.05, R * 0.2); b = c.p(-R * 0.15, -R * 1.1)
    sd.ellipse([a, b], fill=(120, 120, 140, 34))
    sh = sh.filter(ImageFilter.GaussianBlur(c.s(R * 0.12)))
    mask = Image.new("L", c.im.size, 0); ImageDraw.Draw(mask).ellipse([c.p(-R + OUT_W, R - OUT_W), c.p(R - OUT_W, -R + OUT_W)], fill=255)
    c.im.paste(Image.alpha_composite(c.im, sh), (0, 0), mask)
    draw_hair_front(c, spec, R, spec.get("hat"))
    draw_hat(c, spec, R)
    size = c.save(path)
    return {"w": c.w, "h": c.h, "pivot": [c.ox, c.oy - 0.0]}   # pivot = head centre, metres from top-left


# ------------------------------------------------------------------ faces

def draw_face(path, spec, expr, mouth_open):
    R = HEAD_D / 2
    c = head_canvas(spec)
    fx = R * 0.16              # the face is turned a little toward +x (the way the character faces)
    ex, ey = R * 0.30, R * 0.12
    eyes = [(fx - ex, ey), (fx + ex, ey)]
    lw = 0.016
    er = R * 0.075

    def dot_eyes(ry=1.25):
        for x, y in eyes:
            c.ellipse(x, y, er, er * ry, fill=INK)

    def ring_eyes(scale=1.0):
        for x, y in eyes:
            c.ellipse(x, y, R * 0.17 * scale, R * 0.17 * scale, fill=WHITE, outline=INK, width=0.011)
            c.ellipse(x + R * 0.03, y, R * 0.055, R * 0.055, fill=INK)

    def brows(kind):
        for i, (x, y) in enumerate(eyes):
            s = -1 if i == 0 else 1
            by = y + R * 0.27
            if kind == "flat":
                c.line([(x - R * 0.12, by), (x + R * 0.12, by)], width=0.02)
            elif kind == "up":
                c.line([(x - R * 0.12, by + R * 0.04), (x + R * 0.12, by + R * 0.08)], width=0.02)
            elif kind == "angry":     # low toward the middle
                c.line([(x - s * R * 0.14, by + R * 0.06), (x + s * R * 0.1, by - R * 0.06)], width=0.026)
            elif kind == "worried":   # high toward the middle
                c.line([(x - s * R * 0.14, by - R * 0.04), (x + s * R * 0.1, by + R * 0.07)], width=0.02)
            elif kind == "raised":
                if i == 1:
                    c.arc(x, by + R * 0.02, R * 0.13, R * 0.08, 20, 160, 0.02)
                else:
                    c.line([(x - R * 0.12, by - R * 0.02), (x + R * 0.12, by - R * 0.02)], width=0.02)

    mx, my = fx, -R * 0.36
    # eyes and brows
    if expr in ("neutral", "determined"):
        dot_eyes(); brows("flat" if expr == "neutral" else "angry")
    elif expr == "happy":
        dot_eyes(); brows("up")
    elif expr == "grin":
        for x, y in eyes: c.arc(x, y - R * 0.04, R * 0.1, R * 0.09, 20, 160, lw)
        brows("up")
    elif expr == "smug":
        for x, y in eyes:
            c.ellipse(x, y - R * 0.02, er * 1.2, er * 0.9, fill=INK)
            c.line([(x - R * 0.12, y + R * 0.04), (x + R * 0.12, y + R * 0.04)], width=0.018)
        brows("raised")
    elif expr == "angry":
        dot_eyes(1.0); brows("angry")
    elif expr == "shocked":
        ring_eyes(); brows("up")
    elif expr == "worried":
        dot_eyes(); brows("worried")
    elif expr == "sad":
        dot_eyes(1.0); brows("worried")
    elif expr == "laugh":
        for i, (x, y) in enumerate(eyes):
            s = 1 if i == 0 else -1
            c.line([(x - s * R * 0.1, y + R * 0.08), (x + s * R * 0.06, y), (x - s * R * 0.1, y - R * 0.08)], width=lw)
        brows("up")
    elif expr == "sleep":
        for x, y in eyes: c.arc(x, y + R * 0.02, R * 0.1, R * 0.07, 200, 340, lw)
    # facial hair and glasses go on every face so they never vanish when the face swaps
    facial = spec.get("facial", "none")
    hc = hexc(spec.get("hair_color", "#3b2a1e"))
    if False:
        pass
    elif facial == "beard":
        # a chin beard that follows the lower edge of the head, with room for the mouth
        pts = []
        for i in range(19):
            a = math.radians(195 + 150 * i / 18)
            pts.append((R * 1.0 * math.cos(a), R * 1.0 * math.sin(a)))
        for i in range(13):
            u = i / 12
            pts.append((R * (0.97 - 1.94 * u), -R * 0.25 - R * 0.28 * math.sin(math.pi * u)))
        c.poly(pts, fill=hc, outline=INK, width=OUT_W)
    elif facial == "stubble":
        rnd = random.Random(zlib.crc32(spec.get("_name", "x").encode()) & 0xffff)
        for _ in range(60):
            a = rnd.uniform(math.radians(200), math.radians(340)); r = rnd.uniform(R * 0.55, R * 0.9)
            c.ellipse(fx * 0.5 + r * math.cos(a), r * math.sin(a), 0.003, 0.003, fill=(90, 90, 100, 255))
    if spec.get("glasses"):
        for x, y in eyes:
            c.ellipse(x, y, R * 0.19, R * 0.19, outline=INK, width=0.01)
        c.line([(eyes[0][0] + R * 0.19, ey), (eyes[1][0] - R * 0.19, ey)], width=0.01)
    # mouth
    mouth_dark = (70, 22, 28, 255)
    tongue = (214, 96, 104, 255)
    if mouth_open and expr != "sleep":
        if expr in ("grin", "laugh", "happy"):
            w = R * (0.34 if expr != "laugh" else 0.42)
            c.d.chord([c.p(mx - w, my + R * 0.14), c.p(mx + w, my - R * 0.3)], 0, 180, fill=mouth_dark, outline=INK, width=int(c.s(0.013)))
            c.ellipse(mx, my - R * 0.17, w * 0.5, R * 0.07, fill=tongue)
        elif expr == "shocked":
            c.ellipse(mx, my - R * 0.04, R * 0.14, R * 0.2, fill=mouth_dark, outline=INK, width=0.013)
        elif expr == "angry":
            c.rrect(mx - R * 0.26, my - R * 0.2, mx + R * 0.26, my + R * 0.04, R * 0.05, fill=mouth_dark, outline=INK, width=0.013)
            c.rrect(mx - R * 0.22, my - R * 0.03, mx + R * 0.22, my + R * 0.02, 0.003, fill=WHITE)
        else:
            c.ellipse(mx, my - R * 0.04, R * 0.16, R * 0.12, fill=mouth_dark, outline=INK, width=0.013)
            c.ellipse(mx, my - R * 0.1, R * 0.08, R * 0.04, fill=tongue)
    else:
        if expr in ("neutral", "determined"):
            c.line([(mx - R * 0.14, my), (mx + R * 0.14, my)], width=lw)
        elif expr == "happy":
            c.arc(mx, my + R * 0.08, R * 0.2, R * 0.14, 200, 340, lw)
        elif expr in ("grin", "laugh"):
            w = R * 0.32
            c.d.chord([c.p(mx - w, my + R * 0.12), c.p(mx + w, my - R * 0.24)], 0, 180, fill=WHITE, outline=INK, width=int(c.s(0.013)))
            c.line([(mx - w * 0.95, my - R * 0.01), (mx + w * 0.95, my - R * 0.01)], width=0.008)
        elif expr == "smug":
            c.line([(mx - R * 0.14, my - R * 0.02), (mx + R * 0.06, my - R * 0.02), (mx + R * 0.18, my + R * 0.06)], width=lw)
        elif expr == "angry":
            c.rrect(mx - R * 0.24, my - R * 0.14, mx + R * 0.24, my + R * 0.04, R * 0.04, fill=WHITE, outline=INK, width=0.012)
            c.line([(mx - R * 0.22, my - R * 0.05), (mx + R * 0.22, my - R * 0.05)], width=0.007)
            for k in (-1, 0, 1):
                c.line([(mx + k * R * 0.09, my - R * 0.13), (mx + k * R * 0.09, my + R * 0.03)], width=0.006)
        elif expr == "shocked":
            c.ellipse(mx, my - R * 0.02, R * 0.09, R * 0.11, fill=mouth_dark, outline=INK, width=0.012)
        elif expr in ("worried",):
            pts = [(mx - R * 0.18 + R * 0.36 * i / 8, my + R * 0.03 * math.sin(i * 1.6)) for i in range(9)]
            c.line(pts, width=lw)
        elif expr == "sad":
            c.arc(mx, my - R * 0.1, R * 0.17, R * 0.1, 20, 160, lw)
        elif expr == "sleep":
            c.ellipse(mx, my, R * 0.05, R * 0.05, fill=INK)
        elif expr == "whistle":
            c.ellipse(mx + R * 0.04, my - R * 0.02, R * 0.07, R * 0.08, fill=(70, 22, 28, 255), outline=INK, width=0.012)
        elif expr == "dizzy":
            pts = [(mx - R * 0.18 + R * 0.36 * i / 8, my + R * 0.04 * math.sin(i * 1.9)) for i in range(9)]
            c.line(pts, width=lw)
    facial = spec.get("facial", "none")
    if facial == "mustache":
        for s in (-1, 1):
            c.d.chord([c.p(mx + s * R * 0.02 - R * 0.17, my + R * 0.2), c.p(mx + s * R * 0.02 + R * 0.17, my + R * 0.02)], 0, 180, fill=hc, outline=INK, width=int(c.s(0.01)))
    c.save(path)


# ------------------------------------------------------------------ body and limbs

def draw_body(path, spec):
    col = hexc(spec.get("outfit", "#3a6ea5"))
    trim = hexc(spec.get("trim", "#f2c14e"))
    ex = set(spec.get("extras", []))
    dress = "dress" in ex
    W, H = BODY_W, BODY_H
    c = Canvas(W + 0.12, H + 0.08, (W + 0.12) / 2, H + 0.04)
    O = dict(outline=INK, width=OUT_W)
    if dress:
        pts = []
        for i in range(13):
            a = math.radians(180 - 180 * i / 12)
            pts.append((W * 0.36 * math.cos(a), H * 0.82 + W * 0.36 * math.sin(a) * 0.5))
        pts += [(W * 0.62, 0.02), (-W * 0.62, 0.02)]
        c.poly(pts, fill=col, **O)
    else:
        c.rrect(-W / 2, 0, W / 2, H, W * 0.42, fill=col, **O)
    if "lab_coat" in ex:
        c.rrect(-W / 2, 0, W / 2, H, W * 0.42, fill=hexc("#f4f4f2"), **O)
        c.poly([(-W * 0.12, H * 0.98), (W * 0.12, H * 0.98), (0, H * 0.5)], fill=col)
        c.line([(-W * 0.12, H * 0.98), (0, H * 0.5), (W * 0.12, H * 0.98)], width=0.008)
        c.line([(0, H * 0.5), (0, H * 0.05)], width=0.008)
    if "vest" in ex:
        vc = hexc(spec.get("vest_color", "#f1ede4"))
        c.poly([(-W * 0.16, H * 0.97), (W * 0.16, H * 0.97), (W * 0.12, H * 0.2), (-W * 0.12, H * 0.2)], fill=vc)
        c.line([(-W * 0.16, H * 0.97), (-W * 0.05, H * 0.45), (-W * 0.12, H * 0.2)], width=0.008)
        c.line([(W * 0.16, H * 0.97), (W * 0.05, H * 0.45), (W * 0.12, H * 0.2)], width=0.008)
    if "apron" in ex:
        c.rrect(-W * 0.34, 0.02, W * 0.34, H * 0.72, W * 0.12, fill=hexc(spec.get("apron_color", "#efe9dc")), **O)
        c.line([(-W * 0.3, H * 0.72), (-W * 0.2, H * 0.98)], width=0.01); c.line([(W * 0.3, H * 0.72), (W * 0.2, H * 0.98)], width=0.01)
    if "stripes" in ex:
        for k in range(4):
            y = H * (0.2 + k * 0.17)
            c.line([(-W * 0.47, y), (W * 0.47, y)], fill=shade(col, 0.72), width=0.03, round_cap=False)
    if "cross_straps" in ex:
        sc = hexc(spec.get("strap_color", "#f4f1ea"))
        c.line([(-W * 0.38, H * 0.9), (W * 0.32, H * 0.15)], fill=sc, width=0.045, round_cap=False)
        c.line([(W * 0.38, H * 0.9), (-W * 0.32, H * 0.15)], fill=sc, width=0.045, round_cap=False)
        c.ellipse(0, H * 0.53, 0.035, 0.035, fill=trim, **O)
    if "sash" in ex:
        c.line([(-W * 0.4, H * 0.88), (W * 0.42, H * 0.18)], fill=trim, width=0.06, round_cap=False)
    if "belt" in ex:
        c.line([(-W * 0.49, H * 0.2), (W * 0.49, H * 0.2)], fill=hexc(spec.get("belt_color", "#2b2420")), width=0.04, round_cap=False)
        c.rrect(-0.03, H * 0.2 - 0.03, 0.03, H * 0.2 + 0.03, 0.005, fill=trim, **O)
    if "buttons" in ex:
        for k in range(4):
            c.ellipse(W * 0.06, H * (0.32 + k * 0.15), 0.014, 0.014, fill=trim, outline=INK, width=0.004)
    if "collar" in ex or "tie" in ex or "bowtie" in ex:
        c.poly([(-W * 0.2, H * 0.99), (0, H * 0.86), (W * 0.2, H * 0.99)], fill=hexc("#f7f5ef"), **O)
    if "tie" in ex:
        tc = hexc(spec.get("tie_color", "#9b2d30"))
        c.poly([(-0.02, H * 0.88), (0.02, H * 0.88), (0.035, H * 0.45), (0, H * 0.38), (-0.035, H * 0.45)], fill=tc, **O)
    if "bowtie" in ex:
        tc = hexc(spec.get("tie_color", "#1d1d22"))
        c.poly([(0, H * 0.88), (-0.07, H * 0.93), (-0.07, H * 0.82)], fill=tc, **O); c.poly([(0, H * 0.88), (0.07, H * 0.93), (0.07, H * 0.82)], fill=tc, **O)
    if "badge" in ex:
        c.poly([(W * 0.2, H * 0.72), (W * 0.26, H * 0.62), (W * 0.2, H * 0.55), (W * 0.14, H * 0.62)], fill=trim, **O)
    if "epaulettes" in ex:
        for s in (-1, 1):
            c.rrect(s * W * 0.5 - 0.05, H * 0.86, s * W * 0.5 + 0.05, H * 0.93, 0.02, fill=trim, **O)
    c.save(path)
    return {"w": c.w, "h": c.h, "pivot": [c.ox, c.oy]}   # pivot = bottom centre of the body


def draw_limb(path, length, shoe=None, hand=True):
    """a vertical black limb, pivot at the top centre; shoe = 'r' or 'l' adds a small shoe pointing that way"""
    pad = 0.08
    c = Canvas(0.2, length + pad * 2, 0.1, pad)
    c.line([(0, 0), (0, -length)], width=LIMB_W)
    if shoe:
        s = 1 if shoe == "r" else -1
        c.ellipse(s * 0.035, -length - 0.005, 0.055, 0.03, fill=INK)
    elif hand:
        c.ellipse(0, -length, 0.03, 0.03, fill=INK)
    c.save(path)
    return {"w": c.w, "h": c.h, "pivot": [c.ox, c.oy]}


# ------------------------------------------------------------------ gags

def gags(folder):
    os.makedirs(folder, exist_ok=True)
    out = {}
    # steam: two puffs, drawn for the right side (mirror for the left)
    c = Canvas(0.5, 0.4, 0.05, 0.35)
    for x, y, r in ((0.05, 0.05, 0.08), (0.16, 0.12, 0.1), (0.3, 0.1, 0.09), (0.38, 0.2, 0.07), (0.22, 0.24, 0.08)):
        c.ellipse(x, y - 0.1, r, r * 0.9, fill=(250, 250, 252, 255), outline=(150, 150, 160, 255), width=0.008)
    out["steam"] = c.save(os.path.join(folder, "steam.png"))
    c = Canvas(0.14, 0.22, 0.07, 0.04)
    c.poly([(0, 0), (0.05, -0.1), (0.045, -0.14), (0, -0.17), (-0.045, -0.14), (-0.05, -0.1)], fill=(120, 200, 255, 255), outline=INK, width=0.008)
    out["sweat"] = c.save(os.path.join(folder, "sweat.png"))
    for name, txt in (("question", "?"), ("exclaim", "!")):
        c = Canvas(0.3, 0.42, 0.15, 0.4)
        if txt == "?":
            c.arc(0, 0.25, 0.08, 0.08, -60, 180, 0.04, fill=(250, 210, 60, 255)); c.line([(0.04, 0.18), (0, 0.12), (0, 0.08)], width=0.04, fill=(250, 210, 60, 255))
            c.ellipse(0, -0.01, 0.025, 0.025, fill=(250, 210, 60, 255))
        else:
            c.line([(0, 0.32), (0, 0.1)], width=0.05, fill=(240, 70, 60, 255)); c.ellipse(0, 0.0, 0.03, 0.03, fill=(240, 70, 60, 255))
        out[name] = c.save(os.path.join(folder, name + ".png"))
    c = Canvas(0.4, 0.45, 0.05, 0.42)
    for x, y, s in ((0.0, 0.0, 0.08), (0.13, 0.13, 0.11), (0.28, 0.28, 0.14)):
        c.line([(x, y + s), (x + s, y + s), (x, y), (x + s, y)], width=0.018, fill=(240, 240, 255, 255), round_cap=True)
    out["zzz"] = c.save(os.path.join(folder, "zzz.png"))
    c = Canvas(0.6, 0.25, 0.3, 0.2)
    for k in range(5):
        a = k / 5 * 2 * math.pi
        x, y = 0.22 * math.cos(a), 0.06 * math.sin(a)
        pts = [(x + 0.04 * math.cos(math.pi / 2 + j * math.pi / 5) * (1 if j % 2 == 0 else 0.45), y + 0.04 * math.sin(math.pi / 2 + j * math.pi / 5) * (1 if j % 2 == 0 else 0.45)) for j in range(10)]
        c.poly(pts, fill=(255, 220, 70, 255), outline=INK, width=0.006)
    out["stars"] = c.save(os.path.join(folder, "stars.png"))
    c = Canvas(0.3, 0.3, 0.15, 0.15)
    for s in (1, 0.45):
        pts = [(0.12 * s * math.cos(j * math.pi / 4) * (1 if j % 2 == 0 else 0.25), 0.12 * s * math.sin(j * math.pi / 4) * (1 if j % 2 == 0 else 0.25)) for j in range(8)]
        c.poly(pts, fill=(255, 250, 220, 255))
    out["sparkle"] = c.save(os.path.join(folder, "sparkle.png"))
    c = Canvas(0.3, 0.28, 0.15, 0.2)
    c.ellipse(-0.05, 0.0, 0.06, 0.06, fill=(235, 60, 80, 255)); c.ellipse(0.05, 0.0, 0.06, 0.06, fill=(235, 60, 80, 255))
    c.poly([(-0.105, -0.02), (0.105, -0.02), (0, -0.14)], fill=(235, 60, 80, 255))
    out["heart"] = c.save(os.path.join(folder, "heart.png"))
    c = Canvas(0.42, 0.42, 0.06, 0.38)
    for (x, y, s2) in ((0.0, 0.05, 1.0), (0.2, 0.18, 0.8)):
        c.ellipse(x, y, 0.045 * s2, 0.035 * s2, fill=INK)
        c.line([(x + 0.04 * s2, y + 0.005), (x + 0.04 * s2, y + 0.16 * s2)], width=0.014)
        c.line([(x + 0.04 * s2, y + 0.16 * s2), (x + 0.1 * s2, y + 0.12 * s2)], width=0.014)
    out["notes"] = c.save(os.path.join(folder, "notes.png"))
    c = Canvas(0.26, 0.26, 0.13, 0.13)
    red = (226, 50, 50, 255)
    for a in (45, 135, 225, 315):
        ra = math.radians(a)
        c.arc(0.075 * math.cos(ra), 0.075 * math.sin(ra), 0.05, 0.05, a + 100, a + 260, 0.022, fill=red)
    out["cross"] = c.save(os.path.join(folder, "cross.png"))
    return {k: {"w": v[0] / PPM, "h": v[1] / PPM} for k, v in out.items()}


# ------------------------------------------------------------------ main

def crowd_specs(cfg):
    rnd = random.Random(cfg.get("seed", 1))
    hats = cfg.get("hats", ["none", "flat_cap", "bowler", "straw_hat", "beret", "headscarf"])
    outfits = cfg.get("outfits", ["#7a4b2a", "#3f6e4f", "#8c6f3c", "#5b4a7a", "#a0522d", "#2f5d7c", "#8e3b46", "#6b7b3a"])
    hairs = ["short", "side_part", "spiky", "curly", "bun", "none", "long", "ponytail"]
    hair_cols = ["#3b2a1e", "#6b4423", "#1f1a17", "#a8743c", "#8a8a8a", "#c9a26b"]
    extras_pool = [["buttons"], ["belt"], ["vest"], ["apron"], ["collar", "tie"], ["stripes"], ["dress"], []]
    out = {}
    for i in range(int(cfg.get("count", 0))):
        out[f"crowd_{i + 1:02d}"] = {"outfit": rnd.choice(outfits), "hat": rnd.choice(hats), "hair": rnd.choice(hairs),
                                 "hair_color": rnd.choice(hair_cols), "extras": rnd.choice(extras_pool),
                                 "facial": rnd.choice(["none", "none", "mustache", "beard", "none"]),
                                 "height": rnd.choice([1.0, 1.0, 0.96, 1.04, 0.92]), "trim": "#d9b45a"}
    return out


def main():
    story = sys.argv[1]
    cfg = json.load(open(os.path.join(story, "cast.json"), encoding="utf-8"))
    chars = dict(cfg.get("chars", {}))
    chars.update(crowd_specs(cfg.get("crowd", {})))
    for gname, g in cfg.get("groups", {}).items():
        rg = random.Random(g.get("seed", 1))
        for i in range(int(g.get("count", 1))):
            sp = dict(g.get("base", {}))
            for k, opts in g.get("vary", {}).items():
                sp[k] = rg.choice(opts)
            chars[f"{gname}_{i + 1:02d}"] = sp
    root = os.path.join(story, "cast")
    os.makedirs(root, exist_ok=True)
    meta = {"ppm": PPM, "head_d": HEAD_D, "body": [BODY_W, BODY_H], "leg": LEG_L, "arm": ARM_L, "chars": {}}
    meta["gags"] = gags(os.path.join(root, "gags"))
    for name, spec in chars.items():
        spec = dict(spec); spec["_name"] = name
        d = os.path.join(root, name); os.makedirs(d, exist_ok=True)
        m = {"height": float(spec.get("height", 1.0)), "spec": {k: v for k, v in spec.items() if not k.startswith("_")}}
        m["head"] = draw_head(os.path.join(d, "head.png"), spec)
        for e in EXPR:
            for mo in (0, 1):
                draw_face(os.path.join(d, f"face_{e}_{mo}.png"), spec, e, mo)
        m["body"] = draw_body(os.path.join(d, "body.png"), spec)
        m["arm"] = draw_limb(os.path.join(d, "arm.png"), ARM_L)
        m["leg_r"] = draw_limb(os.path.join(d, "leg_r.png"), LEG_L, shoe="r")
        m["leg_l"] = draw_limb(os.path.join(d, "leg_l.png"), LEG_L, shoe="r")
        meta["chars"][name] = m
        print("drew", name)
    json.dump(meta, open(os.path.join(root, "meta.json"), "w"), indent=1)
    # a line-up sheet to look at
    tiles = []
    for name in list(chars)[:14]:
        d = os.path.join(root, name)
        H = 2.0
        sheet = Image.new("RGBA", (int(1.0 * PPM / 2), int(H * PPM / 2)), (205, 215, 225, 255))
        k = 0.5
        def put(img, x, y):
            im = Image.open(os.path.join(d, img)); im = im.resize((int(im.width * k), int(im.height * k)))
            sheet.alpha_composite(im, (int(x), int(y)))
        mm = meta["chars"][name]
        cx = sheet.width / 2; ground = sheet.height - 20
        hip = ground - LEG_L * PPM * k
        put("leg_l.png", cx - 0.07 * PPM * k - mm["leg_l"]["pivot"][0] * PPM * k, hip - mm["leg_l"]["pivot"][1] * PPM * k)
        put("leg_r.png", cx + 0.07 * PPM * k - mm["leg_r"]["pivot"][0] * PPM * k, hip - mm["leg_r"]["pivot"][1] * PPM * k)
        by = hip + 0.04 * PPM * k
        put("body.png", cx - mm["body"]["pivot"][0] * PPM * k, by - mm["body"]["pivot"][1] * PPM * k)
        hy = by - (BODY_H - 0.02 + HEAD_D * 0.42) * PPM * k
        put("head.png", cx - mm["head"]["pivot"][0] * PPM * k, hy - mm["head"]["pivot"][1] * PPM * k)
        put("face_grin_0.png", cx - mm["head"]["pivot"][0] * PPM * k, hy - mm["head"]["pivot"][1] * PPM * k)
        tiles.append(sheet)
    if tiles:
        W = sum(t.width for t in tiles)
        out = Image.new("RGBA", (W, tiles[0].height), (255, 255, 255, 255)); x = 0
        for t in tiles:
            out.alpha_composite(t, (x, 0)); x += t.width
        out.convert("RGB").save(os.path.join(root, "lineup.jpg"), quality=90)
        print("line-up:", os.path.join(root, "lineup.jpg"))


if __name__ == "__main__":
    main()
```

`kit/voice.py`
```python
"""voice.py STORY : story/script.json -> story/voice.wav + story/timing.json (start and end of every spoken word).

Narrator: Kokoro-82M, a free open voice model that runs on this computer (no account, no key). Default voice "am_liam+am_puck"
(a 50/50 mix: a lively young male storyteller). Quoted lines can use another Kokoro voice ("voice": "bm_george").
Word times come from faster-whisper, matched back to the script's own words.
The narrator is sped up or slowed down once by itself so the whole video lands at 200 to 225 words a minute.
If Kokoro can't run at all it falls back to the computer's own voice (Windows / macOS / espeak-ng) and says so.

script.json:
{"title": "...", "voice": "am_liam+am_puck", "speed": 1.22, "pause": 0.08,
 "lines": [{"text": "In 1831, seventy-four soldiers marched onto a bridge."},
           {"text": "Left, right, left, right!", "voice": "bm_george", "who": "sergeant"}]}
Voice names: am_liam am_puck am_michael am_fenrir am_eric am_adam bm_george bm_lewis bm_daniel af_heart af_bella af_nicole
bf_emma bf_isabella ... Mix two with "a+b" (50/50) or "a:0.7+b:0.3"."""
import difflib, json, os, platform, re, subprocess, sys, tempfile, wave
import numpy as np

SR = 48000
KIT = os.path.dirname(os.path.abspath(__file__))
ENV = json.load(open(os.path.join(KIT, "env.json"), encoding="utf-8"))
FF = ENV["ffmpeg"]
story = sys.argv[1]
spec = json.load(open(os.path.join(story, "script.json"), encoding="utf-8"))
VOICE = spec.get("voice", "am_liam+am_puck")
SPEED = float(spec.get("speed", 1.22))
PAUSE = float(spec.get("pause", 0.08))
WPM = (200, 225)
os.makedirs(os.path.join(story, "vo"), exist_ok=True)
_k = _w = None


def decode(path):
    return subprocess.run([FF, "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout


def kokoro():
    global _k
    if _k is None:
        from kokoro_onnx import Kokoro
        _k = Kokoro(ENV["kokoro_model"], ENV["kokoro_voices"])
    return _k


def style(name):
    """'am_liam' -> its style; 'a+b' -> 50/50 mix; 'a:0.6+b:0.4' -> weighted mix"""
    parts = [p.strip() for p in name.split("+")]
    if len(parts) == 1 and ":" not in parts[0]:
        return name
    acc, tot = None, 0.0
    for p in parts:
        n, w = (p.split(":") + ["1"])[:2]; w = float(w)
        s = kokoro().get_voice_style(n) * w
        acc = s if acc is None else acc + s; tot += w
    return (acc / tot).astype(np.float32)


def whisper():
    global _w
    if _w is None and ENV.get("whisper"):
        from faster_whisper import WhisperModel
        _w = WhisperModel(ENV["whisper"], device="cpu", compute_type="int8")
    return _w


def norm(w): return re.sub(r"[^a-z0-9]", "", w.lower())
def clean(w): return w.strip(".,!?;:\"()[]“”").rstrip(".")


def estimate(text, raw):
    x = np.abs(np.frombuffer(raw, np.int16).astype(np.float32)); loud = np.where(x > 600)[0]
    a, b = (loud[0] / SR, loud[-1] / SR) if len(loud) else (0, len(x) / SR)
    ws = text.split(); k = [len(w) + 2 for w in ws]; tot = sum(k); out, t = [], a
    for w, n in zip(ws, k):
        d = (b - a) * n / tot; out.append((clean(w), t, d * 0.9)); t += d
    return out


def align(text, raw):
    sw = text.split()
    if whisper() is None:
        return estimate(text, raw)

    def score(heard):
        sm = difflib.SequenceMatcher(a=[norm(w) for w in sw], b=[norm(h[0]) for h in heard], autojunk=False)
        return sum(n for _, _, n in sm.get_matching_blocks())
    try:
        audio = np.frombuffer(raw, np.int16).astype(np.float32)[::3] / 32768
        best = None
        for prompt in (text, None):
            segs, _ = whisper().transcribe(audio, language="en", word_timestamps=True, beam_size=1, initial_prompt=prompt)
            heard = [(w.word, w.start, w.end) for s in segs for w in s.words]
            if best is None or score(heard) > score(best): best = heard
            if score(best) >= len(sw) - 1: break
        heard = best
    except Exception as e:
        print("word timing fell back to an estimate:", e); return estimate(text, raw)
    times = [None] * len(sw)
    sm = difflib.SequenceMatcher(a=[norm(w) for w in sw], b=[norm(h[0]) for h in heard], autojunk=False)
    for a, b, n in sm.get_matching_blocks():
        for j in range(n): times[a + j] = (heard[b + j][1], heard[b + j][2])
    if not any(times): return estimate(text, raw)
    end = len(raw) / 2 / SR
    i = 0
    while i < len(sw):
        if times[i] is None:
            j = i
            while j < len(sw) and times[j] is None: j += 1
            t0 = times[i - 1][1] if i > 0 else max(0.0, (times[j][0] if j < len(sw) else end) - 0.3 * (j - i))
            t1 = times[j][0] if j < len(sw) else min(end, t0 + 0.35 * (j - i))
            k = [len(w) + 2 for w in sw[i:j]]; tot = sum(k); t = t0
            for m, n in zip(range(i, j), k):
                d = (t1 - t0) * n / tot; times[m] = (t, t + d); t += d
            i = j
        else:
            i += 1
    for k in range(len(sw) - 1):
        (s0, e0), (s1, e1) = times[k], times[k + 1]
        if s1 - s0 < 0.04 and e1 > s0 + 0.1:
            cut = s0 + (e1 - s0) * (len(sw[k]) + 1) / (len(sw[k]) + len(sw[k + 1]) + 2)
            times[k] = (s0, cut); times[k + 1] = (cut, e1)
    return [(clean(w), s, max(0.05, e - s)) for w, (s, e) in zip(sw, times)]


def offline(text, path):
    tmp = tempfile.mkdtemp(); txt = os.path.join(tmp, "line.txt"); open(txt, "w", encoding="utf-8").write(text)
    if platform.system() == "Windows":
        ps = ("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = 2; "
              f"$s.SetOutputToWaveFile('{path}'); $s.Speak([IO.File]::ReadAllText('{txt}')); $s.Dispose()")
        subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
    elif platform.system() == "Darwin":
        subprocess.run(["say", "-r", "220", "-f", txt, "-o", path, "--data-format=LEI16@22050"], check=True)
    else:
        subprocess.run(["espeak-ng", "-s", "190", "-f", txt, "-w", path], check=True)


def speak(i, line, engine, speed_k):
    text = line["text"].strip()
    path = os.path.join(story, "vo", f"line{i:02d}")
    if engine == "kokoro":
        import soundfile as sf
        v = line.get("voice", VOICE)
        sp = float(line.get("speed", SPEED)) * (speed_k if "voice" not in line else 1.0)
        a, sr = kokoro().create(text, voice=style(v), speed=sp, lang=line.get("lang", "en-us"))
        sf.write(path + ".wav", a, sr)
    else:
        offline(text, path + ".wav")
    raw = decode(path + ".wav")
    return raw, align(text, raw)


def build(engine, speed_k):
    lead = float(spec.get("lead", 0.0))
    pcm, cursor, out = bytearray(b"\0\0" * int(lead * SR)), lead, []
    for i, line in enumerate(spec["lines"]):
        raw, bounds = speak(i, line, engine, speed_k)
        text = line["text"].strip()
        x = np.abs(np.frombuffer(raw, np.int16).astype(np.float32))
        voiced = np.where(x > 0.012 * 32768)[0]
        v0 = voiced[0] / SR if len(voiced) else 0.0
        v1 = voiced[-1] / SR if len(voiced) else len(raw) / 2 / SR
        a = max(0.0, min(bounds[0][1] - 0.04, v0 - 0.02))
        b = min(len(raw) / 2 / SR, max(bounds[-1][1] + bounds[-1][2] + 0.06, v1 + 0.04))
        raw = raw[int(a * SR) * 2:int(b * SR) * 2]; dur = len(raw) / 2 / SR
        words = [{"w": w, "s": round(cursor + s - a, 3), "e": round(cursor + s - a + d, 3)} for w, s, d in bounds]
        extra = {k: v for k, v in line.items() if k not in ("text", "pause", "speed")}
        out.append({"i": i, "text": text, "start": round(cursor, 3), "end": round(cursor + dur, 3), "words": words, **extra})
        pcm += raw
        gap = float(line.get("pause", PAUSE))
        if i < len(spec["lines"]) - 1:
            pcm += b"\0\0" * int(gap * SR); cursor += dur + gap
        else:
            cursor += dur
    n = sum(len(l["words"]) for l in out)
    return pcm, cursor, out, n


def main():
    engine = "kokoro"
    try:
        kokoro()
    except Exception as e:
        print("Kokoro could not start (", e, "): falling back to the computer's own voice. Fix kit/setup.py and run voice.py again for the real voice.")
        engine = "offline"
    k = 1.0
    for attempt in range(3):
        pcm, end, lines, n = build(engine, k)
        wpm = n / max(1e-3, end) * 60
        print(f"try {attempt + 1}: {end:.2f} s, {n} words, {wpm:.0f} words a minute")
        if engine != "kokoro" or WPM[0] <= wpm <= WPM[1]:
            break
        target = (WPM[0] + WPM[1]) / 2
        k *= target / wpm
    tail = float(spec.get("tail", 0.35))
    with wave.open(os.path.join(story, "voice.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(bytes(pcm) + b"\0\0" * int(tail * SR))
    json.dump({"voice_end": round(end, 3), "video_end": round(end + tail, 3), "engine": engine, "voice": VOICE, "speed_factor": round(k, 3),
               "words_per_minute": round(wpm), "lines": lines}, open(os.path.join(story, "timing.json"), "w", encoding="utf-8"), indent=1)
    print(f"VOICE DONE: {end:.2f} s of speech, video {end + tail:.2f} s, {n} words, {wpm:.0f} wpm, engine {engine}")
    if engine != "kokoro":
        print("WARNING: this is the fallback voice. check.py will flag it.")


main()
```

`kit/render.py`
```python
"""render.py: run story/scene.py inside Blender and render it. Always headless (-b), never a window.

  BLENDER -b --factory-startup --python kit/render.py -- STORY --stills auto          one still per shot (50% size) in STORY/stills/
  BLENDER -b --factory-startup --python kit/render.py -- STORY --stills 3.2,10.5      stills at these seconds (full size)
  BLENDER -b --factory-startup --python kit/render.py -- STORY                         every frame -> STORY/frames/0001.jpg ...
  BLENDER -b --factory-startup --python kit/render.py -- STORY --frames 1-300          only these frames (resume-safe: done frames are skipped)
Add --preview for 50% size and 8 samples (fast drafts). Add --save to also write STORY/scene.blend for inspection."""
import os, sys, time, traceback

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if not argv:
    sys.exit(__doc__)
STORY = os.path.abspath(argv[0])
KIT = os.path.dirname(os.path.abspath(__file__))
opt = lambda k: argv[argv.index(k) + 1] if k in argv else None
os.environ["STUDIO_STORY"] = STORY
if "--preview" in argv or (opt("--stills") == "auto"):
    os.environ["STUDIO_PREVIEW"] = "1"
sys.path.insert(0, KIT)
t_start = time.time()

import bpy
import studio

try:
    studio.setup()
    code = open(os.path.join(STORY, "scene.py"), encoding="utf-8").read()
    g = {"__name__": "__scene__", "__file__": os.path.join(STORY, "scene.py")}
    exec(compile(code, os.path.join(STORY, "scene.py"), "exec"), g)
    studio.finalize()
except Exception:
    traceback.print_exc()
    print("SCENE FAILED: fix story/scene.py (the error is above)")
    sys.stdout.flush()
    os._exit(2)

sc = bpy.context.scene
print(f"scene built in {time.time() - t_start:.1f} s: {len(bpy.data.objects)} objects, frames {sc.frame_start}-{sc.frame_end}")
if "--save" in argv:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(STORY, "scene.blend"))

stills = opt("--stills")
if stills:
    out = os.path.join(STORY, "stills"); os.makedirs(out, exist_ok=True)
    if stills == "auto":
        times = [((s["t0"] + s["t1"]) / 2, f"shot{i:02d}") for i, s in enumerate(studio.shot_list())]
    else:
        times = [(float(x), f"t{float(x):06.2f}") for x in stills.split(",")]
    sc.render.use_overwrite = True
    sc.render.use_motion_blur = False
    for t, label in times:
        f = studio.fr(t)
        sc.frame_set(f)
        sc.render.filepath = os.path.join(out, f"{label}.jpg")
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        print(f"still {label} at {t:.2f} s (frame {f}) in {time.time() - t0:.1f} s")
    print("STILLS DONE:", out)
else:
    frames = opt("--frames")
    if frames:
        a, b = frames.split("-"); sc.frame_start, sc.frame_end = int(a), int(b)
    out = os.path.join(STORY, "frames"); os.makedirs(out, exist_ok=True)
    sc.render.filepath = os.path.join(out, "")
    sc.render.use_file_extension = True
    t0 = time.time()
    bpy.ops.render.render(animation=True)
    n = sc.frame_end - sc.frame_start + 1
    print(f"RENDER DONE: {n} frames in {(time.time() - t0) / 60:.1f} min -> {out}")
sys.stdout.flush()
os._exit(0)
```

`kit/setup.py`
```python
"""setup.py: find or install every free tool the kit needs, then write kit/env.json. Run it with any Python 3.10+:
    python kit/setup.py            (Mac/Linux: python3 kit/setup.py)

It reuses what is already on this computer before it downloads anything:
  python   a Python that already has kokoro-onnx, soundfile, numpy, pillow, faster-whisper and imageio-ffmpeg
           (this one, or a venv under ~/.cache/*/venv); otherwise it makes ~/.cache/stickman-studio/venv and pip-installs them
  blender  Blender 4.2+ (PATH, the usual install folders, ./blender/); otherwise the free portable Blender from blender.org
  ffmpeg   from imageio-ffmpeg (comes with the packages)
  voice    the Kokoro-82M model (kokoro-v1.0.onnx + voices-v1.0.bin, Apache-2.0, ~350 MB) from ~/.cache or its GitHub release
  timing   the faster-whisper base.en model (~150 MB) for word times
  font     a heavy rounded font for captions: Nunito (OFL) from Google Fonts' GitHub, else a bold system font
Nothing here needs an account, a key or a card. If a download fails, run it again; every step falls back to the next option."""
import glob, json, os, platform, re, shutil, subprocess, sys, tarfile, urllib.request, zipfile

KIT = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(KIT)
HOME = os.path.join(os.path.expanduser("~"), ".cache", "stickman-studio")
os.makedirs(HOME, exist_ok=True)
WIN = platform.system() == "Windows"
PKGS = ["kokoro-onnx", "soundfile", "numpy", "pillow", "faster-whisper", "imageio-ffmpeg"]
CHECK = "import kokoro_onnx, soundfile, numpy, PIL, faster_whisper, imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"
KOKORO_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
NUNITO_URL = "https://github.com/google/fonts/raw/main/ofl/nunito/Nunito%5Bwght%5D.ttf"


def say(*a):
    print("[setup]", *a, flush=True)


def py_ok(py):
    try:
        r = subprocess.run([py, "-c", CHECK], capture_output=True, text=True, timeout=180)
        return r.stdout.strip().splitlines()[-1] if r.returncode == 0 and r.stdout.strip() else None
    except Exception:
        return None


def find_python():
    cands = [sys.executable]
    pat = "Scripts/python.exe" if WIN else "bin/python"
    cands += [os.path.join(HOME, "venv", pat)]
    cands += sorted(glob.glob(os.path.join(os.path.expanduser("~"), ".cache", "*", "venv", pat)))
    cands += sorted(glob.glob(os.path.join(ROOT, ".venv", pat)))
    for c in cands:
        if os.path.exists(c):
            ff = py_ok(c)
            if ff:
                return c, ff
    venv = os.path.join(HOME, "venv")
    say("making a Python venv in", venv, "(once)")
    subprocess.run([sys.executable, "-m", "venv", venv], check=True)
    py = os.path.join(venv, pat)
    subprocess.run([py, "-m", "pip", "install", "--upgrade", "pip"], check=False)
    subprocess.run([py, "-m", "pip", "install"] + PKGS, check=True)
    ff = py_ok(py)
    if not ff:
        sys.exit("the packages did not install: run `" + py + " -m pip install " + " ".join(PKGS) + "` and read the error")
    return py, ff


def blender_ok(p):
    try:
        out = subprocess.run([p, "-b", "--factory-startup", "--version"], capture_output=True, text=True, timeout=180).stdout
        m = re.search(r"Blender (\d+)\.(\d+)", out)
        return bool(m) and (int(m.group(1)), int(m.group(2))) >= (4, 2)
    except Exception:
        return False


def find_blender():
    cands = []
    if os.environ.get("BLENDER"): cands.append(os.environ["BLENDER"])
    if shutil.which("blender"): cands.append(shutil.which("blender"))
    local = os.path.join(HOME, "blender")
    pats = [os.path.join(local, "**", "blender.exe"), os.path.join(local, "**", "blender"), os.path.join(ROOT, "blender", "**", "blender*")]
    if WIN:
        pats += [r"C:\Program Files\Blender Foundation\*\blender.exe", os.path.expandvars(r"%LOCALAPPDATA%\Programs\Blender Foundation\*\blender.exe"),
                 r"C:\Program Files (x86)\Steam\steamapps\common\Blender\blender.exe"]
    elif platform.system() == "Darwin":
        pats += ["/Applications/Blender*.app/Contents/MacOS/Blender"]
    else:
        pats += ["/usr/bin/blender", "/snap/bin/blender", os.path.expanduser("~/blender*/blender")]
    for pat in pats:
        cands += sorted(glob.glob(pat, recursive=True), reverse=True)
    for c in cands:
        if os.path.isfile(c) and blender_ok(c):
            return c
    if platform.system() == "Darwin":
        sys.exit("No Blender found. Install Blender from https://www.blender.org/download/ (free), then run this again.")
    base = "https://download.blender.org/release/Blender5.2/"
    arch = "windows-x64.zip" if WIN else "linux-x64.tar.xz"
    listing = urllib.request.urlopen(base, timeout=60).read().decode()
    files = sorted(set(re.findall(r'href="(blender-5\.2\.\d+-' + re.escape(arch) + ')"', listing)), key=lambda s: int(re.search(r"5\.2\.(\d+)", s).group(1)))
    if not files: sys.exit("could not find the portable Blender on download.blender.org: install Blender 4.2+ yourself and run this again")
    os.makedirs(local, exist_ok=True)
    dst = os.path.join(local, files[-1])
    say("downloading Blender (once, ~350 MB):", base + files[-1])
    urllib.request.urlretrieve(base + files[-1], dst + ".part"); os.replace(dst + ".part", dst)
    (zipfile.ZipFile(dst).extractall if dst.endswith(".zip") else tarfile.open(dst).extractall)(local)
    for c in glob.glob(os.path.join(local, "**", "blender.exe" if WIN else "blender"), recursive=True):
        if blender_ok(c): return c
    sys.exit("the portable Blender did not run")


def find_kokoro():
    for name in ("kokoro-v1.0.onnx",):
        hits = glob.glob(os.path.join(os.path.expanduser("~"), ".cache", "*", "models", name)) + glob.glob(os.path.join(os.path.expanduser("~"), ".cache", "*", name))
        for h in hits:
            v = os.path.join(os.path.dirname(h), "voices-v1.0.bin")
            if os.path.getsize(h) > 300e6 and os.path.exists(v):
                return h, v
    d = os.path.join(HOME, "models"); os.makedirs(d, exist_ok=True)
    for n in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
        p = os.path.join(d, n)
        if not os.path.exists(p):
            say("downloading the free Kokoro voice model (once):", n)
            urllib.request.urlretrieve(KOKORO_URL + n, p + ".part"); os.replace(p + ".part", p)
    return os.path.join(d, "kokoro-v1.0.onnx"), os.path.join(d, "voices-v1.0.bin")


def find_whisper(py):
    hits = glob.glob(os.path.join(os.path.expanduser("~"), ".cache", "*", "models", "whisper-base.en", "model.bin"))
    if hits:
        return os.path.dirname(hits[0])
    d = os.path.join(HOME, "models", "whisper-base.en")
    if not os.path.exists(os.path.join(d, "model.bin")):
        say("downloading the word-timing model (once, ~150 MB)")
        r = subprocess.run([py, "-c", f"from faster_whisper import download_model; download_model('base.en', output_dir=r'{d}')"])
        if r.returncode != 0:
            say("timing model download failed: voice.py will estimate word times instead (captions a little less exact)")
            return None
    return d


def find_font():
    home = os.path.expanduser("~")
    for pat in [os.path.join(ROOT, "assets", "fonts", "*.ttf"), os.path.join(home, ".cache", "*", "fonts", "Nunito*.ttf"), os.path.join(home, ".cache", "*", "fonts", "Montserrat*.ttf")]:
        hits = sorted(glob.glob(pat))
        if hits: return hits[0]
    d = os.path.join(HOME, "fonts"); os.makedirs(d, exist_ok=True)
    p = os.path.join(d, "Nunito.ttf")
    try:
        say("downloading the caption font Nunito (OFL, once)")
        urllib.request.urlretrieve(NUNITO_URL, p + ".part"); os.replace(p + ".part", p)
        return p
    except Exception as e:
        say("font download failed (", e, "): using a bold system font")
    for f in [r"C:\Windows\Fonts\ariblk.ttf", r"C:\Windows\Fonts\seguibl.ttf", "/System/Library/Fonts/Supplemental/Arial Black.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/Library/Fonts/Arial Bold.ttf"]:
        if os.path.exists(f): return f
    return ""


def main():
    py, ff = find_python(); say("python:", py)
    bl = find_blender(); say("blender:", bl)
    km, kv = find_kokoro(); say("kokoro:", km)
    wh = find_whisper(py); say("timing model:", wh)
    font = find_font(); say("font:", font)
    env = {"python": py, "blender": bl, "ffmpeg": ff, "kokoro_model": km, "kokoro_voices": kv, "whisper": wh, "font": font}
    json.dump(env, open(os.path.join(KIT, "env.json"), "w"), indent=1)
    say("wrote", os.path.join(KIT, "env.json"))
    print(json.dumps(env, indent=1))


if __name__ == "__main__":
    main()
```

`kit/finish.py`
```python
"""finish.py STORY : story/frames/*.jpg + story/voice.wav (+ story/music.* if you add one) -> story/final.mp4

- Captions: 1 to 3 words at a time (never more than 14 letters), white heavy rounded font with a thick black outline,
  centred about 70% down the frame, on the spoken word, with a small pop as each chunk lands.
- Sound: the narration. If you put your own free music file in the story folder as music.mp3 / music.wav / music.m4a
  (for example from the YouTube Audio Library or Pixabay Music, both free), it is mixed in quietly under the voice
  (about 18 dB lower, faded out at the end). Nothing is generated in code.
- Loudness: -14 LUFS, true peak -1.5 dBFS. Video: H.264, 1080x1920, 30 fps, yuv420p.
Options: --no-captions, --music-db -18, --out final.mp4"""
import glob, json, os, re, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

KIT = os.path.dirname(os.path.abspath(__file__))
ENV = json.load(open(os.path.join(KIT, "env.json"), encoding="utf-8"))
FF = ENV["ffmpeg"]
argv = sys.argv[1:]
story = argv[0]
opt = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d
FPS = 30
W, H = 1080, 1920
CAP_Y = 0.695          # centre of the caption line, fraction of the height
CAP_PX = 84            # font size: capital letters about 3% of the frame height
STROKE = 8


def font(size):
    f = ENV.get("font") or ""
    try:
        ft = ImageFont.truetype(f, size)
        try:
            axes = ft.get_variation_axes()
            ft.set_variation_by_axes([min(a["maximum"], 900) if "eight" in str(a.get("name", "")).lower() or a.get("minimum", 0) >= 100 else a["default"] for a in axes])
        except Exception:
            pass
        return ft
    except Exception:
        for alt in (r"C:\Windows\Fonts\ariblk.ttf", "/System/Library/Fonts/Supplemental/Arial Black.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
            if os.path.exists(alt): return ImageFont.truetype(alt, size)
        return ImageFont.load_default()


def chunks(words, max_chars=14, max_words=3):
    """group words into caption chunks; a chunk ends at punctuation, at max_words, or when it would pass max_chars"""
    out, cur = [], []
    for w in words:
        txt = w["text"]
        if cur and (len(" ".join(x["text"] for x in cur + [w])) > max_chars or len(cur) >= max_words):
            out.append(cur); cur = []
        cur.append(w)
        if re.search(r"[.,!?;:]$", txt):
            out.append(cur); cur = []
    if cur: out.append(cur)
    res = []
    for i, c in enumerate(out):
        s = c[0]["s"]
        e = out[i + 1][0]["s"] if i + 1 < len(out) else c[-1]["e"] + 0.35
        res.append({"text": " ".join(x["text"] for x in c), "s": s, "e": min(e, c[-1]["e"] + 0.6)})
    return res


def caption_words(timing):
    ws = []
    for line in timing["lines"]:
        texts = line["text"].split()
        for k, w in enumerate(line["words"]):
            t = texts[k] if k < len(texts) and len(texts) == len(line["words"]) else w["w"]
            t = t.strip("\"\u201c\u201d")
            ws.append({"text": t, "s": w["s"], "e": w["e"]})
    return ws


_cache = {}


def render_caption(text, scale):
    key = (text, round(scale, 2))
    if key in _cache: return _cache[key]
    ft = font(int(CAP_PX * scale))
    pad = 40
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    bb = tmp.textbbox((0, 0), text, font=ft, stroke_width=int(STROKE * scale))
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    while tw > W * 0.86 and ft.size > 40:
        ft = font(ft.size - 4); bb = tmp.textbbox((0, 0), text, font=ft, stroke_width=int(STROKE * scale)); tw, th = bb[2] - bb[0], bb[3] - bb[1]
    im = Image.new("RGBA", (tw + pad * 2, th + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # a soft drop shadow, then the outlined white word
    d.text((pad - bb[0] + 3, pad - bb[1] + 5), text, font=ft, fill=(0, 0, 0, 110), stroke_width=int(STROKE * scale), stroke_fill=(0, 0, 0, 110))
    d.text((pad - bb[0], pad - bb[1]), text, font=ft, fill=(255, 255, 255, 255), stroke_width=int(STROKE * scale), stroke_fill=(10, 10, 12, 255))
    _cache[key] = im
    return im


def main():
    timing = json.load(open(os.path.join(story, "timing.json"), encoding="utf-8"))
    frames = sorted(glob.glob(os.path.join(story, "frames", "*.jpg")))
    if not frames: sys.exit("no frames in story/frames: render first")
    n = len(frames)
    caps = [] if "--no-captions" in argv else chunks(caption_words(timing))
    json.dump(caps, open(os.path.join(story, "captions.json"), "w", encoding="utf-8"), indent=0)
    out = os.path.join(story, opt("--out", "final.mp4"))
    music = next(iter(sorted(glob.glob(os.path.join(story, "music.*")))), None)
    mdb = float(opt("--music-db", "-18"))
    dur = n / FPS
    cmd = [FF, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-i", os.path.join(story, "voice.wav")]
    # the Kokoro voice peaks near 0 dBTP at about -20 LUFS, so a one-pass loudnorm stops short of -14 at its peak ceiling:
    # a peak limiter, a measuring pass, then a linear second pass that lands on -14
    def chain(v, m, tail):
        lim = "alimiter=limit=0.3:attack=2:release=50:level=disabled"
        if music:
            return (f"[{m}:a]volume={mdb}dB,afade=t=out:st={max(0, dur - 1.5):.2f}:d=1.5,atrim=0:{dur:.3f}[m];"
                    f"[{v}:a][m]amix=inputs=2:duration=first:normalize=0,{lim},{tail}")
        return f"[{v}:a]{lim},{tail}"
    ln = "loudnorm=I=-14:TP=-1.5:LRA=11"
    mcmd = [FF, "-hide_banner", "-nostats", "-i", os.path.join(story, "voice.wav")] + (["-stream_loop", "-1", "-i", music] if music else [])
    mcmd += ["-filter_complex", chain(0, 1, ln + ":print_format=json"), "-t", f"{dur:.3f}", "-f", "null", "-"]
    err = subprocess.run(mcmd, capture_output=True, text=True).stderr
    try:
        js = json.loads(err[err.rindex("{"):err.rindex("}") + 1])
        ln += (f":measured_I={js['input_i']}:measured_TP={js['input_tp']}:measured_LRA={js['input_lra']}"
               f":measured_thresh={js['input_thresh']}:offset={js['target_offset']}:linear=true")
    except Exception as e:
        print("loudness measuring pass failed, one-pass loudnorm:", e)
    if music:
        cmd += ["-stream_loop", "-1", "-i", music]
    af = chain(1, 2, ln + ",aresample=48000[a]")
    cmd += ["-filter_complex", af, "-map", "0:v", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.3f}", "-movflags", "+faststart", out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    ci = 0
    for i, fp in enumerate(frames):
        t = i / FPS
        im = Image.open(fp).convert("RGB")
        if im.size != (W, H): im = im.resize((W, H), Image.LANCZOS)
        while ci < len(caps) and t >= caps[ci]["e"]: ci += 1
        if ci < len(caps) and caps[ci]["s"] <= t < caps[ci]["e"]:
            age = t - caps[ci]["s"]
            scale = 1.0 + 0.14 * max(0.0, 1 - age / 0.1)
            c = render_caption(caps[ci]["text"], scale)
            im.paste(c, (int(W / 2 - c.width / 2), int(H * CAP_Y - c.height / 2)), c)
        p.stdin.write(im.tobytes())
        if i % 300 == 0: print(f"frame {i}/{n}", flush=True)
    p.stdin.close(); p.wait()
    if p.returncode != 0: sys.exit("ffmpeg failed")
    print(f"FINISH DONE: {out} ({dur:.2f} s, {len(caps)} caption chunks{', music: ' + os.path.basename(music) if music else ', voice only'})")


main()
```

`kit/check.py`
```python
"""check.py STORY : checks story/final.mp4 against the format and writes story/check/ (sheet.jpg, hook.jpg, report.md).
Exit code 0 = PASS, 1 = FAIL. Read every FAIL line and fix the cause, then render/finish again.

Checks: 1080x1920, 45 to 75 s, voice = Kokoro (not the fallback), 195 to 230 words a minute, first word by 0.3 s,
voice ends within 0.8 s of the end, -15 to -13 LUFS, true peak <= -1 dBFS, a new framing at least every 3 s (hard cuts
counted from colour change), no frame frozen for over 1 s, no black or flash frames, captions present."""
import json, os, re, subprocess, sys
import numpy as np

KIT = os.path.dirname(os.path.abspath(__file__))
ENV = json.load(open(os.path.join(KIT, "env.json"), encoding="utf-8"))
FF = ENV["ffmpeg"]
story = sys.argv[1]
vid = os.path.join(story, sys.argv[2] if len(sys.argv) > 2 else "final.mp4")
out = os.path.join(story, "check"); os.makedirs(out, exist_ok=True)
fails, notes = [], []


def ff(args, text=True):
    return subprocess.run([FF, "-hide_banner"] + args, capture_output=True, text=text)


e = ff(["-i", vid]).stderr
d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", e)
dur = int(d.group(1)) * 3600 + int(d.group(2)) * 60 + float(d.group(3))
m = re.search(r"Video:.*?(\d{3,5})x(\d{3,5})", e)
w, h = int(m.group(1)), int(m.group(2))
notes.append(f"size {w}x{h}, length {dur:.2f} s")
if (w, h) != (1080, 1920): fails.append(f"size is {w}x{h}, needs 1080x1920")
if not 45 <= dur <= 75: fails.append(f"length {dur:.1f} s: the format runs 45 to 75 s (55 to 66 s is the sweet spot)")

timing = json.load(open(os.path.join(story, "timing.json"), encoding="utf-8"))
words = [x for L in timing["lines"] for x in L["words"]]
wpm = len(words) / max(1e-3, timing["voice_end"]) * 60
notes.append(f"voice: {timing.get('engine')} {timing.get('voice')}, {len(words)} words, {wpm:.0f} wpm, first word {words[0]['s']:.2f} s, voice ends {timing['voice_end']:.2f} s")
if timing.get("engine") != "kokoro": fails.append("the voice is the fallback, not Kokoro: run kit/setup.py again, then kit/voice.py")
if not 195 <= wpm <= 230: fails.append(f"{wpm:.0f} words a minute: the format talks at 200 to 225 (change speed in script.json)")
if words[0]["s"] > 0.3: fails.append(f"the first word starts at {words[0]['s']:.2f} s: start talking on frame 1")
if dur - timing["voice_end"] > 0.8: fails.append(f"{dur - timing['voice_end']:.2f} s of picture after the last word: end on the payoff")

a = ff(["-i", vid, "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr
I = re.findall(r"I:\s+(-?[\d.]+) LUFS", a); P = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", a)
lufs = float(I[-1]) if I else None; peak = float(P[-1]) if P else None
notes.append(f"loudness {lufs} LUFS, true peak {peak} dBFS")
if lufs is None or not -15.5 <= lufs <= -12.5: fails.append(f"loudness {lufs} LUFS: needs about -14")
if peak is not None and peak > -0.9: fails.append(f"true peak {peak} dBFS: needs -1 or lower")

# picture: colour-histogram cuts, frozen stretches, black and flash frames (caption band ignored)
W, Hh = 72, 128
raw = subprocess.run([FF, "-loglevel", "error", "-i", vid, "-vf", f"fps=15,scale={W}:{Hh}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
f = np.frombuffer(raw, np.uint8).reshape(-1, Hh, W, 3).astype(np.int16)
band = np.ones(Hh, bool); band[int(Hh * 0.6):int(Hh * 0.8)] = False
g = f[:, band]
def hist(x):
    q = (x // 32); idx = q[..., 0] * 64 + q[..., 1] * 8 + q[..., 2]
    hh = np.bincount(idx.ravel(), minlength=512).astype(float); return hh / hh.sum()
H = np.array([hist(x) for x in g])
dh = 0.5 * np.abs(np.diff(H, axis=0)).sum(1)
dm = np.abs(np.diff(g, axis=0)).mean(axis=(1, 2, 3))
cuts = [round((i + 1) / 15, 2) for i in range(len(dh)) if dh[i] > 0.25]
mc = []
for c in cuts:
    if not mc or c - mc[-1] > 0.3: mc.append(c)
gaps = np.diff([0] + mc + [dur])
notes.append(f"hard cuts: {len(mc)} ({len(mc) / dur * 10:.1f} per 10 s), longest shot {max(gaps):.1f} s")
still = dm < 0.25
run, longest = 0, 0
for s in still:
    run = run + 1 if s else 0; longest = max(longest, run)
notes.append(f"longest frozen stretch {longest / 15:.2f} s")
if longest / 15 > 1.0: fails.append(f"a {longest / 15:.1f} s stretch where nothing moves: keep the camera moving in every shot")
lum = f.mean(axis=(1, 2, 3))
black = int((lum < 12).sum())
if black: fails.append(f"{black} black frames (at 15 fps): a shot is missing or a set has no light")
flash = [i for i in range(1, len(dm) - 1) if dm[i - 1] > 40 and dm[i] > 40 and np.abs(g[i + 1] - g[i - 1]).mean() < 12]
if flash: fails.append(f"{len(flash)} single-frame flashes near {[round(x / 15, 2) for x in flash[:5]]} s: a shot boundary is off by a frame")
caps = os.path.join(story, "captions.json")
if not os.path.exists(caps) or not json.load(open(caps, encoding="utf-8")):
    fails.append("no captions: run kit/finish.py without --no-captions")

# sheets to look at
ff(["-y", "-loglevel", "error", "-i", vid, "-vf", f"fps=1,scale=150:-2,tile=10x{int(dur) // 10 + 1}:padding=4:color=white", "-frames:v", "1", os.path.join(out, "sheet.jpg")])
ff(["-y", "-loglevel", "error", "-i", vid, "-t", "3", "-vf", "fps=2,scale=270:-2,tile=6x1:padding=4:color=white", "-frames:v", "1", os.path.join(out, "hook.jpg")])
ff(["-y", "-loglevel", "error", "-ss", f"{max(0, dur - 6):.2f}", "-i", vid, "-vf", "fps=2,scale=200:-2,tile=6x2:padding=4:color=white", "-frames:v", "1", os.path.join(out, "ending.jpg")])
for k, frac in enumerate((0.2, 0.45, 0.7, 0.9)):
    ff(["-y", "-loglevel", "error", "-ss", f"{dur * frac:.2f}", "-i", vid, "-frames:v", "1", "-q:v", "2", os.path.join(out, f"detail_{k + 1}.jpg")])
rep = ["# check: " + os.path.basename(vid), ""] + [f"- {n}" for n in notes] + [""] + ([f"- FAIL: {x}" for x in fails] or ["- PASS"])
open(os.path.join(out, "report.md"), "w", encoding="utf-8").write("\n".join(rep) + "\n")
print("\n".join(rep))
print("look at:", os.path.join(out, "sheet.jpg"), os.path.join(out, "hook.jpg"), os.path.join(out, "ending.jpg"))
sys.exit(1 if fails else 0)
```

`kit/rater/rate_prep.py`
```python
"""rate_prep.py: get a finished Short ready for Claude to rate with RATER_PROMPT.md.

    python kit/rater/rate_prep.py story/final.mp4                 -> story/rate_final/
    python kit/rater/rate_prep.py story/final.mp4 --out my_folder

It writes, into the output folder:
    first_frame.jpg   frame 0 at full size (what the feed shows before anyone taps)
    feed_thumb.jpg    frame 0 at phone-feed size (360 px wide)
    hook.jpg          the first 3 seconds, one frame every 0.5 s
    hook_1s.jpg       the first second at full size, 4 frames (0.0, 0.25, 0.5, 0.75 s)
    detail_N.jpg      4 full-size frames from the middle of the video (judge the sets and people here)
    sheet.jpg         the whole video, one frame every second (tile n = second n, 10 per row)
    ending.jpg        the last 6 seconds, one frame every 0.5 s
    metrics.json / metrics.md   length, size, pace, still stretches, loudness, speech, words
Then ask Claude Code to rate the folder with RATER_PROMPT.md.

Free: numpy + ffmpeg (imageio-ffmpeg) and faster-whisper, all installed by kit/setup.py."""
import json, os, re, shutil, subprocess, sys
import numpy as np


def ffmpeg():
    if os.environ.get("FFMPEG"): return os.environ["FFMPEG"]
    env = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "env.json")
    if os.path.exists(env):
        ff = json.load(open(env, encoding="utf-8")).get("ffmpeg")
        if ff and os.path.exists(ff): return ff
    if shutil.which("ffmpeg"): return shutil.which("ffmpeg")
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found: pip install imageio-ffmpeg")


FF = ffmpeg()


def run(args, text=True):
    return subprocess.run([FF, "-hide_banner"] + args, capture_output=True, text=text)


def info(path):
    e = run(["-i", path]).stderr
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", e)
    v = re.search(r"Video:.*?(\d{3,5})x(\d{3,5})", e)
    fps = re.search(r"([\d.]+) fps", e)
    return {"duration_s": round(int(d.group(1)) * 3600 + int(d.group(2)) * 60 + float(d.group(3)), 2),
            "width": int(v.group(1)), "height": int(v.group(2)), "fps": float(fps.group(1)) if fps else None,
            "has_audio": "Audio:" in e, "size_mb": round(os.path.getsize(path) / 1e6, 2)}


def tiles(path, out, start, every, count, width, cols):
    rows = max(1, -(-count // cols))
    vf = f"fps=1/{every},scale={width}:-2,tile={cols}x{rows}:padding=4:color=white"
    run(["-y", "-loglevel", "error", "-ss", f"{max(0, start):.2f}", "-i", path, "-vf", vf, "-frames:v", "1", out])


def motion(path):
    """mean frame-to-frame change at 10 fps on a small grey copy: cuts, motion, still stretches"""
    w, h = 54, 96
    raw = subprocess.run([FF, "-loglevel", "error", "-i", path, "-vf", f"fps=10,scale={w}:{h},format=gray", "-f", "rawvideo", "-"],
                         capture_output=True).stdout
    f = np.frombuffer(raw, np.uint8).reshape(-1, h, w).astype(np.float32)
    d = np.abs(np.diff(f, axis=0)).mean(axis=(1, 2))           # 0..255
    t = (np.arange(len(d)) + 1) / 10
    cuts = t[d > 14].tolist()
    merged = []
    for c in cuts:                                              # one cut = one event, even if it spans 2 frames
        if not merged or c - merged[-1] > 0.25: merged.append(round(c, 1))
    still = d < 0.35                                            # nothing visibly changes, captions included
    runs, start = [], None
    for i, s in enumerate(np.append(still, False)):
        if s and start is None: start = i
        if not s and start is not None:
            if (i - start) / 10 >= 1.5: runs.append([round(start / 10, 1), round((i - start) / 10, 1)])
            start = None
    dur = len(f) / 10
    per10 = [sum(1 for c in merged if k <= c < k + 10) for k in range(0, int(dur), 10)]
    return {"cuts": len(merged), "cut_times_s": merged, "cuts_per_10s": round(len(merged) / max(dur, 1) * 10, 2),
            "cuts_in_each_10s": per10, "seconds_with_motion_pct": round(100 * float((d > 1.0).mean()), 1),
            "still_stretches_over_1.5s": runs, "longest_still_s": max([r[1] for r in runs], default=0.0)}


def audio(path):
    a = {}
    e = run(["-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr
    i = re.findall(r"I:\s+(-?[\d.]+) LUFS", e)
    p = re.findall(r"Peak:\s+(-?[\d.inf]+) dBFS", e)
    a["loudness_lufs"] = float(i[-1]) if i else None
    a["true_peak_dbfs"] = float(p[-1]) if p and p[-1] not in ("-inf", "inf") else None
    e = run(["-i", path, "-af", "silencedetect=noise=-40dB:d=0.4", "-f", "null", "-"]).stderr
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", e)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", e)]
    a["silent_gaps_over_0.4s"] = len(starts)
    a["first_sound_s"] = round(ends[0], 2) if starts and starts[0] <= 0.05 and ends else 0.0
    return a


def whisper_path():
    """the word-timing model kit/setup.py found (kit/env.json), else faster-whisper's own base.en download"""
    env = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "env.json")
    try:
        p = json.load(open(env, encoding="utf-8")).get("whisper")
        if p and os.path.exists(p): return p
    except Exception:
        pass
    return "base.en"


def transcript(path):
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return {"transcript": "not available (pip install faster-whisper to add it)"}
    raw = subprocess.run([FF, "-loglevel", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    m = WhisperModel(whisper_path(), device="cpu", compute_type="int8")
    segs, _ = m.transcribe(x, language="en", word_timestamps=True, beam_size=1)
    segs = list(segs)
    words = [w for s in segs for w in s.words]
    if not words:
        return {"transcript": "", "words": 0, "speech_note": "no speech found: the episode has no voice"}
    dur = len(x) / 16000
    text = "".join(w.word for w in words).strip()
    first2 = "".join(w.word for w in words if w.start < 2.0).strip()
    tail = "".join(w.word for w in words if w.start > words[-1].end - 6).strip()
    return {"transcript": text, "words": len(words), "words_per_minute": round(len(words) / (words[-1].end - words[0].start) * 60),
            "first_word_s": round(words[0].start, 2), "spoken_in_first_2s": first2, "last_6s_spoken": tail,
            "voice_end_s": round(words[-1].end, 2), "seconds_after_voice": round(dur - words[-1].end, 2),
            "clarity_mean_word_prob": round(float(np.mean([w.probability for w in words])), 3),
            "transcript_timed": [f"[{s.start:5.1f} s] {s.text.strip()}" for s in segs]}


def main():
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    src = os.path.abspath(a[0])
    out = a[a.index("--out") + 1] if "--out" in a else os.path.join(os.path.dirname(src), "rate_" + os.path.splitext(os.path.basename(src))[0])
    prev = os.path.abspath(a[a.index("--prev") + 1]) if "--prev" in a else None
    os.makedirs(out, exist_ok=True)
    m = {"file": os.path.basename(src)}
    m.update(info(src))
    dur = m["duration_s"]
    # a fade in from black that's over within 1 s isn't what the viewer sees: rate the first lit frame instead
    raw = subprocess.run([FF, "-loglevel", "error", "-t", "1.0", "-i", src, "-vf", "fps=30,scale=54:96,format=gray", "-f", "rawvideo", "-"],
                         capture_output=True).stdout
    lum = np.frombuffer(raw, np.uint8).reshape(-1, 96 * 54).astype(np.float32).mean(axis=1)
    peak = float(lum.max()) if len(lum) else 0.0
    faded = peak > 12 and lum[0] < 0.5 * peak                    # it starts dark and brightens within 1 s
    t0 = int(np.argmax(lum >= 0.9 * peak)) / 30 if faded else 0.0
    m["first_lit_frame_s"] = round(t0, 2)
    if t0 > 0: m["note_first_frame"] = f"the video fades in from black for {t0:.2f} s; first_frame.jpg is the first lit frame"
    run(["-y", "-loglevel", "error", "-ss", f"{t0:.3f}", "-i", src, "-frames:v", "1", "-q:v", "2", os.path.join(out, "first_frame.jpg")])
    run(["-y", "-loglevel", "error", "-ss", f"{t0:.3f}", "-i", src, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "3", os.path.join(out, "feed_thumb.jpg")])
    tiles(src, os.path.join(out, "hook.jpg"), 0, 0.5, 6, 270, 6)
    tiles(src, os.path.join(out, "hook_1s.jpg"), 0, 0.25, 4, 540, 4)
    for k, frac in enumerate((0.2, 0.4, 0.6, 0.8)):
        run(["-y", "-loglevel", "error", "-ss", f"{dur * frac:.2f}", "-i", src, "-frames:v", "1", "-q:v", "2", os.path.join(out, f"detail_{k + 1}.jpg")])
    tiles(src, os.path.join(out, "sheet.jpg"), 0, 1, int(dur) + 1, 150, 10)
    tiles(src, os.path.join(out, "ending.jpg"), dur - 6, 0.5, 12, 200, 6)
    if prev:
        pdur = info(prev)["duration_s"]
        tiles(prev, os.path.join(out, "prev_sheet.jpg"), 0, 4, int(pdur // 4) + 1, 160, 8)
        m["previous_part"] = os.path.basename(prev)
    m.update(motion(src))
    if m["has_audio"]:
        m.update(audio(src))
        m.update(transcript(src))
    else:
        m["speech_note"] = "the file has no audio track"
    json.dump(m, open(os.path.join(out, "metrics.json"), "w", encoding="utf-8"), indent=1)
    lines = [f"# metrics: {m['file']}", ""] + [f"- **{k}**: {v}" for k, v in m.items() if k not in ("file", "transcript_timed")]
    if m.get("transcript_timed"):
        lines += ["", "## transcript, timed (faster-whisper; small mishearings are possible)", ""] + m["transcript_timed"]
    open(os.path.join(out, "metrics.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print(f"ready: {out}\nnow ask Claude Code to rate it with RATER_PROMPT.md")


if __name__ == "__main__":
    main()
```

`kit/rater/RATER_PROMPT.md`
```markdown
# STICK-FIGURE STORY SHORT RATER

You rate one vertical stick-figure story Short (Reels / TikTok / YouTube Shorts) and tell the maker plainly whether it is GOOD or WEAK. Be harsh. A video that would look cheap or boring next to the best pages in this format is WEAK, even if nothing is technically broken.

## The format and the bar

The best pages in this format get 7M to 36M views per video. Every video:
- tells one true history story or one "what if" in 54 to 66 s, 198 to 235 words, at 200 to 225 words a minute;
- opens with one strange fact said flat out in the first 3 s (no "did you know", no question), then "You see," and the setup, the people who doubt or mock (one short quoted line), a time-marked middle ("Then...", "Weeks later..."), the payoff with its mechanism, and stops on the punch line (no call to action);
- puts flat 2D cartoon people (big white round heads, small black faces, bean bodies in strong colours, thin black limbs, hats) inside detailed, saturated 3D sets with warm light, soft shadows, depth of field and some bloom;
- keeps the camera moving in every shot, with a new framing every 1.5 to 3 s and no frame frozen over 1 s;
- captions 1 to 3 words at a time (14 letters at most), white heavy rounded font with a thick black outline, centred about 70% down, capitals about 3% of the frame height;
- has one lively male narrator from frame 1 to 0.2 to 0.5 s before the end, mixed at about -14 LUFS.

## Your files

`kit/rater/rate_prep.py` wrote these into this folder. Open every one before you score.
- `metrics.md`: length, cuts, still stretches, loudness, silent gaps, and the timed transcript.
- `first_frame.jpg`, `feed_thumb.jpg`, `hook_1s.jpg` (0, 0.25, 0.5, 0.75 s), `hook.jpg` (the first 3 s).
- `sheet.jpg` (one frame per second; tile n = second n, 10 tiles per row) and `ending.jpg` (the last 6 s).
- `detail_1.jpg` to `detail_4.jpg`: full-size frames from the middle. Judge the sets, people and render faults here.

You can't hear the audio. Judge voice and sound only from `metrics.md`. If a file is missing, say so and score from what you have. You are not told who made this video. Don't guess, and don't let a guess change a score.

## Score 8 rows, 0 to 10 each

**R1. HOOK: the first second** (`first_frame.jpg`, `hook_1s.jpg`, `spoken_in_first_2s`)
- **10:** frame 1 shows people already doing the strange thing in a real set, the camera is already moving, the first words state the strange fact, and the first caption is on screen at 0 s.
- **7:** a clear scene, but the action starts after 0.5 s, or the first line is a weaker setup.
- **4:** a static establishing shot, or the voice starts after 1 s.
- **0 to 2:** black, a title card, a logo, or silence.

**R2. STORY** (the transcript)
- **10:** one true story (or one clear what-if) with stakes, a turn and a payoff that explains why, told in short concrete sentences, ending on the punch line. At least one fact makes you say "huh, I didn't know that".
- **7:** a solid story, but the turn is weak, the facts are well known, or it ends with a tag line after the punch.
- **4:** a list of facts with no turn, or a claim that is wrong.
- **0 to 2:** no story.

Quote the best line.

**R3. SETS: the 3D world** (`detail_*.jpg`, `sheet.jpg`)
- **10:** every set is a full 3D place (ground, buildings or walls, props, sky) with saturated colour, warm light, soft shadows, depth of field and haze; the story's hero object is the most detailed thing on screen.
- **7:** good sets with 1 or 2 bare patches (an empty floor, a plain sky, a prop that looks like a primitive shape).
- **4:** simple primitive shapes on flat colour, harsh or missing shadows, empty backgrounds.
- **0 to 2:** grey or untextured geometry, or no set at all.

Name any **render fault**: holes, flickering stripes, missing textures, objects floating or clipping through each other, people standing inside props, black frames. Each clear fault costs 2 points.

**R4. PEOPLE: the flat cartoon cast** (`detail_*.jpg`, `sheet.jpg`)
- **10:** clean flat cut-out people, always facing the camera, readable at phone size; each main character is recognisable by costume and hat; faces change on the key words (shock, grin, anger); limbs swing when walking; they cast shadows and stand on the ground.
- **7:** readable and consistent, but stiff (few expressions, little body motion) or some float above the ground.
- **4:** hard to read, inconsistent between shots, or no expressions.
- **0 to 2:** no people, or broken cut-outs (missing parts, visible boxes around them).

**R5. MOTION: camera and animation** (`sheet.jpg`, `metrics.md`)
- **10:** the camera moves in every shot (push-ins, orbits, crane-ups, low tracking shots), cuts land on new actions, things happen with weight (falling, breaking, splashing), and nothing pops in without an animation.
- **7:** mostly good, but some shots are static or some objects just appear.
- **4:** mostly static camera, or people teleport.
- **0 to 2:** a slideshow.

**R6. CAPTIONS** (`hook_1s.jpg`, `sheet.jpg`, `detail_*.jpg`)
- **10:** 1 to 3 words at a time, centred about 70% down, white heavy rounded font with a thick outline, capitals 2.5 to 3.5% of the frame height, readable over any background, in sync with the transcript, never over a face.
- **6:** readable, but too big or too small, long lines, the wrong height, or out of sync.
- **3:** hard to read, or covering the action.
- **0:** none.

**R7. VOICE AND SOUND** (`metrics.md`)
- **10:**
  - the voice runs from at most 0.3 s to within 1 s of the end;
  - 195 to 230 words a minute;
  - `clarity_mean_word_prob` is 0.85 or more;
  - loudness is -16 to -12 LUFS, with a true peak of -1 dBFS or lower;
  - no silent gap over 0.6 s while the picture runs.
- **6:** one of those a little off.
- **3:** two or more off, or the speech is unclear (clarity under 0.75).
- **0:** no voice.

**R8. PACING: no dead frames** (`cuts_per_10s`, `longest_still_s`, `sheet.jpg`)
- **10:** every second of `sheet.jpg` shows a change, no still stretch over 1 s, a new framing at least every 3 s. Length 54 to 70 s.
- **7:** one still stretch of 1 to 2.5 s, a shot that drags past 4 s, or a length of 45 to 54 s or 70 to 80 s.
- **4:** stills of 2.5 to 5 s, or several shots over 5 s.
- **0 to 2:** long dead stretches.

## Verdict

**GOOD** needs every row at 7 or more and a total of 60 or more out of 80. Anything else is **WEAK**: name the lowest row, and say "looks cheap" plainly if R3 or R4 is under 7.

Then give the 3 fixes that would raise the score the most. Each one names its row, says what you saw and where (a second, a tile or a file), and says exactly what to change.

## Answer in exactly this form

| # | row | score | what you saw |
|---|---|---|---|
| R1 | hook | n | ... |
| R2 | story | n | ... (best line: "...") |
| R3 | sets | n | ... (faults: ...) |
| R4 | people | n | ... |
| R5 | motion | n | ... |
| R6 | captions | n | ... |
| R7 | voice and sound | n | ... |
| R8 | pacing | n | ... |

**TOTAL:** n / 80

**Verdict:** GOOD, or WEAK (the lowest row and why)

**Top 3 fixes:**
1. ...
2. ...
3. ...
```

`examples/smoke/script.json`
```json
{"title": "Smoke test", "voice": "am_liam+am_puck", "speed": 1.22,
 "lines": [{"text": "A baker put a tiny clock inside every loaf of bread."},
           {"text": "Why would you do that?", "voice": "bm_george", "who": "mayor"}]}
```

`examples/smoke/cast.json`
```json
{"chars": {
 "baker": {"outfit": "#f4f1ea", "hat": "chef", "extras": ["apron"], "hair": "short", "hair_color": "#6b4423", "facial": "mustache"},
 "mayor": {"outfit": "#2d3e66", "hat": "top_hat", "extras": ["vest", "bowtie", "sash"], "facial": "beard", "hair_color": "#8a8a8a"}
}}
```

`examples/smoke/scene.py`
```python
# smoke test: one small set, two people, two shots. If both stills look right, the kit works.
from studio import *
O = V(0, 0, 0)
terrain(O, size=(80, 80), hills=0.6)
road(O + V(-20, 3, 0), O + V(20, 3, 0), w=3.5, kind="cobble")
house_row(O + V(-14, 10, 0), n=6, seed=2)
tree(O + V(-5, 6, 0), kind="round", h=4.5); tree(O + V(6, 6.5, 0), kind="pine", h=5)
bench(O + V(2.5, 4.8, 0)); barrel(O + V(-2.6, 4.6, 0)); sign("BAKERY", O + V(-1.2, 5.6, 1.6), w=2.2)
scatter(O + V(0, 0, 0), size=(30, 6), n=200, avoid=[(-20, 1.2, 20, 4.8)])
mountains(O); clouds(O)
a = char("baker", O + V(-0.8, 3.0, 0.06), face=1)
b = char("mayor", O + V(0.9, 3.2, 0.06), face=-1)
a.expr(0, "smug"); a.gesture(0.2, T.line(0)[1], "hold")
b.walk(0, T.line(0)[1], O + V(0.7, 3.2, 0.06)); b.expr(T.line(1)[0], "shocked"); b.say(*T.line(1)); b.gesture(T.line(1)[0], T.dur, "shrug")
shot(0, T.line(1)[0], O + V(0, 3.1, 1.0), yaw=(-12, 6), pitch=(8, 6), dist=(5.5, 4.2), lens=(26, 28), fstop=2.8)
shot(T.line(1)[0], T.dur + 0.1, O + V(0.8, 3.2, 1.3), yaw=(-30, -20), pitch=(4, 5), dist=(2.6, 2.1), lens=(30, 32), fstop=2.0)
```

`examples/bridge/script.json`
```json
{
 "title": "Why Soldiers Break Step on Bridges",
 "voice": "am_liam+am_puck",
 "speed": 1.22,
 "pause": 0.08,
 "lines": [
  {
   "text": "Soldiers are ordered to stop marching in step whenever they cross a bridge, because of one day in 1831."
  },
  {
   "text": "You see, seventy-four soldiers were marching home across a fancy iron chain bridge."
  },
  {
   "text": "Then they felt it. The whole bridge was bouncing, perfectly in time with their boots."
  },
  {
   "text": "And instead of slowing down, they loved it."
  },
  {
   "text": "Somebody started whistling a marching tune, and they stomped along to make it bounce even more."
  },
  {
   "text": "Left! Right! Left! Right!",
   "voice": "bm_george",
   "speed": 1.15,
   "who": "sergeant"
  },
  {
   "text": "What nobody knew was that one chain was held down by a single badly made bolt."
  },
  {
   "text": "And every stomp yanked it a little harder."
  },
  {
   "text": "Then, with a loud crack, it snapped."
  },
  {
   "text": "An iron column toppled, and one corner of the bridge dropped into the river, throwing about forty soldiers off."
  },
  {
   "text": "Luckily, the water was only two feet deep, and nobody died."
  },
  {
   "text": "Every bridge has a rhythm it likes to swing at, and seventy-four men stepping together kept pushing it in time."
  },
  {
   "text": "So the army made a new rule. When you reach a bridge, break step."
  },
  {
   "text": "There's still a sign on London's Albert Bridge telling all troops to break step."
  },
  {
   "text": "Then in 2000, London opened a new footbridge, and on day one, it started to wobble."
  },
  {
   "text": "Ninety thousand people crossed it, and without noticing, they fell into step with the sway."
  },
  {
   "text": "Two days later it was shut for almost two years, because you can tell soldiers to break step, but not ninety thousand strangers."
  }
 ]
}
```

`examples/bridge/cast.json`
```json
{
 "chars": {
  "sergeant": {"outfit": "#2c4a30", "trim": "#d8d8d0", "hat": "shako", "hat_color": "#18181c", "plume": "#2c4a30", "hair": "short", "hair_color": "#4a2f1b",
               "extras": ["cross_straps", "belt", "epaulettes"], "strap_color": "#1c1c1f", "facial": "mustache"},
  "general":  {"outfit": "#b3302a", "trim": "#f2c14e", "hat": "shako", "hat_color": "#18181c", "plume": "#f4f1ea", "hair": "side_part", "hair_color": "#9a9a9a",
               "extras": ["buttons", "sash", "epaulettes", "collar"], "facial": "mustache"},
  "kid":      {"outfit": "#e0703a", "hat": "none", "hair": "bun", "hair_color": "#a8743c", "extras": ["dress", "collar"], "height": 0.72},
  "dad":      {"outfit": "#3f6e8f", "hat": "flat_cap", "hat_color": "#6b5b4b", "hair": "short", "hair_color": "#3b2a1e", "extras": ["vest", "tie"], "facial": "stubble"},
  "guard":    {"outfit": "#1f2d4d", "hat": "police_cap", "trim": "#f2c14e", "extras": ["buttons", "badge", "belt"], "hair": "short", "hair_color": "#1f1a17"}
 },
 "groups": {
  "rifleman": {"count": 12, "seed": 4, "base": {"outfit": "#2c4a30", "trim": "#d8d8d0", "hat": "shako", "hat_color": "#18181c", "plume": "#2c4a30",
                                                "extras": ["cross_straps", "belt"], "strap_color": "#1c1c1f", "hair": "short"},
               "vary": {"hair_color": ["#3b2a1e", "#6b4423", "#a8743c", "#1f1a17"], "facial": ["none", "none", "mustache", "stubble"]}},
  "trooper":  {"count": 4, "seed": 7, "base": {"outfit": "#6b6a3e", "trim": "#c9b458", "hat": "beret", "hat_color": "#7a1f2b", "extras": ["belt", "buttons"]},
               "vary": {"hair_color": ["#3b2a1e", "#1f1a17", "#a8743c"], "facial": ["none", "stubble"]}}
 },
 "crowd": {"count": 18, "seed": 9, "hats": ["none", "none", "none", "beret", "straw_hat", "headscarf"],
           "outfits": ["#d9534f", "#5bc0de", "#f0ad4e", "#5cb85c", "#8e44ad", "#34495e", "#e67e22", "#16a085", "#c0392b", "#2980b9"]}
}
```

`examples/bridge/scene.py`
```python
# Why Soldiers Break Step on Bridges: the worked example scene.
# Five sets 1000 m apart (each shot only sees one): A = the 1831 chain bridge, B = a park swing,
# C = the army office, D = a pastel London bridge with the sign, E = the 2000 footbridge.
# Every time below is tied to a spoken word (T.at("word")), so a new voice take keeps the cuts on the words.
from studio import *
from mathutils import Matrix

A, B, C, D, E = V(0, 0, 0), V(1000, 0, 0), V(0, 1000, 0), V(-1000, 0, 0), V(0, -1000, 0)
BANK = 2.2          # top of the river banks
FLOOR = 2.28        # where feet stand on banks, roads and decks
IRON = M("#2e3238", "metal", rough=0.45)
STONE = M("#b9ab92", "stone", scale=1.4)


def catenary(a, b, sag, n=24):
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, i / n) - Vector((0, 0, sag * 4 * (i / n) * (1 - i / n))) for i in range(n + 1)]


def river_set(O, river_w=17, length=200, seed=1, town_north=True, town_south=True, lit=False):
    """a river along X with raised grassy banks, stone walls, trees, houses, hills and sky"""
    water(O, size=(length, river_w + 2))
    box((length, river_w + 1, 0.6), O + V(0, 0, -1.2), M("#6d6247", "sand"), bevel=0)   # river bed, 0.6 m (two feet) down
    for s in (1, -1):
        yc = s * (river_w / 2 + 40)
        box((length, 80, BANK - 0.25), O + V(0, yc, 0), STONE, bevel=0.05)
        box((length, 80, 0.25), O + V(0, yc, BANK - 0.25), M(PAL["grass"], "grass", scale=3), bevel=0.04)
        box((length, 0.5, 0.35), O + V(0, s * (river_w / 2 + 0.25), BANK), M("#a99c84", "stone", scale=1.2), bevel=0.06)   # bank kerb
    rr = rnd(seed)
    for s, on in ((1, town_north), (-1, town_south)):
        y0 = s * (river_w / 2 + 2.5)
        for k in range(14):
            x = -60 + k * 9 + rr.uniform(-2, 2)
            if abs(x) < 7: continue
            tree(O + V(x, y0 + s * rr.uniform(0, 3), BANK), kind=rr.choice(["round", "round", "pine"]), h=rr.uniform(3.5, 5.5), seed=rr.randint(0, 999))
        if on and s > 0:
            house_row(O + V(-48, river_w / 2 + 22, BANK), n=8, seed=seed + 1, lit=lit)
            house_row(O + V(8, river_w / 2 + 22, BANK), n=8, seed=seed + 6, lit=lit)
        elif on:
            house_row(O + V(48, -(river_w / 2 + 22), BANK), n=8, seed=seed, lit=lit, facing=180)
            house_row(O + V(-8, -(river_w / 2 + 22), BANK), n=8, seed=seed + 5, lit=lit, facing=180)
        scatter(O + V(0, s * (river_w / 2 + 9), BANK), size=(90, 12), n=420, seed=seed + (s > 0) * 7, avoid=[(O.x - 2.5, -999, O.x + 2.5, 999)])
    mountains(O, n=11, seed=seed + 2)
    clouds(O, n=14, radius=90, height=(18, 34), seed=seed + 3)


# ====================================================================== A: the 1831 chain bridge
river_set(A, seed=3)
road(A + V(0, -45, BANK), A + V(0, -10.6, BANK), w=3.6, color="#a08a6a", kind="dirt")
road(A + V(0, 10.6, BANK), A + V(0, 45, BANK), w=3.6, color="#a08a6a", kind="dirt")
fence(A + V(-30, -9.6, BANK), A + V(-3, -9.6, BANK)); fence(A + V(3, -9.6, BANK), A + V(30, -9.6, BANK))
fence(A + V(-30, 9.6, BANK), A + V(-3, 9.6, BANK)); fence(A + V(3, 9.6, BANK), A + V(30, 9.6, BANK))
boat = group([prism([(-1.4, 0.3), (1.4, 0.3), (1.0, -0.15), (-1.0, -0.15)], 1.0, A + V(0, 0, 0), M("#8a4f2c", "planks", scale=0.4), axis="Y", name="hull"),
              box((0.9, 0.12, 0.08), A + V(0, 0, 0.25), M("#6b4423", "wood"), name="seat")], "boat", at=A)
boat.location = A + V(-14, -3.5, 0.12)
wobble(boat, 0, 64, axis=2, amp=0.04, hz=0.4)

# deck (pivots at its south end so the north corner can drop into the river)
DECK_TOP = FLOOR
deck_parts = [box((3.4, 21.4, 0.32), A + V(0, 0, DECK_TOP - 0.32), M("#8a6440", "planks", scale=0.35), bevel=0.03, name="deck")]
for s in (-1, 1):
    deck_parts.append(box((0.12, 21.4, 0.1), A + V(s * 1.62, 0, DECK_TOP + 0.85), M("#2e3238", "metal"), bevel=0.02, name="rail"))
    for y in range(-10, 11):
        deck_parts.append(box((0.06, 0.06, 0.85), A + V(s * 1.62, y, DECK_TOP), IRON, bevel=0.01, name="post"))
hangers = []
for s in (-1, 1):
    for y in range(-9, 10):
        top = 9.2 - 6.0 * (1 - (y / 10.2) ** 2)
        hangers.append(cyl(0.025, top - DECK_TOP, A + V(s * 1.75, y, DECK_TOP), IRON, seg=6, name="hanger"))
deck = group(deck_parts + hangers, "deck_group", at=A + V(0, -10.7, DECK_TOP - 0.16))

# towers: pairs of iron columns on stone plinths; the north-east one is its own group so it can topple
cols = {}
for sy in (-1, 1):
    for sx in (-1, 1):
        base = A + V(sx * 2.1, sy * 10.2, BANK)
        parts = [box((1.0, 1.0, 0.9), base, STONE, bevel=0.06, name="plinth"),
                 cyl(0.3, 6.4, base + V(0, 0, 0.9), M("#3a3f47", "metal", rough=0.4), seg=20, r2=0.24, name="column"),
                 cyl(0.42, 0.25, base + V(0, 0, 7.3), IRON, seg=20, name="capital"),
                 ball(0.33, base + V(0, 0, 7.85), M("#c9a24a", "gold"), seg=16, name="finial")]
        cols[(sx, sy)] = group(parts, "column_group", at=base)
TOP = 7.4
# main chains (intact until the deck drops) and their slack versions after
main = {s: tube(catenary(A + V(s * 1.75, -10.2, TOP + BANK - 0.4), A + V(s * 1.75, 10.2, TOP + BANK - 0.4), 6.0), 0.07, IRON, name="main_chain") for s in (-1, 1)}
slack_w = tube(catenary(A + V(-1.75, -10.2, TOP + BANK - 0.4), A + V(-1.75, 10.2, TOP + BANK - 0.4), 7.3), 0.07, IRON, name="slack_w")
slack_e = tube([A + V(1.75, -10.2, TOP + BANK - 0.4), A + V(1.9, -6, 5.5), A + V(2.2, -2, 2.4), A + V(2.6, 1, 0.1)], 0.07, IRON, name="slack_e")
show_at(main[1], None, T.at("and", after=30.5)); show_at(main[-1], None, T.at("dropped") - 0.15)
show_at(slack_w, T.at("dropped") - 0.15, None); show_at(slack_e, T.at("and", after=30.5), None)

# back-stay chains down to the anchor blocks; the north-east one ends on the bad bolt
ANCH = A + V(2.1, 17.0, BANK)
stays = {}
for sy in (-1, 1):
    for sx in (-1, 1):
        a = A + V(sx * 2.1, sy * 10.2, BANK + TOP - 0.2)
        b = A + V(sx * 2.1, sy * 16.15, BANK + 0.65)
        stays[(sx, sy)] = chain(a, b, sag=0.35, link=0.3)
        box((1.6, 1.6, 1.0), A + V(sx * 2.1, sy * 17.0, BANK), STONE, bevel=0.08, name="anchor")
plate = box((0.5, 0.06, 0.5), ANCH + V(0, -0.83, 0.42), IRON, bevel=0.01, name="plate")
crack = box((0.012, 0.11, 0.11), ANCH + V(0.0, -0.9, 0.595), M("#111111"), bevel=0, name="crack")
bolt_l = group([cyl(0.05, 0.18, ANCH + V(-0.09, -0.9, 0.65), M("#6a6e75", "metal"), axis="X", seg=12, origin="center", name="bolt"),
                cyl(0.09, 0.06, ANCH + V(-0.18, -0.9, 0.65), IRON, axis="X", seg=6, origin="center", name="bolt_head"), crack], "bolt_l", at=ANCH + V(0.0, -0.9, 0.65))
bolt_r = group([cyl(0.05, 0.18, ANCH + V(0.09, -0.9, 0.65), M("#6a6e75", "metal"), axis="X", seg=12, origin="center", name="bolt"),
                cyl(0.09, 0.06, ANCH + V(0.18, -0.9, 0.65), IRON, axis="X", seg=6, origin="center", name="bolt_nut")], "bolt_r", at=ANCH + V(0.0, -0.9, 0.65))
snapped = tube([A + V(2.1, 10.2, BANK + TOP - 0.2), A + V(2.1, 11.6, BANK + 4.4), A + V(2.15, 12.2, BANK + 2.6)], 0.06, IRON, name="snapped_stay")
snap_t = T.at("crack")
t_fall = T.at("and", after=30.5)
show_at(stays[(1, 1)], None, snap_t); show_at(snapped, snap_t, t_fall)
# the bolt shakes harder with every stomp, then flies apart
for ob in (bolt_l, bolt_r):
    prop_bounce(ob, T.at("What"), snap_t, amp=0.006, hz=2.6, axis=2, grow=2.5, steps=True)
prop_bounce(stays[(1, 1)], T.at("What"), snap_t, amp=0.02, hz=2.6, axis=2, grow=2.0, steps=True)
key_move(bolt_l, snap_t, snap_t + 0.5, to=bolt_l.location + V(-0.9, -0.8, 0.5), rot=(0, -200, 40), kind="out")
key_move(bolt_l, snap_t + 0.5, snap_t + 0.9, to=bolt_l.location + V(-1.2, -1.2, -0.7), kind="in")
key_move(bolt_r, snap_t, snap_t + 0.5, to=bolt_r.location + V(0.8, -0.7, 0.6), rot=(0, 220, -30), kind="out")
key_move(bolt_r, snap_t + 0.5, snap_t + 0.9, to=bolt_r.location + V(1.1, -1.0, -0.7), kind="in")
splash(ANCH + V(0, -0.9, 0.65), snap_t, size=0.6, n=12, color="#cbbfa8")
# the north-east column topples toward the river, then the deck's north corner drops
key_move(cols[(1, 1)], T.at("iron", after=29) + 0.05, T.at("and", after=30.5), rot=(78, 0, 8), kind="in")
DROP = Euler((math.radians(-9), math.radians(7), 0))
key_move(deck, T.at("dropped") - 0.15, T.at("dropped") + 0.3, rot=(-9, 7, 0), kind="in")
splash(A + V(1.5, 9.5, 0.1), T.at("dropped") + 0.3, size=1.6, n=18)
sign("BROUGHTON", A + V(-3.4, -12.5, BANK + 1.3), w=2.8, h=0.7)
lamp_post(A + V(2.6, -11.0, BANK), lit=False); lamp_post(A + V(-2.6, 11.0, BANK), lit=False)
year = text3d("1831", A + V(0, 2, 14.5), size=4.2, mat=M("#ffe9a8", emit=0.9), depth=0.35, name="year")
year.rotation_euler = (math.radians(90), 0, math.radians(-25))
pop_in(year, T.at("1831") - 0.1, 0.4); show_at(year, None, T.at("You", after=6))

# the marching column: four abreast, in step (phase 0)
def on_deck(p):
    """where a point on the deck ends up after the drop"""
    piv = deck.location
    return piv + DROP.to_matrix() @ (Vector(p) - piv)


t_go, t_stop = T.at("1831"), T.at("Left", after=20)
rows = [3.5, 2.4, 1.3, 0.2, -0.9]
xs = [-0.97, -0.32, 0.32, 0.97]
names = [f"rifleman_{i:02d}" for i in range(1, 13)] + ["rifleman_01", "rifleman_05", "rifleman_09", "rifleman_03",
                                                        "rifleman_07", "rifleman_11", "rifleman_02", "rifleman_06"]
sold = []
rr = rnd(21)
for r, y_end in enumerate(rows):
    for c_, x in enumerate(xs):
        k = r * 4 + c_
        travel = 1.2 * (t_stop - t_go)
        s = char(names[k], A + V(x, y_end - travel, FLOOR), face=1 if x > 0 else -1, scale=0.92)
        s.walk(t_go, t_stop, A + V(x, y_end, FLOOR), phase=0.0, hz=1.3)
        s.march(t_stop, snap_t, phase=0.0, hz=1.3)
        s.bounce(T.at("Then", after=10), snap_t, amp=0.035, hz=2.6, grow=2.2, steps=True)
        s.expr(T.at("felt") + 0.1, "shocked"); s.expr(T.at("instead"), rr.choice(["laugh", "grin", "happy"]))
        if r < 2 and c_ % 2 == 0: s.gesture(T.at("loved") - 0.2, T.at("Somebody") + 0.6, "raise")
        s.expr(T.at("stomped"), rr.choice(["grin", "determined", "laugh"]))
        s.expr(snap_t + 0.1, "shocked"); s.expr(T.at("dropped") - 0.1, rr.choice(["shocked", "worried"]))
        p_deck = A + V(x, y_end, FLOOR)
        s.move(T.at("dropped") - 0.15, T.at("dropped") + 0.3, on_deck(p_deck), kind="in")
        if y_end > 0.5 or (y_end > 0 and x > 0):
            side = 1 if x > 0 else -1
            land = A + V(side * rr.uniform(2.5, 4.8), y_end + rr.uniform(0.5, 3.0), -0.58)
            t_th = T.at("throwing") + rr.uniform(0.0, 0.7)
            s.move(t_th, t_th + 0.55, land, kind="in"); s.tilt(t_th, t_th + 0.5, 25 * side)
            splash(land + V(0, 0, 0.6), t_th + 0.55, size=0.9, n=12)
            s.expr(t_th + 0.6, rr.choice(["dizzy", "sad", "worried", "dizzy"]))
            if k == 4: s.gag(T.at("Luckily"), T.at("Every", after=37), "stars")
            if k == 1: s.gag(T.at("Luckily"), T.at("Every", after=37), "sweat")
        sold.append(s)
whistler = sold[1]   # front row, so nobody stands between it and the camera
whistler.expr(T.at("Somebody"), "whistle"); whistler.gag(T.at("Somebody") + 0.2, T.at("stomped") + 0.3, "notes")
whistler.expr(T.at("stomped") + 0.4, "grin")
sgt = char("sergeant", A + V(-1.15, 4.9 - 1.2 * (t_stop - t_go) + 1.5, FLOOR), face=1)
sgt.walk(t_go, t_stop - 0.2, A + V(-1.15, 4.9, FLOOR), phase=0.0, hz=1.3)
sgt.turn(t_stop - 0.2, -1)
sgt.bounce(T.at("Then", after=10), snap_t, amp=0.035, hz=2.6, grow=2.2, steps=True)
sgt.expr(T.at("felt"), "shocked"); sgt.expr(T.at("instead"), "laugh")
sgt.expr(t_stop - 0.1, "angry"); sgt.say(T.line(5)[0], T.line(5)[1]); sgt.gesture(t_stop, T.line(5)[1], "fist")
sgt.expr(T.line(5)[1] + 0.1, "grin")
sgt.expr(snap_t + 0.1, "shocked")
sgt.move(T.at("dropped") - 0.15, T.at("dropped") + 0.3, on_deck(A + V(-1.15, 4.9, FLOOR)), kind="in")
sgt.expr(T.at("Luckily"), "sad"); sgt.gesture(T.at("Luckily") + 0.3, T.at("Every", after=37), "facepalm")

# ====================================================================== B: the park swing
terrain(B, size=(140, 140), hills=0.9, seed=4)
scatter(B, size=(40, 40), n=700, seed=12, avoid=[(B.x - 2, -2.5, B.x + 2, 2.5)])
for k, (x, y) in enumerate([(-9, 6), (-5, 11), (4, 12), (9, 7), (13, 15), (-14, 14), (-3, 20), (8, 22)]):
    tree(B + V(x, y, 0), kind="round" if k % 3 else "pine", h=4.5 + (k % 3), seed=k + 40)
for k, (x, y) in enumerate([(-4, 4), (5, 5), (-7, -2), (6, -3)]):
    bush(B + V(x, y, 0), r=0.7, seed=k)
bench(B + V(-3.5, 2.5, 0), rot=10)
SW = B + V(0, 0, 2.7)
for sx in (-1.3, 1.3):
    for sy in (-0.9, 0.9):
        tube([B + V(sx, sy, 0), B + V(sx, 0, 2.75)], 0.07, M("#d24a3a", "paint"), name="swing_leg")
cyl(0.08, 2.9, SW + V(-1.45, 0, 0), M("#d24a3a", "paint"), axis="X", seg=12, origin="center", name="swing_bar").location = SW
pivot = group([cyl(0.015, 1.95, SW + V(s, 0, -1.95), M("#5a4a3a"), seg=6, name="rope") for s in (-0.32, 0.32)] +
              [box((0.8, 0.32, 0.06), SW + V(0, 0, -2.0), M("#f2c14e", "wood"), bevel=0.02, name="seat")], "swing", at=SW)
kid = char("kid", SW + V(0, 0, -1.97), face=1)
dad = char("dad", B + V(0.15, -1.75, 0.02), face=1)
t0s, t1s = T.at("Every", after=37), T.at("seventy-four", after=39)
ang = lambda t: math.radians((18 + 30 * (t - t0s) / (t1s - t0s)) * math.sin(2 * math.pi * 0.5 * (t - t0s) - math.pi / 2))
f = fr(t0s) - 2
while f <= fr(t1s) + 2:
    t = (f - 1) / FPS
    pivot.rotation_euler = (ang(t), 0, 0); pivot.keyframe_insert("rotation_euler", frame=f)
    f += 1
prev = None
steps_ = int((t1s - t0s + 0.2) * 15)
for i in range(steps_ + 1):
    ta = t0s - 0.1 + i / 15
    p = SW + Matrix.Rotation(ang(ta), 3, "X") @ Vector((0, 0, -1.97))
    if i: kid.move(ta - 1 / 15, ta, p, kind="linear")
    else: kid.pos0 = p.copy(); kid.root.location = p
kid.expr(t0s, "happy"); kid.expr(t0s + 1.2, "laugh"); kid.gesture(t0s, t1s, "raise")
dad.expr(t0s, "happy")
for n in range(3):
    tp = t0s + n * 2.0
    dad.gesture(tp - 0.25, tp + 0.25, "reach")

# ====================================================================== C: the army office
box((9, 7, 0.2), C + V(0, 0, -0.2), M("#7a5432", "planks", scale=0.5), bevel=0, name="floor")
box((9, 0.25, 3.6), C + V(0, 2.6, 0), M("#5f7d6a", "paint"), bevel=0, name="wall_back")
box((0.25, 7, 3.6), C + V(-3.8, 0, 0), M("#5f7d6a", "paint"), bevel=0, name="wall_left")
box((0.25, 7, 3.6), C + V(4.4, 0, 0), M("#5f7d6a", "paint"), bevel=0, name="wall_right")
box((9, 0.3, 0.3), C + V(0, 2.45, 0), M("#3d2a1a", "wood"), bevel=0.02, name="skirting")
window(C + V(1.9, 2.45, 1.7), w=1.4, h=1.6, frame="#efe4cc", lit=True)
light("AREA", C + V(1.9, 1.0, 2.2), energy=420, color=(1.0, 0.92, 0.8), radius=1.6, reach=12, rot=(70, 0, 180))
shelf(C + V(-2.2, 2.25, 0), w=1.8, h=2.4)
frame_ = box((1.5, 0.05, 1.0), C + V(-0.2, 2.45, 1.7), M("#c9a24a", "gold"), bevel=0.02, name="frame")
box((1.3, 0.03, 0.82), C + V(-0.2, 2.42, 1.79), M("#e9dcb8", "paint"), bevel=0, name="map")
for k in range(6):
    box((0.18 + 0.05 * (k % 3), 0.02, 0.12), C + V(-0.65 + k * 0.18, 2.4, 1.95 - (k % 2) * 0.25), M("#7fa36b"), bevel=0, name="land")
table(C + V(0, 0.4, 0), w=2.0, d=1.0)
chair(C + V(0.0, 1.2, 0), rot=180)
candle(C + V(-0.75, 0.3, 0.78))
light("POINT", C + V(-0.75, 0.2, 1.3), energy=60, color=(1.0, 0.7, 0.4), radius=0.1, reach=6)
for k in range(3):
    box((0.3, 0.42, 0.01), C + V(0.4 + k * 0.05, 0.35 - k * 0.03, 0.79 + k * 0.01), M("#f4ecd8"), bevel=0, rot=(0, 0, 8 * k - 8), name="paper")
cyl(0.05, 0.08, C + V(0.75, 0.55, 0.78), M("#1d2b4a", "glass"), seg=12, name="inkwell")
light("AREA", C + V(0, -1.5, 4.0), energy=500, color=(1.0, 0.95, 0.88), radius=4.0, reach=14)
OC = C + V(0.45, -0.25, 1.05)
order = group([box((0.95, 0.03, 0.7), OC, M("#f7f0dc"), bevel=0.01, name="order"),
               text3d("NEW RULE:", OC + V(0, -0.03, 0.55), size=0.13, mat=M("#7a1f1f"), depth=0.004),
               text3d("BREAK STEP", OC + V(0, -0.03, 0.36), size=0.16, mat=M("#111111"), depth=0.004),
               text3d("ON BRIDGES", OC + V(0, -0.03, 0.16), size=0.13, mat=M("#111111"), depth=0.004)], "order", at=OC + V(0, 0, 0.35))
pop_in(order, T.at("new", after=43) - 0.1, 0.35)
gen = char("general", C + V(-0.5, 0.95, 0.0), face=1)
gen.expr(T.at("So"), "determined"); gen.say(T.at("So"), T.at("rule") + 0.4)
gen.gesture(T.at("army"), T.at("rule"), "fist"); gen.gesture(T.at("rule"), T.at("step", after=44) + 0.3, "point")
gen.expr(T.at("rule") + 0.1, "smug")

# ====================================================================== D: a pastel London bridge with the sign
river_set(D, seed=8, lit=True)
road(D + V(0, -45, BANK), D + V(0, -10.6, BANK), w=4.4, color="#6f7378", kind="paint")
road(D + V(0, 10.6, BANK), D + V(0, 45, BANK), w=4.4, color="#6f7378", kind="paint")
PINK, BLUE, CREAM = "#e7a7bd", "#8fc3e6", "#f4ecd8"
d_parts = [box((4.4, 21.6, 0.36), D + V(0, 0, FLOOR - 0.36), M("#6f7378", "paint"), bevel=0.03, name="d_deck"),
           box((4.6, 21.6, 0.28), D + V(0, 0, FLOOR - 0.62), M(CREAM), bevel=0.03, name="d_girder")]
for s in (-1, 1):
    d_parts.append(box((0.1, 21.6, 0.08), D + V(s * 2.15, 0, FLOOR + 0.95), M(CREAM), bevel=0.02, name="d_rail"))
    for y in [i * 0.8 - 10.4 for i in range(27)]:
        d_parts.append(box((0.05, 0.05, 0.95), D + V(s * 2.15, y, FLOOR), M(CREAM), bevel=0.01, name="d_post"))
d_deck = group(d_parts, "d_deck_group", at=D + V(0, 0, FLOOR))
DT = BANK + 8.5
for sy in (-1, 1):
    for sx in (-1, 1):
        b0 = D + V(sx * 2.5, sy * 10.0, BANK)
        cyl(0.34, 7.6, b0, M(PINK), seg=8, r2=0.26, bevel=0.02, name="d_column")
        cyl(0.48, 0.3, b0 + V(0, 0, 7.6), M(BLUE), seg=8, name="d_cap")
        cone(0.4, 1.1, b0 + V(0, 0, 7.9), M(BLUE), seg=8, name="d_spire")
        ball(0.12, b0 + V(0, 0, 9.05), M("#f2c14e", "gold"), seg=10, name="d_ball")
    box((5.4, 0.4, 0.5), D + V(0, sy * 10.0, BANK + 6.6), M(BLUE), bevel=0.05, name="d_beam")
    for sx in (-1, 1):   # little octagonal toll booths
        bt = D + V(sx * 3.9, sy * 9.3, BANK)
        cyl(0.7, 2.2, bt, M(CREAM), seg=8, name="booth"); cone(0.9, 0.9, bt + V(0, 0, 2.2), M(BLUE), seg=8, name="booth_roof")
bulbs = M("#fff2c4", "glow", emit=6.0)
for s in (-1, 1):
    pts = catenary(D + V(s * 2.3, -10.0, BANK + 7.5), D + V(s * 2.3, 10.0, BANK + 7.5), 5.6, n=40)
    tube(pts, 0.06, M(CREAM), name="d_chain")
    for p in pts[1:-1]:
        ball(0.09, p - V(0, 0, 0.12), bulbs, seg=8, name="bulb")
    for y in range(-9, 10):
        top = BANK + 7.5 - 5.6 * (1 - (y / 10.0) ** 2)
        cyl(0.02, top - FLOOR, D + V(s * 2.3, y, FLOOR), M(CREAM), seg=6, name="d_hanger")
    for k in range(5):  # the fan of straight stays from each tower top
        for sy in (-1, 1):
            tube([D + V(s * 2.4, sy * 10.0, BANK + 7.3), D + V(s * 2.3, sy * (8.6 - k * 1.5), FLOOR + 0.6)], 0.025, M(CREAM), name="d_stay")
for x in range(-40, 41, 8):
    if abs(x) > 4:
        lamp_post(D + V(x, -9.8, BANK), lit=True); lamp_post(D + V(x, 9.8, BANK), lit=True)
SIGN = D + V(2.75, -11.6, BANK)
sg = [box((2.2, 0.08, 1.15), SIGN + V(0, 0, 0.95), M("#1c2e4a", "paint"), bevel=0.03, name="sign_board"),
      box((2.36, 0.06, 1.3), SIGN + V(0, 0.03, 0.88), M(CREAM), bevel=0.02, name="sign_frame")]
for i, line in enumerate(["ALL TROOPS MUST", "BREAK STEP WHEN MARCHING", "OVER THIS BRIDGE"]):
    sg.append(text3d(line, SIGN + V(0, -0.05, 1.82 - i * 0.3), size=0.2 if i != 1 else 0.155, mat=M("#f4ecd8", emit=0.4), depth=0.005, name="sign_text"))
for sx in (-0.85, 0.85):
    sg.append(box((0.09, 0.09, 1.0), SIGN + V(sx, 0.05, 0), M("#1c2e4a"), bevel=0.01, name="sign_post"))
group(sg, "albert_sign", at=SIGN)
light("POINT", SIGN + V(-0.4, -1.4, 2.8), energy=90, color=(1.0, 0.88, 0.65), radius=0.2, reach=7)
# troopers: in step, then out of step past the sign
trp = []
for i in range(4):
    x = [-1.2, -0.4, 0.4, 1.2][i]
    tr = char(f"trooper_{i + 1:02d}", D + V(x, -13.6, FLOOR), face=1 if x > 0 else -1)
    tr.walk(0.0, T.at("step", after=1) - 0.2, D + V(x, -13.6 + 1.2 * (T.at("step", after=1) - 0.2), FLOOR), phase=0.0, hz=1.3)
    tr.walk(T.at("step", after=1) - 0.2, T.at("1831") + 0.1, D + V(x + [0.15, -0.1, 0.2, -0.2][i], -8.0, FLOOR), hz=[1.12, 1.42, 1.25, 1.55][i], phase=i * 1.7)
    tr.expr(0.0, "determined"); tr.expr(T.at("stop"), ["happy", "whistle", "smug", "happy"][i])
    tr.hide(T.at("1831") + 0.2)
    tr.show(T.at("When") - 0.15); tr.move(T.at("When") - 0.15, T.at("When") - 0.14, D + V(x, -12.6, FLOOR))
    tr.walk(T.at("When") - 0.14, T.at("There's"), D + V(x * 1.1, -10.7, FLOOR), hz=[1.12, 1.42, 1.25, 1.55][i], phase=i * 1.3)
    tr.hide(T.at("There's") + 0.05)
    tr.show(T.at("because", after=59) - 0.1); tr.move(T.at("because", after=59) - 0.1, T.at("because", after=59) - 0.09, D + V(x, -9.6, FLOOR))
    tr.walk(T.at("because", after=59) - 0.09, T.at("but") + 0.1, D + V(x * 1.05, -7.3, FLOOR), hz=[1.12, 1.42, 1.25, 1.55][i], phase=i * 2.1)
    tr.expr(T.at("because", after=59), ["happy", "smug", "whistle", "happy"][i])
    trp.append(tr)
# the replay on D: men in step push the deck at its own rhythm (white arrows on every footfall)
t_r0, t_r1 = T.at("seventy-four", after=39), T.at("So")
prop_bounce(d_deck, t_r0, t_r1, amp=0.05, hz=2.6, grow=1.8, steps=True)
rep = []
for r, y in enumerate([-3.0, -4.1, -5.2]):
    for c_, x in enumerate([-1.3, -0.45, 0.45, 1.3]):
        m_ = char(names[(r * 4 + c_ + 3) % 12], D + V(x, y - 3.3, FLOOR), face=1 if x > 0 else -1, scale=0.92)
        m_.hide(0.0); m_.show(t_r0 - 0.05); m_.hide(t_r1 + 0.05)
        m_.walk(t_r0 - 0.05, t_r1 + 0.05, D + V(x, y, FLOOR), phase=0.0, hz=1.3)
        m_.bounce(t_r0, t_r1, amp=0.05, hz=2.6, grow=1.8, steps=True)
        m_.expr(t_r0, "determined")
        rep.append(m_)
for k, x in enumerate([-1.3, 1.3]):
    ar = arrow(D + V(x, -4.0, 5.2), length=1.3, color="#ffffff", rot=(0, 90, 0), name="push_arrow")
    tb = math.ceil(t_r0 * 2.6) / 2.6
    ar.scale = (0.001,) * 3; ar.keyframe_insert("scale", frame=1); ar.keyframe_insert("scale", frame=fr(tb - 0.12) - 1)
    while tb < t_r1 - 0.1:
        f0 = fr(tb - 0.12)
        ar.location = D + V(x, -4.0 + 1.2 * (tb - t_r0), 5.6); ar.scale = (1, 1, 1)
        ar.keyframe_insert("location", frame=f0); ar.keyframe_insert("scale", frame=f0)
        ar.location = D + V(x, -4.0 + 1.2 * (tb - t_r0), 4.6)
        ar.keyframe_insert("location", frame=fr(tb)); ar.keyframe_insert("scale", frame=fr(tb))
        ar.scale = (0.001,) * 3; ar.keyframe_insert("scale", frame=fr(tb) + 2)
        tb += 1 / 2.6

# ====================================================================== E: the 2000 footbridge
river_set(E, river_w=30, seed=13)
METAL = M("#c9ced6", "metal", rough=0.3)
e_parts = [box((4.0, 36.0, 0.3), E + V(0, 0, FLOOR - 0.3), M("#8f9aa6", "metal", rough=0.5), bevel=0.02, name="e_deck"),
           box((4.0, 36.0, 0.04), E + V(0, 0, FLOOR - 0.02), M("#b8a078", "planks", scale=0.3), bevel=0, name="e_boards")]
for s in (-1, 1):
    e_parts.append(box((0.08, 36.0, 0.06), E + V(s * 1.95, 0, FLOOR + 1.05), METAL, bevel=0.02, name="e_rail"))
    for y in [i * 1.2 - 17.4 for i in range(30)]:
        e_parts.append(box((0.05, 0.05, 1.05), E + V(s * 1.95, y, FLOOR), METAL, bevel=0.01, name="e_post"))
    for dz in (0.35, 0.65):
        e_parts.append(tube(catenary(E + V(s * 2.15, -18, FLOOR + 1.6), E + V(s * 2.15, 18, FLOOR + 1.6), 1.6 - dz * 0.0 + 0.3, n=30), 0.05, METAL, name="e_cable"))
e_deck = group(e_parts, "e_deck_group", at=E + V(0, 0, FLOOR))
for sy in (-7.5, 7.5):
    cyl(0.6, 1.3, E + V(0, sy, -0.6), M("#d8d2c4", "stone"), seg=16, name="pier")
    for s in (-1, 1):
        tube([E + V(0, sy, 0.7), E + V(s * 2.15, sy, FLOOR - 0.2)], 0.18, METAL, name="pier_arm")
DOME = E + V(-6, 70, BANK)
cyl(9, 7, DOME, M("#e6dcc6", "stone", scale=2), seg=40, name="drum")
for k in range(24):
    a = k / 24 * 6.28
    cyl(0.35, 5, DOME + V(math.cos(a) * 9.4, math.sin(a) * 9.4, 7), M("#f1ead8"), seg=10, name="colonnade")
cyl(9.6, 0.6, DOME + V(0, 0, 12), M("#e6dcc6", "stone"), seg=40, name="drum_top")
ball(8.6, DOME + V(0, 0, 12.6), M("#9fb3b8", "metal", rough=0.5), squash=(1, 1, 1.15), seg=40, name="dome")
cyl(1.4, 4, DOME + V(0, 0, 21.8), M("#f1ead8"), seg=16, name="lantern")
ball(0.8, DOME + V(0, 0, 26.2), M("#e0b64a", "gold"), seg=16, name="dome_ball")
for k in range(9):   # a modern city edge on both banks
    x = -70 + k * 17
    if abs(x + 6) < 14: continue
    hgt = 8 + (k * 7) % 14
    box((12, 10, hgt), E + V(x, 48 + (k % 3) * 4, BANK), M(["#c7c2b8", "#9fb0bf", "#d8cdb9", "#b5a99a"][k % 4], "paint"), bevel=0.1, name="block")
box((40, 18, 14), E + V(8, -52, BANK), M("#8c4a33", "brick", scale=1.2), bevel=0.1, name="power_station")
box((5, 5, 30), E + V(8, -52, BANK + 14), M("#8c4a33", "brick", scale=1.2), bevel=0.1, name="chimney")
yr2 = text3d("2000", E + V(0, 6, 17), size=5.0, mat=M("#ffe9a8", emit=0.9), depth=0.4, name="year2000")
yr2.rotation_euler = (math.radians(90), 0, math.radians(-35))
pop_in(yr2, T.at("2000") - 0.1, 0.4); show_at(yr2, None, T.at("footbridge") + 0.6)
barrier = group([box((4.6, 0.18, 0.22), E + V(0, -18.6, FLOOR + 0.9), M("#d23b2f", "stripes", color2="#ffffff", scale=2.5), bevel=0.03, name="barrier_bar")] +
                [box((0.16, 0.16, 1.1), E + V(s * 2.3, -18.6, FLOOR), M("#eeeeee"), bevel=0.02, name="barrier_post") for s in (-1, 1)] +
                [box((1.6, 0.06, 0.5), E + V(0, -18.72, FLOOR + 1.5), M("#d23b2f"), bevel=0.02, name="closed_board"),
                 text3d("CLOSED", E + V(0, -18.76, FLOOR + 1.5), size=0.32, mat=M("#ffffff", emit=0.3), depth=0.005, name="closed")], "barrier", at=E + V(0, -18.6, FLOOR))
pop_in(barrier, T.at("shut") - 0.2, 0.35)
t_w = T.at("wobble")
prop_bounce(e_deck, t_w - 0.3, T.at("Two", after=57), amp=0.09, hz=1.0, axis=0, grow=1.2)
crowd_names = [f"crowd_{i:02d}" for i in range(1, 19)]  # cast.json "crowd": count 18 -> crowd_01 ... crowd_18
spots = crowd_spots(E + V(0, -6, FLOOR), 30, spread=(1.45, 9.5), seed=5, min_gap=0.85)
people = []
rr = rnd(77)
for i, p in enumerate(spots):
    pp = char(crowd_names[i % 18], p, face=rr.choice([1, -1]), scale=rr.uniform(0.85, 1.0))
    t_a = T.at("Then", after=49)
    pp.walk(t_a, t_w, p + V(0, 1.0 * (t_w - t_a), 0), hz=rr.uniform(0.9, 1.4), phase=rr.uniform(0, 6))
    pp.walk(t_w, T.at("they", after=56), p + V(rr.uniform(-0.2, 0.2), 1.0 * (T.at("they", after=56) - t_a), 0), hz=rr.uniform(0.95, 1.2), phase=rr.uniform(0, 6))
    pp.walk(T.at("they", after=56), T.at("Two", after=57) + 0.1, p + V(0, 1.0 * (T.at("Two", after=57) + 0.1 - t_a), 0), hz=1.0, phase=0.0)
    pp.bounce(t_w - 0.3, T.at("Two", after=57), amp=0.09, hz=1.0, axis=0, grow=1.2)
    pp.expr(t_a, rr.choice(["happy", "neutral", "smug", "happy"])); pp.expr(t_w + 0.15, rr.choice(["shocked", "worried", "neutral"]))
    pp.expr(T.at("without"), rr.choice(["whistle", "happy", "neutral", "smug"]))
    if i < 16:   # the people at the barrier and the punch line (on the south bank)
        bank_p = E + V(-2.2 + (i % 6) * 0.9 + rr.uniform(-0.2, 0.2), -20.6 - (i // 6) * 1.1 - rr.uniform(0, 0.4), FLOOR)
        pp.move(T.at("Two", after=57) + 0.05, T.at("Two", after=57) + 0.06, bank_p)
        pp.expr(T.at("Two", after=57) + 0.1, rr.choice(["sad", "worried", "sad"]))
        pp.march(T.at("but") - 0.05, T.dur + 1, phase=0.0, hz=1.0)
        pp.bounce(T.at("but") - 0.05, T.dur + 1, amp=0.1, hz=1.0, axis=0)
        pp.expr(T.at("but"), rr.choice(["happy", "whistle", "smug", "laugh"]))
    else:
        pp.hide(T.at("Two", after=57) + 0.05)
    people.append(pp)
guard = char("guard", E + V(2.9, -18.3, FLOOR), face=-1)
guard.hide(0.0); guard.show(T.at("Two", after=57)); guard.expr(T.at("Two", after=57), "determined"); guard.gesture(T.at("shut"), T.at("because", after=59), "hips")
gen2 = char("general", E + V(0.5, -18.95, FLOOR), face=-1)
gen2.hide(0.0); gen2.show(T.at("but") - 0.05); gen2.expr(T.at("but"), "angry"); gen2.gesture(T.at("but"), T.dur + 1, "point")
gen2.gag(T.at("thousand", after=62) - 0.1, T.dur + 1, "steam")
guard.hide(T.at("but") - 0.05)

# ====================================================================== the shots (a hard cut at each start)
sh = shot
P = lambda o, x, y, z: o + V(x, y, z)
sh(0.00, T.at("stop") + 0.5, P(D, 0, -12.9, 3.2), target_b=P(D, 0, -11.2, 3.2), yaw=(194, 186), pitch=(3, 5), dist=(6.2, 4.4), lens=(22, 24), fstop=3.2)
sh(T.at("stop") + 0.5, T.at("bridge", after=3), P(D, 0.6, -11.2, 3.0), target_b=P(D, 0.6, -9.6, 3.0), yaw=(58, 72), pitch=(5, 6), dist=(6.2, 5.6), lens=(24, 26), fstop=3.5)
sh(T.at("bridge", after=3), T.at("1831"), P(D, 0, -5, 4.5), yaw=(40, 26), pitch=(13, 9), dist=(23, 19), lens=(24, 24), fstop=8)
sh(T.at("1831"), T.at("You", after=6), P(A, 0, 1, 5.5), yaw=(-40, -28), pitch=(12, 9), dist=(28, 24), lens=(24, 24), fstop=8)
sh(T.at("You", after=6), T.at("across"), P(A, 0, -13.7, 3.3), target_b=P(A, 0, -11.4, 3.3), yaw=(184, 176), pitch=(3, 6), dist=(5.2, 4.2), lens=(22, 24), fstop=3.2)
sh(T.at("across"), T.at("Then", after=10), P(A, 0, 0, 4.8), yaw=(38, 52), pitch=(9, 12), dist=(24, 21), lens=(24, 24), fstop=8)
sh(T.at("Then", after=10), T.at("bouncing"), P(A, -0.6, -6.5, 3.7), target_b=P(A, -0.6, -4.8, 3.7), yaw=(160, 168), pitch=(4, 4), dist=(3.8, 3.1), lens=(28, 30), fstop=2.4)
sh(T.at("bouncing"), T.at("And", after=14), P(A, 0, -7.6, 2.75), target_b=P(A, 0, -4.9, 2.75), yaw=(96, 86), pitch=(2, 3), dist=(5.6, 5.0), lens=(24, 24), fstop=4)
sh(T.at("And", after=14), T.at("Somebody"), P(A, 0, -3.9, 3.5), target_b=P(A, 0, -1.9, 3.5), yaw=(198, 186), pitch=(6, 5), dist=(4.6, 3.8), lens=(26, 26), fstop=2.8)
sh(T.at("Somebody"), T.at("stomped"), P(A, -0.32, -1.6, 3.55), target_b=P(A, -0.32, 1.0, 3.55), yaw=(148, 164), pitch=(4, 3), dist=(3.4, 2.9), lens=(30, 30), fstop=2.2)
sh(T.at("stomped"), T.at("Left", after=20), P(A, 0, 0.7, 3.0), target_b=P(A, 0, 2.9, 3.0), yaw=(158, 202), pitch=(8, 4), dist=(7.2, 5.6), lens=(22, 22), fstop=4)
sh(T.at("Left", after=20), T.at("What"), P(A, -1.15, 4.9, 3.7), yaw=(168, 174), pitch=(5, 4), dist=(3.0, 2.3), lens=(30, 30), fstop=2.0, shake=0.015)
sh(T.at("What"), T.at("single"), P(A, 2.1, 10.6, 8.7), target_b=P(A, 2.1, 15.6, 3.2), yaw=(112, 100), pitch=(5, 8), dist=(8.5, 4.6), lens=(28, 32), fstop=4)
sh(T.at("single"), T.at("And", after=25), P(A, 2.0, 16.1, 2.85), yaw=(-28, -12), pitch=(8, 4), dist=(1.7, 1.25), lens=(35, 38), fstop=2.0)
sh(T.at("And", after=25), T.at("Then", after=27), P(A, 2.1, 15.6, 3.3), yaw=(38, 54), pitch=(12, 10), dist=(2.7, 2.1), lens=(30, 30), fstop=2.4, shake=0.01)
sh(T.at("Then", after=27), T.at("An"), P(A, 2.0, 15.9, 3.1), yaw=(-22, -32), pitch=(6, 9), dist=(3.3, 3.9), lens=(28, 28), fstop=2.8, shake=0.03)
sh(T.at("An"), T.at("bridge", after=31), P(A, 1.5, 4.5, 5.0), yaw=(58, 68), pitch=(8, 10), dist=(19, 17), lens=(24, 24), fstop=8)
sh(T.at("bridge", after=31), T.at("throwing"), P(A, 0.8, 2.0, 2.6), yaw=(100, 110), pitch=(6, 4), dist=(13.5, 12), lens=(24, 24), fstop=6, shake=0.01)
sh(T.at("throwing"), T.at("Luckily"), P(A, 2.6, 3.6, 1.4), yaw=(100, 112), pitch=(10, 13), dist=(9.0, 8.0), lens=(24, 24), fstop=5.6)
sh(T.at("Luckily"), T.at("Every", after=37), P(A, 3.0, 3.8, 0.9), yaw=(96, 106), pitch=(6, 7), dist=(7.2, 6.4), lens=(24, 24), fstop=4)
sh(T.at("Every", after=37), T.at("seventy-four", after=39), P(B, 0, -0.5, 1.4), yaw=(150, 138), pitch=(8, 11), dist=(6.4, 5.4), lens=(26, 26), fstop=4)
sh(T.at("seventy-four", after=39), T.at("So"), P(D, 0, -4.6, 3.3), target_b=P(D, 0, -2.4, 3.3), yaw=(122, 102), pitch=(14, 10), dist=(9.5, 8.2), lens=(24, 24), fstop=5.6)
sh(T.at("So"), T.at("When"), P(C, 0.12, 0.5, 1.45), yaw=(-14, 4), pitch=(8, 6), dist=(4.3, 3.5), lens=(28, 28), look="indoor", fstop=2.8)
sh(T.at("When"), T.at("There's"), P(D, 0.4, -11.4, 3.1), target_b=P(D, 0.4, -10.4, 3.1), yaw=(32, 48), pitch=(5, 5), dist=(6.2, 5.8), lens=(26, 26), fstop=3.5)
sh(T.at("There's"), T.at("Bridge", after=46), P(D, 0, 0, 6.0), yaw=(-50, -36), pitch=(8, 6), dist=(31, 27), lens=(24, 24), look="night", fstop=8)
sh(T.at("Bridge", after=46), T.at("Then", after=49), P(D, 2.75, -11.6, 3.4), yaw=(-8, 4), pitch=(2, 2), dist=(6.4, 5.5), lens=(30, 30), look="night", fstop=2.8)
sh(T.at("Then", after=49), T.at("footbridge"), P(E, 0, 0, 5.5), yaw=(-42, -30), pitch=(9, 7), dist=(42, 35), lens=(24, 24), fstop=8)
sh(T.at("footbridge"), T.at("Ninety", after=53), P(E, 0, -1.5, 3.9), yaw=(70, 80), pitch=(5, 5), dist=(12.5, 11), lens=(24, 24), fstop=5.6)
sh(T.at("Ninety", after=53), T.at("without"), P(E, 0, 1.5, 3.2), yaw=(20, 34), pitch=(34, 29), dist=(23, 20), lens=(26, 26), fstop=8)
sh(T.at("without"), T.at("Two", after=57), P(E, 0, 4.0, 3.9), target_b=P(E, 0, 5.8, 3.9), yaw=(168, 176), pitch=(4, 4), dist=(5.2, 4.3), lens=(24, 24), fstop=3.2)
sh(T.at("Two", after=57), T.at("because", after=59), P(E, 0, -19.6, 3.2), yaw=(-14, 0), pitch=(7, 6), dist=(8.4, 6.8), lens=(24, 24), fstop=4)
sh(T.at("because", after=59), T.at("but"), P(D, 0, -8.6, 3.2), target_b=P(D, 0, -7.6, 3.2), yaw=(-8, 8), pitch=(7, 7), dist=(6.6, 6.0), lens=(26, 26), fstop=3.5)
sh(T.at("but"), T.dur + 0.1, P(E, 0.5, -19.5, 3.0), yaw=(98, 86), pitch=(5, 5), dist=(8.4, 6.8), lens=(24, 24), fstop=3.5)
```

`examples/bridge/sources.md`
```markdown
# sources: Why Soldiers Break Step on Bridges

Every claim in `script.json`, the page that backs it, and what the page says. Checked on the web on 2026-12-05.

| line | claim in the script | source | what the source says |
|---|---|---|---|
| 0, 12 | soldiers are ordered to break step on bridges, because of 1831 | Wikipedia, "Broughton Suspension Bridge" (en.wikipedia.org/wiki/Broughton_Suspension_Bridge) | after the collapse the British Army sent orders that troops should "break step" when crossing a bridge |
| 1 | seventy-four soldiers were marching home across an iron chain bridge | same | on 12 April 1831, 74 men of the 60th Rifle Corps were returning to barracks, marching four abreast over the chain suspension bridge |
| 2, 3, 4 | the bridge bounced in time with their boots; they whistled a tune and stomped to make it bounce more | same | the men felt the bridge vibrate in time with their footsteps; some began whistling a marching tune and stepping in time to make it swing more |
| 6, 7, 8 | one chain was held down by a single badly made bolt, and it snapped | same | a bolt in one of the stay-chains, poorly forged, snapped at the ground anchor |
| 9 | an iron column toppled, one corner dropped into the river, about forty soldiers were thrown off | same | an iron column fell, a corner of the bridge dropped into the river, and around 40 men were thrown into the water or against the chains |
| 10 | the water was only two feet deep, and nobody died | same | the river was about 2 ft deep there; there were no deaths, about 20 injured |
| 13 | a sign on London's Albert Bridge tells all troops to break step | London Remembers, "Albert Bridge - troops" (londonremembers.com); ICE (ice.org.uk) | the signs at each end read "All troops must break step when marching over this bridge" |
| 14 | in 2000 London opened a new footbridge, and it wobbled on day one | Wikipedia, "Millennium Bridge, London" (en.wikipedia.org/wiki/Millennium_Bridge,_London) | it opened on 10 June 2000 and swayed alarmingly as people crossed |
| 15 | ninety thousand people crossed it and fell into step with the sway | same | about 90,000 people crossed on the first day; the cause was "synchronous lateral excitation": people unconsciously matched their steps to the sway, making it worse |
| 16 | two days later it was shut for almost two years | same | it was closed on 12 June 2000 and reopened on 22 February 2002 after dampers were fitted |
| 11 | every bridge has a rhythm it likes to swing at, and men stepping together kept pushing it in time | resonance, as described on both pages above | a structure has a natural frequency; a regular push at that rhythm (marching in step) makes each swing bigger |

**Simplified on purpose:** "every bridge has a rhythm it likes to swing at" is the plain-English version of natural frequency and resonance. Historians still debate how much resonance (versus the bad bolt) caused the 1831 collapse, which is why the script blames the bolt for the snap and the stepping for the yanking.
```
