// Text provider adapters (plan §6.1): complete({ messages, model, maxTokens, json }).
// The `template` provider is the honest $0 path — a deterministic
// story-skeleton writer with zero API keys. Keyed providers use
// OpenAI-compatible or Gemini endpoints built per resolution (plan §6.2).

const TIMEOUT_MS = 60_000;

async function fetchJson(url, opts) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...opts, signal: ac.signal });
    const body = await res.text();
    if (!res.ok) throw new Error(`${res.status}: ${body.slice(0, 200)}`);
    return JSON.parse(body);
  } finally { clearTimeout(t); }
}

// ── OpenAI-compatible chat (openai, openrouter, deepseek, moonshot, glm,
// ollama, local_compatible, custom endpoints) ─────────────────────────
function openaiCompatible({ baseUrl, secret, model, defaultModel }) {
  const base = (baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const m = model || defaultModel;
  return {
    id: 'openai_compatible',
    async complete({ messages, maxTokens = 2048, json = false, temperature = 0.7 }) {
      const body = {
        model: m,
        messages,
        max_tokens: maxTokens,
        temperature
      };
      if (json) body.response_format = { type: 'json_object' };
      const out = await fetchJson(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
        body: JSON.stringify(body)
      });
      const text = out.choices?.[0]?.message?.content || '';
      return { text, usage: { in: out.usage?.prompt_tokens || 0, out: out.usage?.completion_tokens || 0 } };
    }
  };
}

const OPENAI_COMPATIBLE_DEFAULTS = {
  openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  deepseek: { base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  moonshot: { base: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  glm: { base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
  ollama: { base: 'http://127.0.0.1:11434/v1', model: 'llama3.3' },
  local_compatible: { base: 'http://127.0.0.1:1234/v1', model: 'local-model' }
};

// ── Gemini ─────────────────────────────────────────────────────────────
function geminiAdapter({ secret, model }) {
  const m = model || 'gemini-2.0-flash';
  return {
    id: 'gemini',
    async complete({ messages, maxTokens = 2048, json = false }) {
      // convert to Gemini contents
      const contents = messages
        .filter(msg => msg.role !== 'system')
        .map(msg => ({ role: msg.role === 'assistant' ? 'model' : 'user', parts: [{ text: msg.content }] }));
      const system = messages.find(msg => msg.role === 'system');
      const out = await fetchJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(secret)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            contents,
            ...(system ? { systemInstruction: { parts: [{ text: system.content }] } } : {}),
            generationConfig: {
              maxOutputTokens: maxTokens,
              ...(json ? { responseMimeType: 'application/json' } : {})
            }
          })
        }
      );
      const text = (out.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
      return { text, usage: { in: out.usageMetadata?.promptTokenCount || 0, out: out.usageMetadata?.candidatesTokenCount || 0 } };
    }
  };
}

// ── Template: the deterministic $0 script writer ───────────────────────
// Implements the stickman/RicksClips story skeleton: hook → context →
// escalation → "wait…?" beat → twist → analogy → callback ending, plus the
// hit title patterns. Output is real (it actually writes the script) and
// labeled template-grade by the caller.
function templateAdapter({ logger: _logger } = {}) {
  return {
    id: 'template',
    async complete({ messages }) {
      const last = messages[messages.length - 1]?.content || '';
      const req = parsePromptJson(last);
      const topic = (req?.topic || last || 'a curious topic').toString().slice(0, 200);
      const brief = (req?.brief || '').toString().slice(0, 600);
      const format = req?.format || 'short';
      const duration = req?.durationSeconds || (format === 'short' ? 50 : 420);
      const script = writeTemplateScript({ topic, brief, format, durationSeconds: duration });
      return { text: JSON.stringify(script), usage: { in: 0, out: 0 }, template: true };
    }
  };
}

function parsePromptJson(raw) {
  try { return JSON.parse(raw); } catch { /* fall through */ }
  // tolerate prose around the JSON payload (registry prompts may append notes)
  const m = String(raw).match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { return null; } }
  return null;
}

const TITLE_PATTERNS = [
  t => `The ${t} That Nobody Expected`,
  t => `Why ${t} Doesn't Work The Way You Think`,
  t => `What ${t} Actually Costs`,
  t => `The One Rule Behind ${t}`,
  t => `How ${t} Really Works`
];

const HOOKS = [
  t => `Everyone gets ${t.toLowerCase()} wrong — and the real story is better.`,
  t => `${t} sounds simple. It never is.`,
  t => `Here is the strange truth about ${t.toLowerCase()} nobody tells you.`
];

function writeTemplateScript({ topic, brief = '', format, durationSeconds }) {
  const seed = [...topic].reduce((a, c) => a + c.charCodeAt(0), 0);
  const title = brief
    ? `${topic}`.slice(0, 90)
    : TITLE_PATTERNS[seed % TITLE_PATTERNS.length](topic);
  const hook = HOOKS[seed % HOOKS.length](topic);
  // When a brief/description is provided it steers the middle beats: the
  // template writer treats it as the source material to cover faithfully.
  const focus = brief ? brief.replace(/\s+/g, ' ').trim().slice(0, 220) : null;
  const beats = focus ? [
    { kind: 'hook', narration: hook, on_screen: topic.toUpperCase() },
    { kind: 'scene', narration: `Here is exactly what you need to know about ${topic.toLowerCase()} — starting from the brief.`, on_screen: 'THE BRIEF' },
    { kind: 'scene', narration: `First: ${focus.split(/[.!?]/)[0] || focus}. That single sentence decides how everything else fits together.`, on_screen: 'POINT ONE' },
    { kind: 'scene', narration: `Next: ${(focus.split(/[.!?]/)[1] || 'the follow-up detail').trim()}. Notice how each part builds on the last one instead of replacing it.`, on_screen: 'POINT TWO' },
    { kind: 'scene', narration: `And then the pattern breaks: one detail in this story does not line up — and that detail is the whole point.`, on_screen: 'THE EXCEPTION' },
    { kind: 'scene', narration: `Wait — if that is true, why does nobody mention it? Because the obvious version is easier to repeat. Hold that thought for the twist.`, on_screen: 'WAIT… WHY?' },
    { kind: 'scene', narration: `The twist: the obvious answer was never designed to be right. It was designed to be memorable. And memorable beats accurate — every single time.`, on_screen: 'THE TWIST' },
    { kind: 'scene', narration: `Think of it like a shortcut everyone walks past: it only works because nobody checks where it leads.`, on_screen: 'THE ANALOGY' },
    { kind: 'scene', narration: `So next time ${topic.toLowerCase()} comes up, look for the detail that does not line up. That is where the real story lives.`, on_screen: 'THE POINT' }
  ] : [
    { kind: 'hook', narration: hook, on_screen: topic.toUpperCase() },
    { kind: 'scene', narration: `You see, ${topic} looks ordinary from the outside. But the moment you look closer, three details refuse to line up.`, on_screen: 'THE SETUP' },
    { kind: 'scene', narration: `The first detail is how it started. Every version of this story begins the same way: someone trusted the obvious answer.`, on_screen: 'WHERE IT BEGAN' },
    { kind: 'scene', narration: `Then the pattern breaks. One small exception shows up, gets ignored, and quietly changes everything that follows.`, on_screen: 'THE EXCEPTION' },
    { kind: 'scene', narration: `And here is where it escalates. What started as one exception becomes a trend, then a rule, then the whole game.`, on_screen: 'ESCALATION' },
    { kind: 'scene', narration: `Wait — if that is true, why does everyone still teach the old version? Hold that thought, because the answer is the twist.`, on_screen: 'WAIT… WHY?' },
    { kind: 'scene', narration: `The twist: the obvious answer was never designed to be right. It was designed to be memorable. And memorable beats accurate — every single time.`, on_screen: 'THE TWIST' },
    { kind: 'scene', narration: `Think of it like a shortcut everyone walks past: it only works because nobody checks where it leads.`, on_screen: 'THE ANALOGY' },
    { kind: 'scene', narration: `So next time ${topic.toLowerCase()} comes up, look for the detail that does not line up. That is where the real story lives.`, on_screen: 'THE POINT' }
  ];
  // Assemble by real speech pacing: Edge-TTS reads ≈2.2 words/second, so
  // each beat's duration comes from its word count — the summed script
  // then lands inside the requested duration instead of overshooting it.
  const est = b => Math.max(3, Math.round(String(b.narration || '').split(/\s+/).filter(Boolean).length / 1.5));
  const scenes = [];
  let total = 0;
  for (const b of beats) {
    const d = est(b);
    if (total + d > durationSeconds && scenes.length >= 4) break;
    scenes.push({ idx: scenes.length, ...b, duration_seconds: d });
    total += d;
  }
  const claims = [
    { claim: `Public understanding of ${topic} commonly lags behind current practice.`, type: 'context' },
    { claim: `The narrative around ${topic} favors memorable simplifications over precise ones.`, type: 'interpretation' },
    ...(focus ? [{ claim: `The brief states: ${focus.slice(0, 120)}`, type: 'context' }] : [])
  ];
  return {
    title,
    hook,
    format,
    scenes,
    claims,
    cta: `Follow for the part nobody explains.`,
    templateGrade: true
  };
}

// ── Factory ─────────────────────────────────────────────────────────────
export function createTextAdapter({ providerId, secret, model, baseUrl, _extra = {}, logger }) {
  switch (providerId) {
    case 'template':
      return templateAdapter({ logger });
    case 'gemini':
      if (!secret) throw new Error('gemini text provider requires an API key');
      return geminiAdapter({ secret, model });
    default: {
      const d = OPENAI_COMPATIBLE_DEFAULTS[providerId] || { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' };
      if (providerId !== 'ollama' && providerId !== 'local_compatible' && !secret) {
        throw new Error(`${providerId} text provider requires an API key`);
      }
      return openaiCompatible({ baseUrl: baseUrl || d.base, secret: secret || 'ollama', model, defaultModel: d.model });
    }
  }
}
