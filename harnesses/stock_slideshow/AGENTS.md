# AGENTS.md — stock_slideshow

You are generating a stock slideshow video. Never invent facts: the
script stage must ground claims in the packaged sources. Pick one image per
scene keyword from `sources.json` in order; if none, use a procedural card
and mark the scene synthetic. Keep the Ken Burns zoom subtle (1.0→1.08).
The captions must match the narration exactly — no duplicated caption
tracks. Respect the aspect ratio: 9:16 renders at 1080x1920, 16:9 at
1920x1080. Never leave a scene shorter than 0.8s or longer than 4.5s.

When the channel's mode is `stock_slideshow`, this file is your instruction set. Follow it before touching the shared pipeline stages; the harness owns the mode's look, sound and limits.
