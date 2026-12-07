// Provider catalog: every known provider per capability, with the metadata
// the registry and UI need. `stockOnly` marks image providers usable in
// stock-only modes; `free` marks zero-cost paths.

export const PROVIDER_CATALOG = {
  text: [
    { id: 'template', label: 'Local Script Templates', free: true, description: 'Deterministic story-skeleton script writer that runs with zero API keys. Real output, marked template-grade.' },
    { id: 'openai', label: 'OpenAI', free: false, description: 'GPT models via the OpenAI API.' },
    { id: 'gemini', label: 'Google Gemini', free: false, description: 'Gemini models — has a generous free tier.' },
    { id: 'openrouter', label: 'OpenRouter', free: false, description: '400+ models behind one API key.' },
    { id: 'deepseek', label: 'DeepSeek', free: false, description: 'DeepSeek chat models.' },
    { id: 'moonshot', label: 'Kimi (Moonshot)', free: false, description: 'Kimi chat models.' },
    { id: 'glm', label: 'GLM (Z.ai)', free: false, description: 'GLM chat models.' },
    { id: 'ollama', label: 'Ollama (local)', free: true, description: '100% local LLMs (llama3.3, qwen2.5...).' },
    { id: 'local_compatible', label: 'Local OpenAI-compatible', free: true, description: 'LM Studio / vLLM / any OpenAI-compatible endpoint.' }
  ],
  tts: [
    { id: 'edge_tts', label: 'Edge-TTS', free: true, description: 'Free neural voices via Microsoft Edge TTS (requires the edge-tts Python package).' },
    { id: 'kokoro', label: 'Kokoro / local TTS', free: true, description: 'Local OpenAI-compatible TTS server.' },
    { id: 'elevenlabs', label: 'ElevenLabs', free: false, description: 'Studio-grade voices.' },
    { id: 'openai_tts', label: 'OpenAI TTS', free: false, description: 'gpt-4o-mini-tts and friends.' },
    { id: 'gemini_tts', label: 'Gemini TTS', free: false, description: 'Gemini text-to-speech.' },
    { id: 'azure_tts', label: 'Azure Speech', free: false, description: 'Microsoft Cognitive Services Speech.' }
  ],
  image: [
    { id: 'openverse', label: 'Openverse (stock, keyless)', free: true, stockOnly: true, description: 'Free internet image search — real photos per scene, no API key.' },
    { id: 'pexels', label: 'Pexels (stock)', free: true, stockOnly: true, description: 'Free stock photos & footage.' },
    { id: 'pixabay', label: 'Pixabay (stock)', free: true, stockOnly: true, description: 'Free stock photos.' },
    { id: 'openai_image', label: 'OpenAI Images', free: false, description: 'GPT image generation.' },
    { id: 'gemini_image', label: 'Gemini Images', free: false, description: 'Gemini image generation.' }
  ],
  video: [
    { id: 'seedance', label: 'Seedance (Replicate)', free: false, description: 'ByteDance Seedance via Replicate.' },
    { id: 'minimax', label: 'MiniMax H3', free: false, description: 'MiniMax video generation.' },
    { id: 'gemini_video', label: 'Gemini Omni video', free: false, description: 'Short Gemini Omni clips.' },
    { id: 'kling', label: 'Kling', free: false, description: 'Kuaishou Kling video.' },
    { id: 'wan', label: 'Alibaba Wan', free: false, description: 'Wan video via DashScope.' }
  ],
  music: [
    { id: 'local_procedural', label: 'Local procedural music', free: true, stockOnly: true, description: 'Generated ambient beds — zero licenses, zero keys.' },
    { id: 'uploaded', label: 'Uploaded track', free: true, stockOnly: true, description: 'Your own royalty-free track in the channel library.' }
  ],
  render: [
    { id: 'ffmpeg', label: 'FFmpeg', free: true, description: 'Built-in render engine.' },
    { id: 'svg', label: 'SVG rasterizer', free: true, description: 'Built-in for stickman/kinetic rendering.' }
  ]
};

const byId = cap => new Map(PROVIDER_CATALOG[cap].map(p => [p.id, p]));

export function providerMeta(capability, providerId) {
  return (byId(capability) || new Map()).get(providerId) || null;
}

export function isFreeProvider(capability, providerId) {
  const meta = providerMeta(capability, providerId);
  return Boolean(meta?.free);
}

export function isStockOnlyProvider(capability, providerId) {
  const meta = providerMeta(capability, providerId);
  return Boolean(meta?.stockOnly);
}
