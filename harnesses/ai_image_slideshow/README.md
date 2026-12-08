# AI-Image Slideshow — every frame is generated

AI-generated stills with motion. Paid image providers only (or offline
procedural art, labeled synthetic).

## Pipeline stages
`plan → script → packaging → voice → scene_plan → image_gen → kenburns → concat → captions → finalize → qa`

## Rules
- The image provider must be bound and PAID class (this mode's costProfile
  is low-medium). `$0` mode channels: it falls back to procedural art and
  the production is marked `simulated` → blocked from publish.
- Provenance: every generated frame is recorded; disclosure auto-labels.

