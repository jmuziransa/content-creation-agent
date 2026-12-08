# Proof: what was run, and what it showed

## 1. The worked example ("Why Soldiers Break Step on Bridges")
- Full render: 1,921 frames at 1080x1920 in 48.8 min on an RTX 3070 (about 1.5 s a frame), headless. The scene builds in 11 s (11,793 objects).
- `finish.py` then `check.py`:
  - 64.03 s long; Kokoro `am_liam+am_puck`, 238 words at 224 wpm;
  - the first word at 0.00 s and the voice ends at 63.69 s;
  - -13.9 LUFS with a true peak of -1.1 dBFS;
  - 32 hard cuts, the longest shot 4.0 s, no frozen stretch.
- **One FAIL is still open:** a single-frame flash at 7.53 s, where the camera clips through something for one frame in the marching shot. The fix is to nudge that shot's camera in `scene.py` and re-render frames 210 to 240.
- Every fact is in `examples/bridge/sources.md`.
- This render was made before the kit fixes in section 3. Re-rendering it with this kit gives very nearly the same video: walls now show brick courses, and characters set to `face=-1` are now mirrored.

## 2. Fresh run: a new Claude Code agent, an empty folder, this guide only
The agent was told "pick your own true story" and was not allowed to look at any other file.
- **Story:** "The Shoemaker Who Robbed a Town Hall" (the Captain of Köpenick, 1906). Facts were checked on the web into `story/sources.md`.
- **Result: PASS.** A finished 62.67 s Short with 41 shots, nine sets and 98 character instances. `check.py` passes:
  - -13.9 LUFS, true peak -1.3 dBFS;
  - 227 words at 219 wpm;
  - 42 hard cuts, the longest shot 2.6 s, no frozen stretch.
- **Times:**

| step | time |
|---|---|
| setup | about 2 min of work (the smoke stills then waited 46 min for a GPU shared with another render) |
| story, script, cast, voice | 10 min |
| scene | 34 min |
| stills loop | 17 min, 5 rounds |
| full render | 49 min for 1,880 frames |
| fixes, finish, check | 8 min |

- **What broke**, all fixed in this version of the kit:
  1. `face=-1` never mirrored anyone, because the camera-facing constraint dropped the negative scale. The mirror now sits on a child object.
  2. Brick and stone showed vertical stripes on walls. The brick pattern is now projected per face, so walls show courses.
  3. `check.py` failed the loudness (-15.6 LUFS), because the voice peaks high. `finish.py` now limits the peaks, measures, and normalizes in a second pass, which lands on -14.
- **Guide gaps it found, now written into the guide:**
  - re-rendering with `--frames` needs the old frames deleted first;
  - check stills just after cuts and inside fast moves, not only the middle of each shot.
- **Still open, from its notes:**
  - the cast line-up shows only the first 14 people;
  - the `beard` reads as a grey patch at phone size;
  - voice.py adjusts the speed with no cap.

## 3. Not done yet
- **The blind rating** (8 rows, GOOD at 60/80 with every row 7+) has not been run on the example, the fresh run or the reference Shorts yet. `gate/make_gate.py` sets it up.
- **A second fresh run** (the worked example re-rendered from an unpacked guide) has not been run.
