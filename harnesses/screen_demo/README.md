# Screen Demo — recorded browser walkthroughs

Real browser automation walkthroughs with overlays (user spec: this must
be functionable). Playwright drives a real browser through the steps the
script describes, the screen is recorded, and cursor/keystroke overlays +
keystroke sound effects make it readable.

## Pipeline stages
`plan → script → packaging → voice → scene_plan → screen_record → concat → captions → finalize → qa`

`screen_record` runs the scripted steps in headful-ish headless chromium
(playwright-core, already a dependency), captures the screencast at the
format's aspect ratio, then `concat` normalizes it to the target resolution
with the narration on top. TTS optional for this mode.

