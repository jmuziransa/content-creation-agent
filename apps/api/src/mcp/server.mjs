#!/usr/bin/env node
// MCP server for Content Creation Agent — JSON-RPC 2.0 over stdio in HTTP
// API-client mode (plan §15.1): never opens the database directly.
//   CCA_API_URL=http://127.0.0.1:4000  CCA_API_TOKEN=cca_…  node mcp/server.mjs
import readline from 'node:readline';

const API_URL = process.env.CCA_API_URL || 'http://127.0.0.1:4000';
const API_TOKEN = process.env.CCA_API_TOKEN || '';
const MCP_PROTOCOL = '2025-06-18';

if (!API_TOKEN) {
  // an MCP client would see a working tool list that fails on every call —
  // exit instead (audit IN-04): an absent surface is honest, a lying one is not
  process.stderr.write('[cca-mcp] CCA_API_TOKEN is required: create a scoped token in Settings → Users & access.\n');
  process.exit(1);
}

async function api(path, method = 'GET', body) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${API_TOKEN}`
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(data?.error || `API ${res.status}`);
  return data;
}

const TOOLS = [
  {
    name: 'list_channels',
    description: 'List every channel with its locked mode/harness/engine and status.',
    inputSchema: {},
    run: async () => {
      const { channels } = await api('/api/channels');
      return channels.map(c => ({
        id: c.id, name: c.name, slug: c.slug, status: c.status,
        mode: c.mode_id, harness: c.harness_id, engine: c.engine_id,
        platforms: (c.platforms || [])
      }));
    }
  },
  {
    name: 'get_channel',
    description: 'Get one channel: formats, targets, settings, capabilities.',
    inputSchema: { type: 'object', properties: { channel_id: { type: 'string' } }, required: ['channel_id'] },
    run: async ({ channel_id }) => api(`/api/channels/${channel_id}`)
  },
  {
    name: 'create_channel',
    description: 'Create a mode-locked channel (needs write scope). Provide name, mode_id, formats.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        mode_id: { type: 'string' },
        formats: { type: 'array', items: { type: 'object' } }
      },
      required: ['name', 'mode_id']
    },
    run: async input => {
      const body = {
        name: input.name,
        mode_id: input.mode_id,
        formats: input.formats || [
          { format: 'short', max_duration_seconds: 60, aspect_ratio: '9:16', targets: ['youtube', 'tiktok'] }
        ]
      };
      return api('/api/channels', 'POST', body);
    }
  },
  {
    name: 'set_channel_mode',
    description: 'Switch a channel mode (publish scope; archives a revision; cancels queued jobs). One engine per mode — there is no separate harness to choose.',
    inputSchema: {
      type: 'object',
      properties: {
        channel_id: { type: 'string' },
        mode_id: { type: 'string' },
        reason: { type: 'string' }
      },
      required: ['channel_id', 'mode_id']
    },
    run: async ({ channel_id, mode_id, reason }) =>
      api(`/api/channels/${channel_id}/mode`, 'POST', { mode_id, reason: reason || 'via MCP', confirm: true })
  },
  {
    name: 'get_channel_analytics',
    description: 'Normalized analytics for one channel (views/watch-time per platform, per video, daily).',
    inputSchema: { type: 'object', properties: { channel_id: { type: 'string' } }, required: ['channel_id'] },
    run: async ({ channel_id }) => api(`/api/channels/${channel_id}/analytics`)
  },
  {
    name: 'list_channel_platforms',
    description: 'Platform accounts connected to a channel + adapter availability.',
    inputSchema: { type: 'object', properties: { channel_id: { type: 'string' } }, required: ['channel_id'] },
    run: async ({ channel_id }) => api(`/api/channels/${channel_id}/platforms`)
  },
  {
    name: 'pipeline_status',
    description: 'Jobs in flight + recent productions for a channel.',
    inputSchema: { type: 'object', properties: { channel_id: { type: 'string' } }, required: ['channel_id'] },
    run: async ({ channel_id }) => {
      const [jobs, prods] = await Promise.all([
        api(`/api/channels/${channel_id}/jobs`),
        api(`/api/channels/${channel_id}/productions`)
      ]);
      return {
        inFlight: (jobs.jobs || []).filter(j => ['queued', 'running'].includes(j.status)).map(j => ({ id: j.id, stage: j.stage, progress: j.progress, topic: j.topic })),
        recentProductions: (prods.productions || []).slice(0, 10).map(p => ({ id: p.id, title: p.title, status: p.status, simulated: p.simulated }))
      };
    }
  },
  {
    name: 'generate',
    description: 'Queue a generation job for a channel (write scope). Returns the generation job id.',
    inputSchema: {
      type: 'object',
      properties: {
        channel_id: { type: 'string' },
        topic: { type: 'string' },
        format: { type: 'string', enum: ['short', 'long'] }
      },
      required: ['channel_id', 'topic']
    },
    // The format is optional: the API picks the channel's own first
    // enabled format. The old default of "short" meant a long-form
    // channel could not be driven from MCP at all — the API refused the
    // format with 422 because the channel does not publish shorts.
    run: async ({ channel_id, topic, format }) =>
      api(`/api/channels/${channel_id}/generate`, 'POST', format ? { topic, format } : { topic })
  },
  {
    // ONE tool, not two: the list used to register approve_production
    // twice, and tools/call resolves with find() — the second definition
    // (visibility) was unreachable dead config while tools/list advertised
    // two tools with the same name, which MCP clients reject or render
    // ambiguously.
    name: 'approve_production',
    description: 'Approve a production through the review gate (publish scope). Queues its publish targets; optional notes and visibility.',
    inputSchema: {
      type: 'object',
      properties: {
        channel_id: { type: 'string' },
        production_id: { type: 'string' },
        notes: { type: 'string' },
        visibility: { type: 'string', enum: ['public', 'unlisted', 'private'] }
      },
      required: ['channel_id', 'production_id']
    },
    run: async ({ channel_id, production_id, notes = '', visibility = 'public' }) =>
      api(`/api/channels/${channel_id}/productions/${production_id}/approve`, 'POST', { notes, visibility })
  },
  {
    name: 'clips_status',
    description: 'Clip Studio toolchain readiness on the API host (yt-dlp / ffmpeg probed, cookies presence).',
    inputSchema: { type: 'object', properties: {} },
    run: () => api('/api/clips/status')
  },
  {
    name: 'list_clips',
    description: 'List clip imports for a channel, or one import with its clips.',
    inputSchema: {
      type: 'object',
      properties: { channel_id: { type: 'string' }, import_id: { type: 'string' } }
    },
    run: ({ channel_id, import_id }) =>
      import_id ? api(`/api/clips/${import_id}?channelId=${channel_id}`) : api(`/api/clips?channelId=${channel_id}`)
  },
  {
    name: 'create_clip_import',
    description: 'Start a Clip Studio import from a YouTube URL (1-10 clips, 5-180s each).',
    inputSchema: {
      type: 'object',
      properties: {
        channel_id: { type: 'string' },
        url: { type: 'string' },
        count: { type: 'integer', minimum: 1, maximum: 10 },
        min_duration: { type: 'integer', minimum: 5, maximum: 120 },
        max_duration: { type: 'integer', minimum: 10, maximum: 180 }
      },
      required: ['channel_id', 'url']
    },
    run: ({ channel_id, url, count, min_duration, max_duration }) =>
      api('/api/clips', 'POST', { channelId: channel_id, url, count, min_duration, max_duration })
  }
];

const RESOURCES = [
  {
    uri: 'cca://pipeline/overview',
    description: 'Studio overview: channels + global analytics',
    read: async () => api('/api/analytics/global')
  },
  {
    uri: 'cca://channels',
    description: 'All channels',
    read: async () => api('/api/channels')
  }
];

const rl = readline.createInterface({ input: process.stdin });
const out = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');

rl.on('line', async line => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  const { jsonrpc, id, method, params } = req || {};
  if (jsonrpc !== '2.0') return;

  try {
    if (method === 'initialize') {
      return out({ jsonrpc: '2.0', id, result: { protocolVersion: MCP_PROTOCOL, capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'content-creation-agent', version: '3.0.0' } } });
    }
    if (method === 'notifications/initialized' || method === 'initialized') return;
    if (method === 'ping') return out({ jsonrpc: '2.0', id, result: {} });

    if (method === 'tools/list') {
      return out({
        jsonrpc: '2.0', id,
        result: { tools: TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) }
      });
    }
    if (method === 'tools/call') {
      const tool = TOOLS.find(t => t.name === params?.name);
      if (!tool) throw new Error(`unknown tool ${params?.name}`);
      const result = await tool.run(params?.arguments || {});
      return out({
        jsonrpc: '2.0', id,
        result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2).slice(0, 30000) }] }
      });
    }
    if (method === 'resources/list') {
      return out({
        jsonrpc: '2.0', id,
        result: { resources: RESOURCES.map(r => ({ uri: r.uri, name: r.uri, description: r.description, mimeType: 'application/json' })) }
      });
    }
    if (method === 'resources/read') {
      const r = RESOURCES.find(r => r.uri === params?.uri);
      if (!r) throw new Error(`unknown resource ${params?.uri}`);
      const contents = await r.read();
      return out({
        jsonrpc: '2.0', id,
        result: { contents: [{ uri: r.uri, mimeType: 'application/json', text: JSON.stringify(contents) }] }
      });
    }
    return out({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
  } catch (err) {
    return out({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});

process.stderr.write(`[cca-mcp] ready — API client mode → ${API_URL}\n`);
