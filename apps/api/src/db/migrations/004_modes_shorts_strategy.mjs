export const name = 'modes_consolidation_shorts_strategy';

// The 8-mode consolidation (user call) + the shorts strategy fields:
// 1. Old mode ids on channels → their surviving mode.
// 2. channel_formats.shorts_hook — long-form rows can generate their own
//    hook shorts (a short that summarizes the long video and leaves the
//    viewer in suspense to click over).
// 3. channel_formats.caption_style → always 'auto' (caption styling is
//    decided by the engine, not the format row).
// 4. Expanded niche presets (real multi-niche list + custom stays).

export async function up({ sql }) {
  // 1. mode consolidation on existing channels
  const remap = {
    hybrid: 'stock_slideshow',
    ai_video: 'b_roll',
    stickman_code: 'stickman',
    stickman_hybrid: 'stickman',
    satisfying_process: 'b_roll',
    ambient_loop: 'stock_slideshow',
    paper_explainer: 'programmatic'
  };
  for (const [from, to] of Object.entries(remap)) {
    await sql`UPDATE channels SET mode_id = ${to} WHERE mode_id = ${from}`;
  }

  // 2. shorts strategy: long-form rows can ask for hook shorts
  await sql`ALTER TABLE channel_formats ADD COLUMN IF NOT EXISTS shorts_hook BOOLEAN NOT NULL DEFAULT FALSE`;

  // 3. caption styling is engine-owned now
  await sql`UPDATE channel_formats SET caption_style = 'auto' WHERE caption_style IS DISTINCT FROM 'auto'`;

  // 4. expanded niche presets (multi-niche list, per user call)
  const niches = [
    ['technology', 'Technology', 'Consumer tech, software, AI and gadgets', 'stock_slideshow', '["Tools", "AI", "Hardware"]', '["Why your phone battery lies to you", "How AI actually steals jobs"]'],
    ['ai-news', 'AI & Futurism', 'Model releases, automation, what comes next', 'kinetic', '["Models", "Automation", "Society"]', '["The trick that made models 10x cheaper", "Jobs AI replaces first"]'],
    ['fashion', 'Fashion & Style', 'Trends, history of clothing, style science', 'stock_slideshow', '["Trends", "History", "Design"]', '["Why jeans always come back", "The science of color matching"]'],
    ['finance', 'Personal Finance', 'Money psychology, saving, investing basics', 'kinetic', '["Saving", "Bias", "Investing"]', '["The lottery tax on hope", "Why you buy stuff you hate"]'],
    ['business', 'Business & Startups', 'Company stories, strategy, failures', 'stock_slideshow', '["Strategy", "Failure", "Growth"]', '["Why IKEA designed a fake price", "The store that pays you to leave"]'],
    ['history', 'History', 'Counterfactual and untold history', 'stickman', '["Empires", "What if", "Turning points"]', '["What if Rome found the printing press", "The battle nobody studied"]'],
    ['geography', 'Geography & Maps', 'Countries, borders, map stories', 'animations', '["Borders", "Maps", "Wonders"]', '["Why this border zigzags", "The country inside a country"]'],
    ['science', 'Science & Space', 'Physics, space, big questions', 'animations', '["Space", "Physics", "Life"]', '["The last star in the universe", "Why light has no time"]'],
    ['psychology', 'Psychology', 'Brain quirks, behavior, manipulation tactics', 'kinetic', '["Bias", "Persuasion", "Habits"]', '["The trick stores play on you", "Why your brain hates saving"]'],
    ['health', 'Health & Fitness', 'Body science, myths, training', 'stock_slideshow', '["Myths", "Training", "Nutrition"]', '["The supplement industry lie", "Why sleep beats exercise"]'],
    ['gaming', 'Gaming', 'Game design, esports, gaming history', 'stock_slideshow', '["Design", "Esports", "Culture"]', '["The level nobody could beat", "Why devs hide the ending"]'],
    ['sports', 'Sports', 'Athletics, tactics, legendary moments', 'b_roll', '["Tactics", "Moments", "Records"]', '["The goal that broke physics", "Why marathoners hit the wall"]'],
    ['education', 'Education & Study', 'Learning science, memory, school truths', 'kinetic', '["Memory", "Focus", "Study"]', '["The 50-minute focus trick", "Why cramming feels like learning"]'],
    ['true-crime', 'True Crime & Mystery', 'Solved, unsolved, and strange cases', 'stickman', '["Cases", "Heists", "Mysteries"]', '["The heist that made no money", "The witness who drew the killer"]'],
    ['luxury', 'Luxury & Wealth', 'How the rich live, spend, and flex', 'b_roll', '["Spending", "Collections", "Flexes"]', '["Why billionaires buy yachts", "The watch that beats inflation"]'],
    ['travel', 'Travel & Culture', 'Places, customs, hidden worlds', 'b_roll', '["Places", "Customs", "Hidden"]', '["The town that banned cars", "Why this airport lands backwards"]'],
    ['cars', 'Cars & Engineering', 'Machines, design, speed', 'b_roll', ["Design", "Speed", "Engineering"], '["Why F1 brakes glow", "The engine that never sold"]'],
    ['food', 'Food & Cooking', 'Recipes, food science, origins', 'stock_slideshow', '["Origins", "Science", "Recipes"]', '["The fruit that fooled an empire", "Why salt makes everything better"]'],
    ['deep-dives', 'Engineering Deep Dives', 'Long-form explainers on systems', 'stock_slideshow', '["Infrastructure", "Failures"]', '["Why perfect railroads don\'t work", "The grid\'s hidden backup"]'],
    ['money-curiosities', 'Money Curiosities', 'Strange economics and market stories', 'kinetic', '["Markets", "Curiosities"]', '["The stamp that funded a war", "Why negative rates existed"]'],
    ['what-if', 'What If', 'Counterfactual questions with a cast', 'stickman', '["History", "Physics", "What if"]', '["What if Rome found oil", "What if the moon split"]']
  ];
  for (const [id, label, description, mode, pillars, examples] of niches) {
    const pillarsJson = typeof pillars === 'string' ? pillars : JSON.stringify(pillars);
    const examplesJson = typeof examples === 'string' ? examples : JSON.stringify(examples);
    await sql`
      INSERT INTO niches (id, label, description, default_mode, default_pillars, example_topics)
      VALUES (${id}, ${label}, ${description}, ${mode}, ${pillarsJson}, ${examplesJson})
      ON CONFLICT (id) DO UPDATE SET
        label = EXCLUDED.label,
        description = EXCLUDED.description,
        default_mode = EXCLUDED.default_mode
    `;
  }
}
