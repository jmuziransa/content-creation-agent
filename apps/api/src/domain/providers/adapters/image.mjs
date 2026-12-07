import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from '../../../engines/ffmpeg.mjs';

// Image providers (plan §6.1): generate({ prompt, size }) for AI images,
// stock({ query, perPage }) for stock-only image modes. Every result
// carries its license for the provenance gate.

async function fetchUrl(url, opts) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 20_000);
  try { return await fetch(url, { ...opts, signal: ac.signal }); }
  finally { clearTimeout(t); }
}

function pickLandscapeOrientation(ratio) {
  const landscape = ratio === '16:9';
  return landscape ? 'landscape' : 'portrait';
}

// ── Pexels stock ───────────────────────────────────────────────────────
function pexels({ secret }) {
  return {
    id: 'pexels',
    stockOnly: true,
    async stock({ query, ratio = '16:9', outDir, page = 1 }) {
      ensureDir(outDir);
      const res = await fetchUrl(`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=5&orientation=${pickLandscapeOrientation(ratio)}&page=${page}`, {
        headers: { authorization: secret }
      });
      if (!res.ok) throw new Error(`pexels ${res.status}`);
      const data = await res.json();
      const hits = (data.photos || []).map(p => ({
        url: p.src?.large || p.src?.original,
        alt: p.alt || query,
        photographer: p.photographer,
        pexelsUrl: p.url
      }));
      const downloaded = [];
      for (const hit of hits.slice(0, 3)) {
        const r = await fetchUrl(hit.url);
        const buf = Buffer.from(await r.arrayBuffer());
        const out = path.join(outDir, `pexels_${Date.now()}_${downloaded.length}.jpg`);
        fs.writeFileSync(out, buf);
        downloaded.push({ path: out, license: 'Pexels License (free)', credit: hit.photographer, source: hit.pexelsUrl, alt: hit.alt });
      }
      return downloaded;
    }
  };
}

// ── Pixabay stock ───────────────────────────────────────────────────────
function pixabay({ secret }) {
  return {
    id: 'pixabay',
    stockOnly: true,
    async stock({ query, ratio = '16:9', outDir, page = 1 }) {
      ensureDir(outDir);
      const orient = ratio === '16:9' ? 'all' : 'vertical';
      const res = await fetchUrl(`https://pixabay.com/api/?key=${encodeURIComponent(secret)}&q=${encodeURIComponent(query)}&per_page=5&image_type=photo&orientation=${orient}&page=${page}`);
      if (!res.ok) throw new Error(`pixabay ${res.status}`);
      const data = await res.json();
      const hits = (data.hits || []).map(h => ({
        url: h.largeImageURL || h.webformatURL,
        tags: h.tags,
        pixabayId: h.id
      }));
      const downloaded = [];
      for (const hit of hits.slice(0, 3)) {
        const r = await fetchUrl(hit.url);
        const buf = Buffer.from(await r.arrayBuffer());
        const out = path.join(outDir, `pixabay_${Date.now()}_${downloaded.length}.jpg`);
        fs.writeFileSync(out, buf);
        downloaded.push({ path: out, license: 'Pixabay Content License (free)', credit: 'Pixabay contributor', source: `https://pixabay.com/photos/${hit.pixabayId}/`, alt: hit.tags });
      }
      return downloaded;
    }
  };
}

// ── OpenAI images ───────────────────────────────────────────────────────
function openaiImage({ secret, model }) {
  return {
    id: 'openai_image',
    async generate({ prompt, outDir }) {
      ensureDir(outDir);
      const res = await fetchUrl('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: model || 'gpt-image-1', prompt: String(prompt).slice(0, 1000), n: 1, size: '1024x1536' })
      });
      if (!res.ok) throw new Error(`openai image ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      const b64 = data.data?.[0]?.b64_json;
      const url = data.data?.[0]?.url;
      const out = path.join(outDir, `openai_${Date.now()}.png`);
      if (b64) fs.writeFileSync(out, Buffer.from(b64, 'base64'));
      else if (url) {
        const r = await fetchUrl(url);
        fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
      } else throw new Error('openai image returned no data');
      return { path: out, license: 'OpenAI generated image (synthetic)', credit: null, source: 'openai', synthetic: true };
    }
  };
}

// ── Gemini images ───────────────────────────────────────────────────────
function geminiImage({ secret, model }) {
  return {
    id: 'gemini_image',
    async generate({ prompt, outDir }) {
      ensureDir(outDir);
      const m = model || 'gemini-2.0-flash-exp-image-generation';
      const res = await fetchUrl(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(secret)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: String(prompt).slice(0, 1000) }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
        })
      });
      if (!res.ok) throw new Error(`gemini image ${res.status}`);
      const data = await res.json();
      const part = (data.candidates?.[0]?.content?.parts || []).find(p => p.inlineData);
      if (!part) throw new Error('gemini returned no image part');
      const out = path.join(outDir, `gemini_${Date.now()}.png`);
      fs.writeFileSync(out, Buffer.from(part.inlineData.data, 'base64'));
      return { path: out, license: 'Google Gemini generated image (synthetic)', credit: null, source: 'gemini', synthetic: true };
    }
  };
}

// ── Openverse stock (keyless — free internet image search) ──────────────
function openverse() {
  return {
    id: 'openverse',
    stockOnly: true,
    async stock({ query, ratio = '16:9', outDir, page = 1 }) {
      ensureDir(outDir);
      const aspect = ratio === '9:16' ? 'tall' : 'wide';
      const res = await fetchUrl(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=8&aspect_ratio=${aspect}&page=${page}`, {
        headers: { 'user-agent': 'content-creation-agent/3.0 (studio)' }
      });
      if (!res.ok) throw new Error(`openverse ${res.status}`);
      const data = await res.json();
      const results = (data.results || []).filter(r => r.url);
      const downloaded = [];
      for (const hit of results.slice(0, 3)) {
        try {
          const r = await fetchUrl(hit.url);
          if (!r.ok) continue;
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.byteLength < 5_000) continue; // tiny/broken files
          const ext = (hit.url.split('?')[0].split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
          const out = path.join(outDir, `openverse_${Date.now()}_${downloaded.length}.${ext}`);
          fs.writeFileSync(out, buf);
          downloaded.push({
            path: out,
            license: hit.license ? `Openverse ${hit.license.toUpperCase()}${hit.license_version ? ' ' + hit.license_version : ''}` : 'Openverse (check source)',
            credit: hit.creator || '',
            source: hit.foreign_landing_url || hit.url,
            alt: hit.title || query
          });
        } catch { /* skip this hit */ }
      }
      if (!downloaded.length) throw new Error('openverse returned no downloadable images');
      return downloaded;
    }
  };
}

export function createImageAdapter({ providerId, secret, model }) {
  switch (providerId) {
    case 'pexels': return pexels({ secret });
    case 'pixabay': return pixabay({ secret });
    case 'openverse': return openverse();
    case 'openai_image': return openaiImage({ secret, model });
    case 'gemini_image': return geminiImage({ secret, model });
    default: throw new Error(`image provider "${providerId}" is not available`);
  }
}
