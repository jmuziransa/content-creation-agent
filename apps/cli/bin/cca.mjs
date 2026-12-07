#!/usr/bin/env node
// cca — Content Creation Agent CLI (plan §15.3). Zero-dependency (Node 20+ fetch).
//   cca auth login <url> <token>
//   cca channel list | create | use | mode
//   cca provider test
//   cca publish <productionId> --target youtube,tiktok
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const CONFIG_PATH = path.join(os.homedir(), '.cca', 'config.json');

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch { return null; }
}
function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}
function die(msg) { console.error(`✕ ${msg}`); process.exit(1); }

async function api(pathname, method = 'GET', body) {
  const cfg = loadConfig();
  if (!cfg?.apiUrl || !cfg?.token) die('not logged in — run: cca auth login <url> <token>');
  const res = await fetch(`${cfg.apiUrl}${pathname}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) die(data?.error || `API ${res.status}`);
  return data;
}

const [,, cmd, sub, ...rest] = process.argv;
const args = Object.fromEntries(rest.map(a => a.startsWith('--') ? [a.slice(2), true] : ['positional', a]));

switch (`${cmd || 'help'} ${sub || ''}`.trim()) {
  case 'auth login': {
    const url = rest[0] || die('usage: cca auth login <api-url> <api-token>');
    const token = rest[1] || die('usage: cca auth login <api-url> <api-token>');
    saveConfig({ apiUrl: url.replace(/\/$/, ''), token });
    const me = await api('/api/auth/me');
    console.log(`✓ logged in as ${me.user?.email} (${me.user?.role})`);
    break;
  }
  case 'auth logout': {
    fs.rmSync(CONFIG_PATH, { force: true });
    console.log('✓ logged out');
    break;
  }
  case 'channel list': {
    const { channels } = await api('/api/channels');
    for (const c of channels) {
      console.log(`  ${c.id}  ${c.name.padEnd(24)} ${c.mode_id.padEnd(20)} ${c.status}`);
    }
    console.log(`  ${channels.length} channel(s)`);
    break;
  }
  case 'channel create': {
    const name = args.name || args.positional || die('usage: cca channel create --name "..." --mode stickman_code [--harness stickman_svg]');
    const mode = args.mode || 'stickman_code';
    const res = await api('/api/channels', 'POST', {
      name, mode_id: mode, harness_id: args.harness || undefined,
      formats: [{ format: 'short', max_duration_seconds: 60, aspect_ratio: '9:16', targets: ['youtube'] }]
    });
    console.log(`✓ channel created: ${res.channel.id} (${res.channel.slug})`);
    break;
  }
  case 'channel use': {
    const cfg = loadConfig() || {};
    cfg.activeChannel = rest[0] || die('usage: cca channel use <channelId>');
    saveConfig(cfg);
    console.log(`✓ active channel: ${cfg.activeChannel}`);
    break;
  }
  case 'channel mode': {
    const channelId = rest[0] || die('usage: cca channel mode <id> --mode ai_video --confirm');
    if (!args.mode) die('--mode required');
    if (!args.confirm) die('mode switch is explicit — add --confirm');
    const res = await api(`/api/channels/${channelId}/mode`, 'POST', {
      mode_id: args.mode, harness_id: args.harness || undefined, confirm: true, reason: 'via CLI'
    });
    console.log(`✓ switched to ${res.channel.mode_id}/${res.channel.harness_id}`);
    break;
  }
  case 'provider test': {
    const { providers } = await api('/api/providers');
    const target = providers.find(p => p.id === (rest[0] || ''));
    if (!target) die(`provider not found; ids: ${providers.map(p => p.id).join(', ')}`);
    const res = await api(`/api/providers/${target.id}/test`, 'POST');
    console.log(res.ok ? `✓ ${target.label} ok (${res.latencyMs}ms)` : `✕ ${target.label}: ${res.error}`);
    break;
  }
  case 'publish': {
    const cfg = loadConfig();
    const channelId = cfg?.activeChannel || die('set an active channel first: cca channel use <id>');
    const productionId = rest[0] || die('usage: cca publish <productionId>');
    const res = await api(`/api/channels/${channelId}/productions/${productionId}/approve`, 'POST', { notes: 'approved via CLI' });
    console.log(`✓ approved; ${res.targets?.length || 0} publish target(s) created`);
    break;
  }
  case 'status': {
    const { channels } = await api('/api/channels');
    const analytics = await api('/api/analytics/global');
    console.log(`  channels: ${channels.length}  ·  30d views: ${analytics?.totals?.views ?? '—'}`);
    break;
  }
  default:
    console.log(`cca — Content Creation Agent CLI

  auth login <url> <token>     store the API URL + scoped token (~/.cca/config.json)
  auth logout                  clear the stored login
  channel list                 every channel with its mode lock
  channel create --name "…" --mode stickman_code [--harness stickman_svg]
  channel use <id>             set the active channel
  channel mode <id> --mode kinetic --confirm   validated mode switch
  provider test <configId>     run a provider connection test
  publish <productionId>       approve → publish targets (needs publish-scope token)
  status                       studio summary`);
}
