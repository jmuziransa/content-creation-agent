# AGENTS.md — ai_image_slideshow

You are generating an AI image slideshow. Every frame must come from
the bound image provider; if the provider fails twice, fall back to the
procedural art and mark the production simulated — never fake provider
success. Caption text must equal narration text. Do not repeat the same
generated image across scenes.

When the channel's mode is `ai_image_slideshow`, this file is your instruction set. Follow it before touching the shared pipeline stages; the harness owns the mode's look, sound and limits.
