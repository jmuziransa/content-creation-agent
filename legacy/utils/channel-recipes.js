const CHANNEL_RECIPES = [
  {
    id: 'faceless-history',
    name: 'Faceless History & Engineering Documentary',
    tagline: 'Cinematic mini-documentaries about forgotten engineering feats and turning points in history.',
    badge: 'High retention',
    style: 'story',
    length: 'medium',
    captionStyle: 'clean-bottom',
    motionEffect: 'kenburns',
    visualMode: 'hybrid',
    suggestedTopics: [
      'Why the Concorde Was Retired Even Though Passengers Loved It',
      'The Forgotten Subway Tunnel Built Beneath New York in Secret',
      'How One Tiny Design Flaw Sank the Most Ambitious Airship Ever Built'
    ],
    strategy: {
      objective: 'Build a trusted faceless documentary channel covering forgotten engineering, architecture, and historical breakthroughs.',
      audience: 'Curious viewers who love Veritasium, Mustard, and Practical Engineering.',
      valueProposition: 'Tightly researched stories told with visual clarity, verified primary sources, and zero filler.',
      contentPillars: ['Forgotten engineering projects', 'Aviation and transit mysteries', 'Industrial turning points', 'Design failures and lessons'],
      cadencePerWeek: 2,
      videosPerRun: 1,
      defaultFormat: 'story',
      defaultLength: 'medium',
      primaryKpi: 'watch_hours',
      targetWindowDays: 28,
      successMetric: 'Hold 55%+ average view duration through chapter transitions with verifiable historical citations.',
      constraints: 'Cite primary archives or historical records for every numerical claim. Avoid clickbait speculation.'
    },
    profileDefaults: {
      brandVoice: 'Authoritative, vivid documentary narrator with tight pacing and clear stakes',
      visualStyle: 'Archival moody documentary photography, dramatic rim lighting, deep slate and amber tones',
      callToAction: 'Subscribe for weekly deep-dives into engineering history and comment which project we should uncover next.'
    }
  },
  {
    id: 'ai-tech-digest',
    name: 'Daily AI & Tech News Digest',
    tagline: 'Fast, no-hype breakdowns of new AI releases, open-source tools, and developer workflows.',
    badge: 'Fast growth',
    style: 'explainer',
    length: 'short',
    captionStyle: 'kinetic-pop',
    motionEffect: 'kenburns',
    visualMode: 'hybrid',
    suggestedTopics: [
      'Local AI Models That Actually Run on a Laptop Without Cloud APIs',
      'What Changed in Open-Source Coding Agents This Week',
      'How Small Teams Replace Five SaaS Tools with One Self-Hosted Stack'
    ],
    strategy: {
      objective: 'Deliver concise, evidence-backed AI and developer tool briefings builders can act on the same day.',
      audience: 'Software engineers, indie hackers, and technical founders tracking AI tooling.',
      valueProposition: 'Skip the hype cycle—real benchmarks, pricing tradeoffs, and practical setup steps in under 5 minutes.',
      contentPillars: ['Open-source AI releases', 'Self-hosted developer tools', 'Model benchmarks and cost breakdowns', 'Practical workflow demos'],
      cadencePerWeek: 3,
      videosPerRun: 1,
      defaultFormat: 'explainer',
      defaultLength: 'short',
      primaryKpi: 'subscribers',
      targetWindowDays: 28,
      successMetric: 'Convert technical viewers into returning subscribers through accurate, reproducible takeaways.',
      constraints: 'Only cite verifiable release notes, official docs, or benchmarks. Never fabricate prices or metrics.'
    },
    profileDefaults: {
      brandVoice: 'Sharp, pragmatic senior engineer explaining tools directly without fluff',
      visualStyle: 'Clean dark-mode tech editorial graphics, subtle neon accents, crisp minimalist compositions',
      callToAction: 'Links to every repo and benchmark are in the description—subscribe for the next briefing.'
    }
  },
  {
    id: 'storytime-shorts',
    name: 'High-Retention Storytime & Hot-Take Shorts',
    tagline: 'Punchy 45-second vertical narratives built for Shorts, TikTok, and Reels with kinetic pop captions.',
    badge: 'Shorts-first',
    style: 'story',
    length: 'short',
    captionStyle: 'kinetic-pop',
    motionEffect: 'kenburns',
    visualMode: 'ai_image_slideshow',
    suggestedTopics: [
      'The 3-Second Mistake That Cost a Startup Its Biggest Enterprise Deal',
      'Why Almost Everyone Misreads the First 10 Seconds of a Pitch',
      'A Simple Negotiation Line That Saved a Freelancer $14,000'
    ],
    strategy: {
      objective: 'Grow rapid top-of-funnel reach with tight 30-to-60-second stories engineered for immediate hooks and rewatches.',
      audience: 'Mobile-first viewers looking for punchy career, startup, and psychology stories.',
      valueProposition: 'One sharp story, one unforgettable lesson, zero wasted seconds.',
      contentPillars: ['Unexpected career lessons', 'Startup turning points', 'Everyday psychology traps', 'Counterintuitive habits'],
      cadencePerWeek: 5,
      videosPerRun: 2,
      defaultFormat: 'story',
      defaultLength: 'short',
      primaryKpi: 'views',
      targetWindowDays: 7,
      successMetric: 'Maximize 3-second hook hold rate and Shorts completion percentage.',
      constraints: 'Open with immediate tension in the first 8 words. Keep every sentence under 14 words for kinetic captions.'
    },
    profileDefaults: {
      brandVoice: 'Conversational, fast-paced storyteller with crisp pauses and memorable punchlines',
      visualStyle: 'High-contrast moody urban storytelling stills, expressive lighting, shallow depth of field',
      callToAction: 'Would you have handled it differently? Drop your take in the comments.'
    }
  },
  {
    id: 'github-repo-explainer',
    name: 'GitHub Repo & Changelog Explainer',
    tagline: 'Turn any open-source repository, release note, or technical blog post into a polished launch video + 3 Shorts.',
    badge: 'DevRel / Founders',
    style: 'tutorial',
    length: 'short',
    captionStyle: 'karaoke-bold',
    motionEffect: 'kenburns',
    visualMode: 'screen_demo',
    suggestedTopics: [
      'How This Open-Source Agent Automates an Entire Content Pipeline Locally',
      'Inside the Architecture of a Self-Hosted Local-First Tool',
      'Release Walkthrough: What Actually Matters in This Version'
    ],
    strategy: {
      objective: 'Transform open-source repositories, technical blog posts, and product launches into clear walkthrough videos and vertical Shorts.',
      audience: 'Developers evaluating open-source projects, DevRel teams, and indie makers.',
      valueProposition: 'Understand what a repo does, why it matters, and how to run it in 3 minutes flat.',
      contentPillars: ['Open-source project spotlights', 'Architecture teardowns', 'Release changelogs', 'Self-hosting quickstarts'],
      cadencePerWeek: 2,
      videosPerRun: 1,
      defaultFormat: 'tutorial',
      defaultLength: 'short',
      primaryKpi: 'engagement',
      targetWindowDays: 28,
      successMetric: 'Drive developer engagement, repo stars, and practical setup adoption.',
      constraints: 'Ground every command, feature, and requirement directly in the repository README or release notes.'
    },
    profileDefaults: {
      brandVoice: 'Clear, enthusiastic builder walking another developer through a cool project',
      visualStyle: 'Sleek developer workspace aesthetics, blueprint diagrams, obsidian and electric-blue palette',
      callToAction: 'Star the repository linked below and subscribe for more open-source deep dives.'
    }
  },
  {
    id: 'quiz-did-you-know',
    name: 'Interactive Quiz & "Did You Know?" Shorts',
    tagline: 'Comment-baiting trivia, science puzzles, and rapid-fire myths that drive high rewatch & comment velocity.',
    badge: 'High comments',
    style: 'list',
    length: 'short',
    captionStyle: 'kinetic-pop',
    motionEffect: 'kenburns',
    visualMode: 'kinetic',
    suggestedTopics: [
      '3 Everyday Physics Puzzles 90% of People Get Wrong',
      'Can You Spot the Real Historical Fact Among These 3 Myths?',
      'Why Airplane Windows Have That Tiny Hole Near the Bottom'
    ],
    strategy: {
      objective: 'Spark curiosity, rewatches, and lively comment discussions with verified rapid-fire science and trivia challenges.',
      audience: 'General-curiosity Shorts and explainer viewers who enjoy testing their instincts.',
      valueProposition: 'Play along in 45 seconds and walk away with a genuinely verified fact.',
      contentPillars: ['Everyday science puzzles', 'Myth vs verified fact', 'Visual brain teasers', 'Surprising world records'],
      cadencePerWeek: 4,
      videosPerRun: 2,
      defaultFormat: 'list',
      defaultLength: 'short',
      primaryKpi: 'engagement',
      targetWindowDays: 7,
      successMetric: 'Drive comment replies and loop rewatches without resorting to false claims.',
      constraints: 'Verify every trivia answer against a reliable scientific or historical reference.'
    },
    profileDefaults: {
      brandVoice: 'Playful, energetic host who sets up a 3-second pause before revealing the answer',
      visualStyle: 'Vibrant high-contrast editorial illustrations, bold studio lighting, crisp focal subjects',
      callToAction: 'How many did you get right? Comment your score before checking the pinned answer.'
    }
  },
  {
    id: 'stickman-explainer',
    name: 'Stickman Psychology & History Explainer',
    tagline: 'Procedural stickman characters explaining psychology, history, and science — 100% code-rendered, $0 cost.',
    badge: '$0 / code-first',
    style: 'explainer',
    length: 'medium',
    captionStyle: 'kinetic-pop',
    motionEffect: 'ffmpeg-kinetic',
    visualMode: 'stickman_code',
    suggestedTopics: [
      'Why Your Brain Rewrites Memories Every Time You Recall Them',
      'The Trick Ancient Diplomats Used to Win Negotiations',
      'How Sleep Deprivation Quietly Sabotages Every Decision You Make'
    ],
    strategy: {
      objective: 'Explain psychology, history, and science with a consistent stickman cast rendered entirely by code.',
      audience: 'Curious Shorts and long-form viewers who love clean animated explainers.',
      valueProposition: 'One consistent character, zero generative video spend, deterministic scenes that can be repaired by editing code.',
      contentPillars: ['Cognitive biases', 'Historical decisions', 'Everyday psychology', 'How-it-works science'],
      cadencePerWeek: 3,
      videosPerRun: 1,
      defaultFormat: 'explainer',
      defaultLength: 'medium',
      primaryKpi: 'watch_hours',
      targetWindowDays: 28,
      successMetric: 'Hold 50%+ average view duration with character-driven storytelling.',
      constraints: 'Character bible consistency required across scenes; stickman renders must be deterministic.'
    },
    profileDefaults: {
      brandVoice: 'Friendly narrator explaining one surprising idea with a light running joke',
      visualStyle: 'Stickman classic: bean-head narrator, bold outlines, flat accent colors',
      callToAction: 'Subscribe and comment the next question the stickman should answer.'
    }
  },
  {
    id: 'satisfying-process',
    name: 'Satisfying Process & Restoration Shorts',
    tagline: 'Non-narrative process footage with loop detection and peak-moment Shorts cutting.',
    badge: 'Watch-time machine',
    style: 'list',
    length: 'short',
    captionStyle: 'clean-bottom',
    motionEffect: 'kenburns',
    visualMode: 'satisfying_process',
    suggestedTopics: [
      'Restoring a Rusted 100-Year-Old Hand Plane in 60 Seconds',
      'Pressure-Washing a Decade of Grime Off a Backyard Patio',
      'Epoxy River Table Pour From Start to Mirror Finish'
    ],
    strategy: {
      objective: 'Capture long watch sessions with hypnotic process and restoration footage.',
      audience: 'ASMR-adjacent and oddly-satisfying viewers watching on loop.',
      valueProposition: 'Honest transformation arcs with seamless loops and minimal text overlay.',
      contentPillars: ['Restoration', 'Cleaning reveals', 'Craftsmanship pours', 'Timelapse builds'],
      cadencePerWeek: 4,
      videosPerRun: 3,
      defaultFormat: 'list',
      defaultLength: 'short',
      primaryKpi: 'watch_hours',
      targetWindowDays: 28,
      successMetric: 'Drive average view duration above 80% via loop-friendly pacing.',
      constraints: 'Loop seam quality must pass the PSNR seam check; captions minimal; no fabricated before/after states.'
    },
    profileDefaults: {
      brandVoice: 'Sparse, calm captions; let the process speak',
      visualStyle: 'Satisfying clean: bright workshop lighting, high-contrast transformations',
      callToAction: 'Loop it again — and subscribe for the next restoration.'
    }
  },
  {
    id: 'ambient-loop',
    name: 'Ambient / Lo-fi Sleep & Study Channel',
    tagline: 'Seamless looping ambient visuals with audio beds for sleep, study, and focus.',
    badge: 'Long sessions',
    style: 'list',
    length: 'long',
    captionStyle: 'classic-srt',
    motionEffect: 'kenburns',
    visualMode: 'ambient_loop',
    suggestedTopics: [
      'Rain on a Cabin Porch — 3-Hour Seamless Loop for Sleep',
      'Cozy Fireplace Ambience With Distant Thunder',
      'Lo-fi Study Rooftop at Dusk, Endless Loop'
    ],
    strategy: {
      objective: 'Monetize via long watch sessions with high-quality seamless loop content.',
      audience: 'Students, remote workers, and sleep-focused viewers.',
      valueProposition: 'Truly seamless loops (cross-fade + seam-score validated), no mid-loop flashes.',
      contentPillars: ['Rain and storm loops', 'Fireplace and cozy scenes', 'Study beats', 'Nature ambience'],
      cadencePerWeek: 2,
      videosPerRun: 1,
      defaultFormat: 'list',
      defaultLength: 'long',
      primaryKpi: 'watch_hours',
      targetWindowDays: 28,
      successMetric: 'Sustain multi-hour average watch sessions per viewer.',
      constraints: 'Loop seam must pass validation before publish; no voice narration by default; disclose loop length honestly.'
    },
    profileDefaults: {
      brandVoice: 'No narration; optional gentle title cards',
      visualStyle: 'Calm, muted palettes; slow or static camera; zero harsh cuts',
      callToAction: 'Leave it playing — subscribe for more loops.'
    }
  },
  {
    id: 'paper-explainer',
    name: 'Paper-to-Explainer Research Digest',
    tagline: '3Blue1Brown-style math and paper explainers rendered with programmatic animation and local TTS.',
    badge: '$0 academic',
    style: 'explainer',
    length: 'medium',
    captionStyle: 'clean-bottom',
    motionEffect: 'kenburns',
    visualMode: 'paper_explainer',
    suggestedTopics: [
      'The One-Line Proof of the AM-GM Inequality',
      'What a New Attention Mechanism Actually Changes',
      'Why Gradient Descent Follows the Negative Gradient: A Visual Walkthrough'
    ],
    strategy: {
      objective: 'Turn papers and mathematical concepts into trustworthy visual explainers.',
      audience: 'Students, researchers, and curious technical viewers.',
      valueProposition: 'Precise programmatic animation with honest derivations and local narration.',
      contentPillars: ['Classic proofs visualized', 'ML paper walkthroughs', 'Algorithm intuitions', 'Statistical pitfalls'],
      cadencePerWeek: 1,
      videosPerRun: 1,
      defaultFormat: 'explainer',
      defaultLength: 'medium',
      primaryKpi: 'watch_hours',
      targetWindowDays: 28,
      successMetric: 'Build a durable back-catalog of evergreen explainers with high per-video watch time.',
      constraints: 'Every derivation step must be on-screen and correct; cite the paper or theorem for each claim; scenes are deterministic code.'
    },
    profileDefaults: {
      brandVoice: 'Measured, precise educator walking through each step',
      visualStyle: 'Academic clean: dark background, accent highlights, formula-centered framing',
      callToAction: 'Subscribe for the next visual walkthrough; suggest a paper in the comments.'
    }
  }
];

function listRecipes() {
  return CHANNEL_RECIPES.map(recipe => ({ ...recipe }));
}

function getRecipe(recipeId) {
  if (!recipeId) return null;
  const normalized = String(recipeId).trim().toLowerCase();
  return CHANNEL_RECIPES.find(recipe => recipe.id === normalized) || null;
}

function applyRecipeToGeneration(recipeId, overrides = {}) {
  const recipe = getRecipe(recipeId);
  if (!recipe) {
    throw new Error(`Unknown channel recipe: ${recipeId}`);
  }
  return {
    topic: overrides.topic || recipe.suggestedTopics[0],
    style: overrides.style || recipe.style,
    length: overrides.length || recipe.length,
    captionStyle: overrides.captionStyle || recipe.captionStyle,
    motionEffect: overrides.motionEffect || recipe.motionEffect,
    recipeId: recipe.id,
    strategyContext: {
      ...(overrides.strategyContext || {}),
      recipeId: recipe.id,
      recipeName: recipe.name,
      objective: recipe.strategy.objective,
      audience: recipe.strategy.audience,
      valueProposition: recipe.strategy.valueProposition,
      constraints: recipe.strategy.constraints,
      brandVoice: recipe.profileDefaults.brandVoice,
      visualStyle: recipe.profileDefaults.visualStyle,
      captionStyle: overrides.captionStyle || recipe.captionStyle
    }
  };
}

function applyRecipeToStrategy(recipeId, overrides = {}) {
  const recipe = getRecipe(recipeId);
  if (!recipe) {
    throw new Error(`Unknown channel recipe: ${recipeId}`);
  }
  return {
    ...recipe.strategy,
    ...overrides,
    contentPillars: overrides.contentPillars || recipe.strategy.contentPillars
  };
}

module.exports = {
  CHANNEL_RECIPES,
  listRecipes,
  getRecipe,
  applyRecipeToGeneration,
  applyRecipeToStrategy
};
